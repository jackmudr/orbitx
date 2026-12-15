/**
 * OrbitX Local Storage & Analytics Engine
 * 全新原创实现：负责按账号隔离本地持久化、互关基线对比、关注顺位维护、
 * 非蓝V归类以及零风控活跃度快照计算。
 */
(() => {
  const FOLLOWER_CACHE_TTL_MS = 7 * 24 * 3600 * 1000;
  const DAY_MS = 24 * 3600 * 1000;
  const BLUE_OBSERVATION_MS = 7 * DAY_MS;
  const RESTRICTED_FLAGS = new Set(['fake_account', 'timeout']);

  function localDay(timestamp) {
    const date = new Date(timestamp);
    return date.getFullYear() * 10000 + (date.getMonth() + 1) * 100 + date.getDate();
  }

  function readBlueProfile(user) {
    return {
      name: (user.name || '').trim(),
      handle: (user.screen_name || '').toLowerCase(),
      avatar: (user.avatar || '').split(/[?#]/)[0].replace(/_(?:normal|bigger|mini|\d+x\d+)(?=\.[^./]+$)/i, ''),
    };
  }

  class OrbitXStore {
    constructor(accountId) {
      this.accountId = String(accountId);
      this.storageKey = `orbitx_acct_${this.accountId}`;
      this.data = OrbitXStore.emptyState();
    }

    static emptyState() {
      return {
        mutual: {},
        unfollowers: {},
        ignored: {},
        followerCache: {},
        activity: {},
        nonFollowback: [],
        nonBlue: [],
        blueHistory: {},
        inactive: [],
        viewsSnapshot: null,
        lastScanAt: 0,
        lastCount: 0,
        unknown: 0,
        myHandle: '',
      };
    }

    static classifyAccount(user) {
      if (RESTRICTED_FLAGS.has(user.interstitial)) return 'restricted';
      if (user.followingCount === 0) return 'cleared';
      return 'real';
    }

    static isGenuineUnfollow(user) {
      return OrbitXStore.classifyAccount(user) === 'real';
    }

    static matchesInactiveFilter(user, filterMode) {
      if (filterMode === 'zero') return user.statuses === 0 || user.followingCount === 0;
      if (filterMode === 'all') return user.statuses === 0 || user.followingCount === 0 || (user.idleDays || 0) >= 7;
      return (user.idleDays || 0) >= Number(filterMode);
    }

    getNonBlueDuration(userId) {
      const record = this.data.blueHistory[userId];
      return record?.confirmed ? record.lastNoBlueAt - record.firstNoBlueAt : null;
    }

    getNonBlueGroup(user) {
      if (user.blue !== false || !this.data.blueHistory[user.id]?.firstNoBlueAt) return 'unknown';
      return this.getNonBlueDuration(user.id) >= BLUE_OBSERVATION_MS ? 'stable' : 'watching';
    }

    updateNonBlueList(currentMap, { endReached, partial, now }) {
      const state = this.data;
      const next = endReached && !partial
        ? []
        : state.nonBlue.filter((user) => !currentMap.has(user.id)).map((user) => ({ ...user, blue: null }));

      for (const user of currentMap.values()) {
        const previous = state.blueHistory[user.id];
        if (user.blue === true) {
          const profile = readBlueProfile(user);
          if (previous?.lastKnownBlue) {
            for (const key of Object.keys(profile)) profile[key] ||= previous.profile[key];
          }
          state.blueHistory[user.id] = { lastKnownBlue: true, profile };
          continue;
        }
        if (user.blue !== false || partial) {
          next.push({ ...user, blue: null });
          continue;
        }
        if (!previous?.firstNoBlueAt) {
          const profile = readBlueProfile(user);
          const changes = previous?.lastKnownBlue
            ? Object.keys(profile).filter((key) => profile[key] && previous.profile[key] && profile[key] !== previous.profile[key])
            : [];
          state.blueHistory[user.id] = {
            lastKnownBlue: false,
            lostBlue: previous?.lastKnownBlue === true,
            changes,
            firstNoBlueAt: now,
            lastNoBlueAt: now,
            confirmed: false,
          };
        } else if (now > previous.lastNoBlueAt) {
          previous.lastNoBlueAt = now;
          previous.confirmed ||= localDay(now) > localDay(previous.firstNoBlueAt);
        }
        next.push(user);
      }
      state.nonBlue = next;
    }

    async load() {
      const res = await chrome.storage.local.get(this.storageKey);
      this.data = Object.assign(OrbitXStore.emptyState(), res[this.storageKey] || {});
      this.normalizeZeroFollowerBug();
      return this.data;
    }

    async update(apply) {
      const write = async () => {
        await this.load();
        const result = apply();
        await chrome.storage.local.set({ [this.storageKey]: this.data });
        return result;
      };
      // Other X tabs can write the same account while a scan is running.
      return navigator.locks ? navigator.locks.request(this.storageKey, write) : write();
    }

    normalizeZeroFollowerBug() {
      const buckets = [
        this.data.nonFollowback,
        this.data.nonBlue || [],
        this.data.inactive || [],
        Object.values(this.data.unfollowers),
      ];
      for (const list of buckets) {
        if (list.length >= 5 && list.every((item) => !item.followers)) {
          for (const item of list) item.followers = null;
        }
      }
    }

    refreshFollowerCache(users, now) {
      const cache = this.data.followerCache;
      for (const uid of Object.keys(cache)) {
        if (now - cache[uid][1] > FOLLOWER_CACHE_TTL_MS) delete cache[uid];
      }
      for (const user of users) {
        if (user.followers != null) {
          cache[user.id] = [user.followers, now];
        } else if (cache[user.id]) {
          user.followers = cache[user.id][0];
        }
      }
    }

    async commitScan(users, options) {
      return this.update(() => this.applyScan(users, options));
    }

    applyScan(users, { endReached, partial, handle }) {
      const state = this.data;
      const now = Date.now();
      this.refreshFollowerCache(users, now);

      const currentMap = new Map(users.map((u) => [u.id, u]));
      let newlyUnfollowed = 0;

      // 1. 互关基线比对
      for (const uid of Object.keys(state.mutual)) {
        const latest = currentMap.get(uid);
        if (latest && latest.followedBy === false && !state.unfollowers[uid]) {
          state.unfollowers[uid] = { ...latest, detectedAt: now };
          newlyUnfollowed++;
        }
      }
      for (const uid of Object.keys(state.unfollowers)) {
        const latest = currentMap.get(uid);
        if (latest) {
          if (latest.followedBy) {
            delete state.unfollowers[uid];
          } else {
            state.unfollowers[uid] = { ...state.unfollowers[uid], ...latest, detectedAt: state.unfollowers[uid].detectedAt };
          }
        } else if (endReached) {
          delete state.unfollowers[uid];
        }
      }
      for (const user of users) {
        if (user.followedBy) state.mutual[user.id] = 1;
      }

      // 2. 零风控活跃度快照（优先追踪发推数+点赞数；若新版接口精简了这两项，则自动降级追踪关注数+粉丝数变化）
      if (!state.activity) state.activity = {};
      const nextInactive = [];
      for (const user of users) {
        const m1 = typeof user.statuses === 'number' ? user.statuses : user.followingCount;
        const m2 = typeof user.likes === 'number' ? user.likes : user.followers;
        if (m1 != null || m2 != null) {
          const prev = state.activity[user.id];
          let lastChangedAt = now;
          let firstSeenAt = now;
          if (prev) {
            firstSeenAt = prev[3] || prev[2] || now;
            if (prev[0] === m1 && prev[1] === m2) {
              lastChangedAt = prev[2] || now;
            }
          }
          state.activity[user.id] = [m1, m2, lastChangedAt, firstSeenAt];
          user.idleDays = Math.max(0, Math.floor((now - lastChangedAt) / 86400000));
          if (user.statuses === 0 || user.followingCount === 0 || user.idleDays >= 1) {
            nextInactive.push(user);
          }
        }
      }
      if (endReached && !partial) {
        for (const uid of Object.keys(state.activity)) {
          if (!currentMap.has(uid)) delete state.activity[uid];
        }
      }

      // 3. 分类列表归档
      const nextNfb = users.filter((u) => u.followedBy === false);
      this.updateNonBlueList(currentMap, { endReached, partial, now });

      if (partial) {
        state.nonFollowback = state.nonFollowback.filter((u) => !currentMap.has(u.id)).concat(nextNfb);
        state.inactive = (state.inactive || []).filter((u) => !currentMap.has(u.id)).concat(nextInactive);
      } else {
        state.nonFollowback = nextNfb;
        state.inactive = nextInactive;
        state.unknown = users.filter((u) => u.followedBy == null).length;
        state.lastScanAt = now;
        state.lastCount = users.length;
      }

      if (handle) state.myHandle = handle;
      return newlyUnfollowed;
    }

    async markIgnored(userId) {
      await this.update(() => { this.data.ignored[userId] = 1; });
    }

    async removeAfterUnfollow(userId) {
      await this.update(() => {
        const s = this.data;
        delete s.unfollowers[userId];
        delete s.mutual[userId];
        if (s.activity) delete s.activity[userId];
        delete s.blueHistory[userId];
        s.nonFollowback = s.nonFollowback.filter((u) => u.id !== userId);
        s.nonBlue = s.nonBlue.filter((u) => u.id !== userId);
        s.inactive = (s.inactive || []).filter((u) => u.id !== userId);
        s.lastCount = Math.max(0, s.lastCount - 1);
      });
    }

    async saveHandle(handle) {
      await this.update(() => { this.data.myHandle = handle; });
    }

    async patchUserProfile(userId, profile, activeRef) {
      await this.update(() => {
        const targets = [
          this.data.unfollowers[userId],
          ...this.data.nonFollowback.filter((u) => u.id === userId),
          ...this.data.nonBlue.filter((u) => u.id === userId),
          ...(this.data.inactive || []).filter((u) => u.id === userId),
          activeRef,
        ];
        for (const item of targets) {
          if (!item) continue;
          item.bio = profile.bio || '';
          if (profile.followers != null) item.followers = profile.followers;
          if (profile.followingCount != null) item.followingCount = profile.followingCount;
          if (profile.avatar) item.avatar = profile.avatar;
        }
      });
    }

    async saveViewsSnapshot(snapshot) {
      await this.update(() => { this.data.viewsSnapshot = snapshot; });
    }

    getActivitySummary() {
      const entries = Object.values(this.data.activity || {});
      const tracked = entries.length;
      let spanDays = 0;
      if (tracked) {
        let earliest = Infinity;
        for (const item of entries) {
          if (item && item[3] && item[3] < earliest) earliest = item[3];
        }
        if (earliest < Infinity) {
          spanDays = Math.floor((Math.max(this.data.lastScanAt || Date.now(), earliest) - earliest) / 86400000);
        }
      }
      const zeroCount = (this.data.inactive || []).filter((u) => !this.data.ignored[u.id] && u.statuses === 0).length;
      return { tracked, spanDays, zeroCount };
    }
  }

  window.__orbitxStore = OrbitXStore;
})();
