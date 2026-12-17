/**
 * OrbitX Workspace UI & Controller
 * 全新原创实现：玻璃拟态侧边工作台、4 宫格概览仪表卡、分段式导航、
 * 多语言实时热切换、关注顺位排序、非蓝V与不活跃筛选及安全分批取关。
 */
(() => {
  if (window.top !== window) return;

  const I18N = window.__orbitxI18n;
  const StoreClass = window.__orbitxStore;

  const t = (key, params) => (I18N ? I18N.t(key, params) : key);
  const fmtNum = (n) => (I18N ? I18N.fmtNum(n) : String(n || 0));
  const fmtDur = (ms) => (I18N ? I18N.fmtDur(ms) : `${Math.round(ms / 1000)}s`);

  const CHANNEL_CMD = 'ORBITX_CMD';
  const CHANNEL_EVT = 'ORBITX_EVT';
  const BATCH_DELAY_MIN_MS = 3000;
  const BATCH_DELAY_MAX_MS = 7000;
  const PAGE_BATCH_SIZE = 100;
  const NON_BLUE_GROUPS = {
    stable: { label: 'nonBlueStable', hint: 'hintNonBlueStable' },
    watching: { label: 'nonBlueWatching', hint: 'hintNonBlueWatching' },
    unknown: { label: 'nonBlueUnknown', hint: 'hintNonBlueUnknown' },
  };
  const SVG_NS = 'http://www.w3.org/2000/svg';

  const RESERVED_HANDLES = new Set([
    'home', 'explore', 'notifications', 'messages', 'i', 'settings', 'search',
    'compose', 'login', 'logout', 'tos', 'privacy', 'bookmarks', 'lists',
    'communities', 'premium', 'jobs', 'grok', 'chat', 'articles', 'following',
  ]);

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  function formatTimestamp(ms) {
    const d = new Date(ms);
    const pad = (v) => String(v).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function sanitizeHandle(raw) {
    if (!raw) return null;
    const clean = String(raw).trim().replace(/^@/, '').replace(/^\//, '').split(/[/?#]/)[0];
    if (!clean || !/^[A-Za-z0-9_]{1,15}$/.test(clean)) return null;
    if (RESERVED_HANDLES.has(clean.toLowerCase())) return null;
    return clean;
  }

  function readCookieViewerId() {
    const m = document.cookie.match(/(?:^|;\s*)twid=([^;]+)/);
    if (!m) return null;
    try {
      const hit = decodeURIComponent(m[1]).match(/u=(\d+)/);
      return hit ? hit[1] : null;
    } catch {
      return null;
    }
  }

  function createEl(tag, props = {}, children = []) {
    const node = document.createElement(tag);
    for (const [key, val] of Object.entries(props)) {
      if (val == null || val === false) continue;
      if (key === 'className') node.className = val;
      else if (key === 'text') node.textContent = String(val);
      else if (key === 'style' && typeof val === 'string') node.style.cssText = val;
      else if (key.startsWith('on') && typeof val === 'function') node.addEventListener(key.slice(2).toLowerCase(), val);
      else if (key in node && key !== 'list' && key !== 'type') node[key] = val;
      else node.setAttribute(key, val === true ? '' : String(val));
    }
    for (const child of children) {
      if (child == null || child === false) continue;
      node.append(child.nodeType ? child : document.createTextNode(String(child)));
    }
    return node;
  }

  function createSvg(tag, attrs = {}, children = []) {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
    for (const c of children) el.append(c);
    return el;
  }

  function renderOrbitLogo(size = 20) {
    return createSvg(
      'svg',
      { class: 'ox-ico', viewBox: '0 0 24 24', width: size, height: size, 'aria-hidden': 'true', fill: 'none' },
      [
        createSvg('ellipse', {
          cx: 12, cy: 12, rx: 9, ry: 4.5,
          transform: 'rotate(-32 12 12)',
          stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-dasharray': '36 6',
        }),
        createSvg('circle', { cx: 12, cy: 12, r: 3.2, fill: 'currentColor' }),
        createSvg('circle', { cx: 18.2, cy: 6.2, r: 2, fill: '#a5f3fc' }),
      ]
    );
  }

  async function waitForElement(finder, timeoutMs) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const hit = typeof finder === 'function' ? finder() : document.querySelector(finder);
      if (hit) return hit;
      await sleep(250);
    }
    return null;
  }

  // ---------- 后台兜底取关页面执行器 ----------
  class FallbackUnfollowExecutor {
    static findUnfollowButton(uid) {
      const byTestId = document.querySelector(`[data-testid="${uid}-unfollow"]`);
      if (byTestId) return byTestId;
      const btns = document.querySelectorAll('[data-testid="placementTracking"] button, main button[aria-label]');
      for (const b of btns) {
        const label = (b.getAttribute('aria-label') || '').toLowerCase();
        const text = (b.textContent || '').trim().toLowerCase();
        if (
          label.includes('following @') || label.includes('正在关注') || label.includes('正在跟隨') ||
          label.includes('フォロー中') || label.includes('팔로잉') ||
          ['following', '正在关注', '正在跟隨', 'フォロー中', '팔로잉'].includes(text)
        ) {
          return b;
        }
      }
      return null;
    }

    static findFollowButton(uid) {
      const byTestId = document.querySelector(`[data-testid="${uid}-follow"]`);
      if (byTestId) return byTestId;
      const btns = document.querySelectorAll('[data-testid="placementTracking"] button, main button[aria-label]');
      for (const b of btns) {
        const label = (b.getAttribute('aria-label') || '').toLowerCase();
        const text = (b.textContent || '').trim().toLowerCase();
        if (
          (label.startsWith('follow @') || label.startsWith('关注 @') || label.startsWith('跟隨 @')) &&
          !label.includes('following') && !label.includes('正在关注')
        ) {
          return b;
        }
        if (['follow', '关注', '跟隨', '回关', 'follow back', 'フォロー', '팔로우'].includes(text)) return b;
      }
      return null;
    }

    static findConfirmButton() {
      const byTestId = document.querySelector('[data-testid="confirmationSheetConfirm"]');
      if (byTestId) return byTestId;
      const btns = document.querySelectorAll('div[role="dialog"] button, div[role="alertdialog"] button');
      for (const b of btns) {
        const text = (b.textContent || '').trim().toLowerCase();
        if (['unfollow', '取消关注', '取消跟隨', 'フォロー解除', '언팔로우', 'dejar de seguir', 'se désabonner'].includes(text)) {
          return b;
        }
      }
      return null;
    }

    static async execute(uid) {
      const storageKey = `orbitx_task_unfollow_${uid}`;
      let outcome;
      try {
        const btn = await waitForElement(() => this.findUnfollowButton(uid), 15000);
        if (!btn) {
          outcome = this.findFollowButton(uid) ? { ok: true } : { ok: false, error: 'Following button not found' };
        } else {
          btn.click();
          const confirmBtn = await waitForElement(() => this.findConfirmButton(), 5000);
          if (confirmBtn) confirmBtn.click();
          const verified = await waitForElement(() => this.findFollowButton(uid), 8000);
          outcome = verified ? { ok: true } : { ok: false, error: 'Unfollow not confirmed' };
        }
      } catch (err) {
        outcome = { ok: false, error: String(err) };
      }
      await chrome.storage.local.set({ [storageKey]: outcome });
    }
  }

  // 检查是否是后台兜底取关页面
  const params = new URLSearchParams(location.search);
  if (params.get('orbitx_action') === 'unfollow' && params.get('uid')) {
    FallbackUnfollowExecutor.execute(params.get('uid'));
    return;
  }

  // ---------- 页面主环境通信客户端 ----------
  class BridgeClient {
    constructor(onProgress, onViewsProgress) {
      this.onProgress = onProgress;
      this.onViewsProgress = onViewsProgress;
      this.pending = new Map();
      this.nextId = 1;
      window.addEventListener('message', (event) => {
        if (event.source !== window || !event.data || event.data.channel !== CHANNEL_EVT) return;
        const msg = event.data;
        if (msg.evt === 'SCAN_PROGRESS') {
          this.onProgress(msg);
          return;
        }
        if (msg.evt === 'VIEWS_PROGRESS') {
          if (this.onViewsProgress) this.onViewsProgress(msg);
          return;
        }
        if (msg.reqId && this.pending.has(msg.reqId)) {
          const resolve = this.pending.get(msg.reqId);
          this.pending.delete(msg.reqId);
          resolve(msg);
        }
      });
    }

    request(cmd, payload = {}, timeoutMs = 0) {
      return new Promise((resolve) => {
        const reqId = this.nextId++;
        let timer = 0;
        if (timeoutMs > 0) {
          timer = setTimeout(() => {
            if (this.pending.has(reqId)) {
              this.pending.delete(reqId);
              resolve({ ok: false, error: 'Timeout' });
            }
          }, timeoutMs);
        }
        this.pending.set(reqId, (resp) => {
          if (timer) clearTimeout(timer);
          resolve(resp);
        });
        window.postMessage({ channel: CHANNEL_CMD, cmd, reqId, payload }, location.origin);
      });
    }

    notify(cmd, payload = {}) {
      window.postMessage({ channel: CHANNEL_CMD, cmd, payload }, location.origin);
    }
  }

  // ---------- OrbitX 主工作台 ----------
  class OrbitXWorkspace {
    constructor() {
      this.bridge = new BridgeClient(
        (evt) => this.handleScanProgress(evt),
        (evt) => {
          if (this.state.viewsLoading) {
            this.setStatusText(`${t('viewsScanning')} (${evt.count || 0})`);
          }
        }
      );
      this.store = null;
      this.viewerId = null;
      this.cachedHandle = null;
      this.cachedFollowingTotal = 0;

      this.state = {
        tab: 'unf',
        kind: 'real',
        onlyBlue: true,
        onlyNfbSub: false,
        sort: 'oldest',
        nonBlueGroup: 'stable',
        nonBlueSort: 'oldest',
        inactiveFilter: 'all',
        viewsRange: 'utc',
        viewsType: 'all',
        viewsPane: 'list',
        viewsLoading: false,
        query: '',
        selected: new Set(),
        rowStatus: {},
        limit: PAGE_BATCH_SIZE,
        scanning: false,
        bulking: false,
        stopBulk: false,
        visibleList: [],
      };

      this.scanTracker = { token: 0, startedAt: 0, timer: 0, count: 0, total: 0, note: '' };
      this.dockY = null;
      this.rowIndex = new Map();
      this.knownCache = new Map();
      this.profileCache = new Map();
      this.hoverState = { showTimer: 0, hideTimer: 0, uid: null, anchor: null };
      this.themeRaf = 0;
      this.el = {};

      this.buildWorkspaceDom();
      this.observePageTheme();
    }

    // ---------- DOM 账号识别 ----------
    detectDomHandle() {
      const profileLink =
        document.querySelector('a[data-testid="AppTabBar_Profile_Link"]') ||
        document.querySelector('a[data-testid*="Profile_Link" i]') ||
        document.querySelector('nav a[aria-label="Profile" i], nav a[aria-label="个人资料"], nav a[aria-label="个人主页"]') ||
        document.querySelector('header a[aria-label="Profile" i], header a[aria-label="个人资料"], header a[aria-label="个人主页"]');
      if (profileLink) {
        const hdl = sanitizeHandle(profileLink.getAttribute('href'));
        if (hdl) return hdl;
      }
      const switcher =
        document.querySelector('[data-testid="SideNav_AccountSwitcher_Button"]') ||
        document.querySelector('button[aria-label*="Account menu" i], button[aria-label*="账号菜单"], button[aria-label*="账户菜单"]');
      if (switcher?.textContent) {
        const hit = switcher.textContent.match(/@([A-Za-z0-9_]{1,15})/);
        if (hit) {
          const hdl = sanitizeHandle(hit[1]);
          if (hdl) return hdl;
        }
      }
      for (const node of document.querySelectorAll('header button, nav button, header a[href^="/"]')) {
        const hit = (node.textContent || '').match(/@([A-Za-z0-9_]{1,15})/);
        if (hit) {
          const hdl = sanitizeHandle(hit[1]);
          if (hdl) return hdl;
        }
      }
      return null;
    }

    getHandle() {
      const dom = this.detectDomHandle();
      if (dom) {
        this.cachedHandle = dom;
        return dom;
      }
      return this.cachedHandle || this.store?.data?.myHandle || null;
    }

    async resolveAccount() {
      let handle = this.getHandle();
      if (!this.viewerId || !handle || !this.cachedFollowingTotal) {
        const resp = await this.bridge.request('RESOLVE_VIEWER', {}, 8000);
        if (resp?.ok) {
          if (resp.viewerId && !this.viewerId) this.viewerId = String(resp.viewerId);
          if (resp.screen_name) {
            handle = sanitizeHandle(resp.screen_name) || handle;
            if (handle) {
              this.cachedHandle = handle;
              if (this.store && this.store.data.myHandle !== handle) {
                await this.store.saveHandle(handle);
              }
            }
          }
          if (typeof resp.followingCount === 'number' && resp.followingCount > 0) {
            this.cachedFollowingTotal = resp.followingCount;
          }
        }
      }
      return { viewerId: this.viewerId, handle, followingCount: this.cachedFollowingTotal };
    }

    // ---------- 主题自动适配 ----------
    parseColorRgb(raw) {
      if (!raw) return null;
      if (raw.startsWith('#')) {
        const hex = raw.length === 4 ? raw.replace(/\w/g, (c) => c + c).slice(1) : raw.slice(1, 7);
        const val = parseInt(hex, 16);
        return Number.isNaN(val) ? null : [(val >> 16) & 255, (val >> 8) & 255, val & 255];
      }
      const nums = raw.match(/[\d.]+/g);
      if (!nums || nums.length < 3) return null;
      if (nums.length >= 4 && Number(nums[3]) < 0.5) return null;
      return nums.slice(0, 3).map(Number);
    }

    syncTheme() {
      const meta = document.querySelector('meta[name="theme-color"]');
      let dark = matchMedia('(prefers-color-scheme: dark)').matches;
      for (const sample of [getComputedStyle(document.body).backgroundColor, meta?.content]) {
        const rgb = this.parseColorRgb(sample);
        if (rgb) {
          dark = 0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2] < 128;
          break;
        }
      }
      this.el.root.classList.toggle('ox-dark', dark);
    }

    observePageTheme() {
      const trigger = () => {
        if (this.themeRaf) return;
        this.themeRaf = requestAnimationFrame(() => {
          this.themeRaf = 0;
          this.syncTheme();
        });
      };
      new MutationObserver(trigger).observe(document.body, { attributes: true, attributeFilter: ['style', 'class'] });
      new MutationObserver(trigger).observe(document.head, { subtree: true, attributes: true, attributeFilter: ['content'] });
    }

    // ---------- 构建工作台 DOM ----------
    buildWorkspaceDom() {
      const E = this.el;
      E.root = createEl('div', { id: 'orbitx-root' });

      // 1. 右侧 Squircle 悬浮入口
      E.ringFg = createSvg('rect', { class: 'ox-ring-fg', x: 3, y: 3, width: 56, height: 56, rx: 18, ry: 18 });
      E.ringFg.style.strokeDasharray = '204';
      E.ringFg.style.strokeDashoffset = '204';
      const ringSvg = createSvg('svg', { class: 'ox-ring', viewBox: '0 0 62 62', 'aria-hidden': 'true' }, [
        createSvg('rect', { class: 'ox-ring-bg', x: 3, y: 3, width: 56, height: 56, rx: 18, ry: 18 }),
        E.ringFg,
      ]);
      E.fabPct = createEl('span', { className: 'ox-fab-pct' });
      E.fabBadge = createEl('span', { className: 'ox-fab-badge', hidden: true });
      E.fabTip = createEl('span', { className: 'ox-fab-tip', text: 'OrbitX' });
      E.fab = createEl('button', { className: 'ox-fab', 'aria-label': 'OrbitX' }, [ringSvg, renderOrbitLogo(24), E.fabPct]);
      E.dock = createEl('div', { className: 'ox-dock' }, [E.fabTip, E.fab, E.fabBadge]);
      this.attachDockDrag();

      // 2. 面板头部
      E.title = createEl('div', { className: 'ox-title', text: 'OrbitX' });
      E.sub = createEl('div', { className: 'ox-sub' });
      const langOpts = (I18N ? I18N.LANGS : [{ code: 'auto', label: '🌐 Auto' }]).map((item) =>
        createEl('option', { value: item.code, text: item.label })
      );
      E.langSel = createEl('select', { className: 'ox-lang', onChange: (e) => this.switchLanguage(e.target.value) }, langOpts);
      E.settingsBtn = createEl('button', {
        className: 'ox-x ox-cfg-btn',
        text: '⚙',
        onClick: () => chrome.runtime.sendMessage({ cmd: 'OPEN_AI_OPTIONS' }).catch(() => {}),
      });
      E.closeBtn = createEl('button', { className: 'ox-x', text: '×', onClick: () => this.setPanelOpen(false) });

      const header = createEl('div', { className: 'ox-head' }, [
        createEl('div', { className: 'ox-brand' }, [
          createEl('div', { className: 'ox-logo-box' }, [renderOrbitLogo(18)]),
          createEl('div', { style: 'min-width:0' }, [
            createEl('div', { className: 'ox-title-row' }, [
              E.title,
              createEl('span', { className: 'ox-ver', text: `v${chrome.runtime.getManifest().version}` }),
            ]),
            E.sub,
          ]),
        ]),
        createEl('div', { className: 'ox-head-acts' }, [E.langSel, E.settingsBtn, E.closeBtn]),
      ]);

      // 3. 4 格数据概览卡
      const makeStat = (valKey, lblKey) => {
        E[valKey] = createEl('div', { className: 'ox-stat-val', text: '—' });
        E[lblKey] = createEl('div', { className: 'ox-stat-lbl' });
        return createEl('div', { className: 'ox-stat' }, [E[valKey], E[lblKey]]);
      };
      const statsRow = createEl('div', { className: 'ox-stats' }, [
        makeStat('statFollowingVal', 'statFollowingLbl'),
        makeStat('statMutualVal', 'statMutualLbl'),
        makeStat('statNfbVal', 'statNfbLbl'),
        makeStat('statNonBlueVal', 'statNonBlueLbl'),
      ]);

      // 4. 扫描操作条与进度条
      E.scanBtn = createEl('button', { className: 'ox-btn pri', onClick: () => this.startScan() });
      E.viewsBtn = createEl('button', { className: 'ox-btn pri', hidden: true, onClick: () => this.fetchRecentViews() });
      E.stopBtn = createEl('button', { className: 'ox-btn danger', hidden: true, onClick: () => this.stopScan() });
      E.prog = createEl('span', { className: 'ox-prog' });
      const actionBar = createEl('div', { className: 'ox-bar' }, [E.scanBtn, E.viewsBtn, E.stopBtn, E.prog]);

      E.pfill = createEl('div', { className: 'ox-pfill' });
      E.pbar = createEl('div', { className: 'ox-pbar' }, [E.pfill]);
      E.ptext = createEl('div', { className: 'ox-ptext' });
      E.pwrap = createEl('div', { className: 'ox-pwrap', hidden: true }, [E.pbar, E.ptext]);

      // 5. 分段胶囊 5 Tab
      const makeTab = (id, btnKey, txtKey, cntKey, active) => {
        E[txtKey] = createEl('span');
        E[cntKey] = createEl('b', { text: '0' });
        E[btnKey] = createEl('button', { className: active ? 'on' : '', onClick: () => this.selectTab(id) }, [E[txtKey], E[cntKey]]);
        return E[btnKey];
      };
      const tabsWrap = createEl('div', { className: 'ox-tabs-wrap' }, [
        createEl('div', { className: 'ox-tabs' }, [
          makeTab('unf', 'tabUnf', 'tUnfTxt', 'cUnf', true),
          makeTab('nfb', 'tabNfb', 'tNfbTxt', 'cNfb', false),
          makeTab('nonBlue', 'tabNonBlue', 'tNbTxt', 'cNonBlue', false),
          makeTab('inactive', 'tabInactive', 'tInaTxt', 'cInactive', false),
          makeTab('views', 'tabViews', 'tViewsTxt', 'cViews', false),
        ]),
      ]);

      // 5b. 曝光统计 3 格汇总卡
      const makeVsCard = (valKey, lblKey, subKey, hi) => {
        E[valKey] = createEl('div', { className: 'ox-vs-val', text: '—' });
        E[lblKey] = createEl('div', { className: 'ox-vs-lbl' });
        E[subKey] = createEl('div', { className: 'ox-vs-sub', text: '—' });
        return createEl('div', { className: `ox-vs-card${hi ? ' hi' : ''}` }, [E[valKey], E[lblKey], E[subKey]]);
      };
      E.viewsSummary = createEl('div', { className: 'ox-views-summary', hidden: true }, [
        makeVsCard('vsTotalVal', 'vsTotalLbl', 'vsTotalSub', true),
        makeVsCard('vsPostsVal', 'vsPostsLbl', 'vsPostsSub', false),
        makeVsCard('vsRepliesVal', 'vsRepliesLbl', 'vsRepliesSub', false),
      ]);

      // 6. 二级分类（取关了我：真取关 / 异常）
      E.kRealTxt = createEl('span');
      E.cReal = createEl('b', { text: '0' });
      E.kindReal = createEl('button', { className: 'on', onClick: () => this.selectKind('real') }, [E.kRealTxt, E.cReal]);
      E.kOddTxt = createEl('span');
      E.cOdd = createEl('b', { text: '0' });
      E.kindOdd = createEl('button', { onClick: () => this.selectKind('odd') }, [E.kOddTxt, E.cOdd]);
      E.kinds = createEl('div', { className: 'ox-kinds' }, [E.kindReal, E.kindOdd]);

      E.nonBlueTabs = {};
      E.nonBlueKinds = createEl('div', { className: 'ox-kinds wrap', hidden: true }, Object.keys(NON_BLUE_GROUPS).map((group) => {
        const label = createEl('span');
        const count = createEl('b');
        const button = createEl('button', { onClick: () => this.selectNonBlueGroup(group) }, [label, count]);
        E.nonBlueTabs[group] = { label, count, button };
        return button;
      }));

      const makeCmt = (mode, txtKey, cntKey) => {
        E[txtKey] = createEl('span');
        E[cntKey] = createEl('b', { text: '0' });
        return createEl('button', {
          className: mode === 'list' ? 'on' : '',
          onClick: () => this.selectViewsPane(mode),
        }, [E[txtKey], E[cntKey]]);
      };
      E.cmtListBtn = makeCmt('list', 'cmtListTxt', 'cCmtList');
      E.cmtInBtn = makeCmt('in', 'cmtInTxt', 'cCmtIn');
      E.cmtGapBtn = makeCmt('gap', 'cmtGapTxt', 'cCmtGap');
      E.cmtBothBtn = makeCmt('both', 'cmtBothTxt', 'cCmtBoth');
      E.cmtKinds = createEl('div', { className: 'ox-kinds wrap', hidden: true }, [E.cmtListBtn, E.cmtInBtn, E.cmtGapBtn, E.cmtBothBtn]);

      // 7. 筛选与排序工具栏
      E.blueCheck = createEl('input', {
        type: 'checkbox',
        checked: true,
        onChange: (e) => {
          this.state.onlyBlue = e.target.checked;
          this.resetScroll();
          this.render();
        },
      });
      E.blueLbl = createEl('span');
      E.blueWrap = createEl('label', {}, [E.blueCheck, E.blueLbl]);

      E.onlyNfbCheck = createEl('input', {
        type: 'checkbox',
        checked: false,
        onChange: (e) => {
          this.state.onlyNfbSub = e.target.checked;
          this.resetScroll();
          this.render();
        },
      });
      E.onlyNfbLbl = createEl('span');
      E.onlyNfbWrap = createEl('label', { hidden: true }, [E.onlyNfbCheck, E.onlyNfbLbl]);

      E.optOldest = createEl('option', { value: 'oldest', selected: true });
      E.optNewest = createEl('option', { value: 'newest' });
      E.optFollowers = createEl('option', { value: 'followers' });
      E.optLongestNoBlue = createEl('option', { value: 'longestNoBlue' });
      E.optShortestNoBlue = createEl('option', { value: 'shortestNoBlue' });
      E.sortSel = createEl(
        'select',
        {
          className: 'ox-sort',
          hidden: true,
          onChange: (e) => {
            if (this.state.tab === 'nonBlue') this.state.nonBlueSort = e.target.value;
            else this.state.sort = e.target.value;
            this.resetScroll();
            this.render();
          },
        },
        [E.optOldest, E.optNewest, E.optFollowers, E.optLongestNoBlue, E.optShortestNoBlue]
      );

      E.optInaAll = createEl('option', { value: 'all', selected: true });
      E.optInaZero = createEl('option', { value: 'zero' });
      E.optIna7 = createEl('option', { value: '7' });
      E.optIna15 = createEl('option', { value: '15' });
      E.optIna30 = createEl('option', { value: '30' });
      E.optIna60 = createEl('option', { value: '60' });
      E.optIna90 = createEl('option', { value: '90' });
      E.inactiveSel = createEl(
        'select',
        {
          className: 'ox-sort',
          hidden: true,
          onChange: (e) => {
            this.state.inactiveFilter = e.target.value;
            this.resetScroll();
            this.render();
          },
        },
        [E.optInaAll, E.optInaZero, E.optIna7, E.optIna15, E.optIna30, E.optIna60, E.optIna90]
      );

      E.optViewsUtc = createEl('option', { value: 'utc', selected: true });
      E.optViews24h = createEl('option', { value: '24h' });
      E.viewsRangeSel = createEl(
        'select',
        {
          className: 'ox-sort',
          hidden: true,
          onChange: (e) => {
            this.state.viewsRange = e.target.value;
            this.resetScroll();
            this.render();
          },
        },
        [E.optViewsUtc, E.optViews24h]
      );

      E.optVTypeAll = createEl('option', { value: 'all', selected: true });
      E.optVTypePost = createEl('option', { value: 'post' });
      E.optVTypeReply = createEl('option', { value: 'reply' });
      E.viewsTypeSel = createEl(
        'select',
        {
          className: 'ox-sort',
          hidden: true,
          onChange: (e) => {
            this.state.viewsType = e.target.value;
            this.resetScroll();
            this.render();
          },
        },
        [E.optVTypeAll, E.optVTypePost, E.optVTypeReply]
      );

      E.searchInput = createEl('input', {
        className: 'ox-q',
        onInput: (e) => {
          this.state.query = e.target.value.trim().toLowerCase();
          this.resetScroll();
          this.render();
        },
      });

      const toolsBar = createEl('div', { className: 'ox-tools' }, [
        E.blueWrap,
        E.onlyNfbWrap,
        E.sortSel,
        E.inactiveSel,
        E.viewsRangeSel,
        E.viewsTypeSel,
        E.searchInput,
      ]);

      // 8. 提示条、列表、底部栏
      E.hint = createEl('div', { className: 'ox-hint' });
      E.list = createEl('div', { className: 'ox-list' });
      this.attachHoverCardEvents();

      E.allCheck = createEl('input', { type: 'checkbox', onChange: (e) => this.toggleSelectAll(e.target.checked) });
      E.allLbl = createEl('span');
      E.allWrap = createEl('label', {}, [E.allCheck, E.allLbl]);
      E.selN = createEl('span', { className: 'ox-seln' });
      E.exportBtn = createEl('button', { className: 'ox-btn', onClick: () => this.exportCsv() });
      E.bulkBtn = createEl('button', { className: 'ox-btn danger', onClick: () => this.runBatchUnfollow() });
      const footer = createEl('div', { className: 'ox-foot' }, [
        E.allWrap,
        E.selN,
        createEl('div', { className: 'ox-sp' }),
        E.exportBtn,
        E.bulkBtn,
      ]);

      E.panel = createEl('div', { className: 'ox-panel', hidden: true }, [
        createEl('div', { className: 'ox-accent-bar' }),
        header,
        statsRow,
        actionBar,
        E.pwrap,
        tabsWrap,
        E.viewsSummary,
        E.cmtKinds,
        E.kinds,
        E.nonBlueKinds,
        toolsBar,
        E.hint,
        E.list,
        footer,
      ]);

      E.card = createEl('div', { className: 'ox-hcard', hidden: true });
      E.card.addEventListener('mouseenter', () => clearTimeout(this.hoverState.hideTimer));
      E.card.addEventListener('mouseleave', () => this.scheduleHideCard(false));

      E.root.append(E.dock, E.panel, E.card);
    }

    // ---------- 拖拽与定位 ----------
    positionDock(targetY) {
      const limit = window.innerHeight - 52 - 14;
      this.dockY = Math.max(14, Math.min(limit, targetY == null ? window.innerHeight - 52 - 96 : targetY));
      this.el.dock.style.top = `${this.dockY}px`;
      this.positionPanel();
    }

    positionPanel() {
      if (this.el.panel.hidden) return;
      const panelH = this.el.panel.offsetHeight || 640;
      const base = this.dockY == null ? window.innerHeight - 52 - 96 : this.dockY;
      const top = Math.max(14, Math.min(window.innerHeight - panelH - 14, base + 52 - panelH));
      this.el.panel.style.top = `${top}px`;
    }

    attachDockDrag() {
      let drag = null;
      const fab = this.el.fab;
      fab.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        drag = { startY: e.clientY, startTop: this.dockY, dragged: false };
        fab.setPointerCapture(e.pointerId);
      });
      fab.addEventListener('pointermove', (e) => {
        if (!drag) return;
        const delta = e.clientY - drag.startY;
        if (!drag.dragged && Math.abs(delta) < 5) return;
        drag.dragged = true;
        this.el.dock.classList.add('dragging');
        this.positionDock(drag.startTop + delta);
      });
      fab.addEventListener('pointerup', () => {
        if (!drag) return;
        const wasDragged = drag.dragged;
        drag = null;
        this.el.dock.classList.remove('dragging');
        if (wasDragged) {
          chrome.storage.local.set({ orbitx_dock_y: this.dockY / window.innerHeight }).catch(() => {});
        } else {
          this.setPanelOpen();
        }
      });
      fab.addEventListener('pointercancel', () => {
        drag = null;
        this.el.dock.classList.remove('dragging');
      });
      window.addEventListener('resize', () => this.positionDock(this.dockY));
    }

    // ---------- 多语言文案同步 ----------
    refreshLabels() {
      const E = this.el;
      E.title.textContent = t('appTitle');
      E.settingsBtn.title = t('aiOpenSettings');
      E.closeBtn.title = t('close');
      E.langSel.title = t('langTitle');
      if (E.langSel.options[0]) E.langSel.options[0].textContent = t('langAuto');
      E.langSel.value = I18N ? I18N.getPref() : 'auto';
      E.statFollowingLbl.textContent = t('statFollowing');
      E.statMutualLbl.textContent = t('statMutual');
      E.statNfbLbl.textContent = t('statNfb');
      E.statNonBlueLbl.textContent = t('statNonBlue');
      E.scanBtn.textContent = t('scanStart');
      E.viewsBtn.textContent = this.state.viewsLoading ? t('viewsScanning') : t('viewsScanBtn');
      if (!this.state.scanning || !E.stopBtn.disabled) E.stopBtn.textContent = t('scanStop');
      E.tUnfTxt.textContent = t('tabUnf');
      E.tNfbTxt.textContent = t('tabNfb');
      E.tNbTxt.textContent = t('tabNonBlue');
      E.tInaTxt.textContent = t('tabInactive');
      E.tViewsTxt.textContent = t('tabViews');
      E.vsTotalLbl.textContent = t('viewsTotalLbl');
      E.vsPostsLbl.textContent = t('viewsPostsLbl');
      E.vsRepliesLbl.textContent = t('viewsRepliesLbl');
      E.optViewsUtc.textContent = t('viewsRangeUtc');
      E.optViews24h.textContent = t('viewsRange24h');
      E.optVTypeAll.textContent = t('viewsFilterAll');
      E.optVTypePost.textContent = t('viewsFilterPost');
      E.optVTypeReply.textContent = t('viewsFilterReply');
      E.cmtListTxt.textContent = t('cmtList');
      E.cmtInTxt.textContent = t('cmtIn');
      E.cmtGapTxt.textContent = t('cmtGap');
      E.cmtBothTxt.textContent = t('cmtBoth');
      E.kRealTxt.textContent = t('kindReal');
      E.kOddTxt.textContent = t('kindOdd');
      E.kindOdd.title = t('kindOddTitle');
      for (const [group, { label }] of Object.entries(NON_BLUE_GROUPS)) E.nonBlueTabs[group].label.textContent = t(label);
      E.blueLbl.textContent = t('onlyBlue');
      E.onlyNfbLbl.textContent = t('onlyNfb');
      E.onlyNfbWrap.title = t('onlyNfbTitle');
      E.sortSel.title = t('sortTitle');
      E.optOldest.textContent = t('sortOldest');
      E.optNewest.textContent = t('sortNewest');
      E.optFollowers.textContent = t('sortFollowers');
      E.optLongestNoBlue.textContent = t('sortLongestNoBlue');
      E.optShortestNoBlue.textContent = t('sortShortestNoBlue');
      E.inactiveSel.title = t('inactiveTitle');
      E.optInaAll.textContent = t('inactiveAll');
      E.optInaZero.textContent = t('inactiveZero');
      E.optIna7.textContent = t('inactiveDays', { d: 7 });
      E.optIna15.textContent = t('inactiveDays', { d: 15 });
      E.optIna30.textContent = t('inactiveDays', { d: 30 });
      E.optIna60.textContent = t('inactiveDays', { d: 60 });
      E.optIna90.textContent = t('inactiveDays', { d: 90 });
      E.searchInput.placeholder = t('searchPlaceholder');
      E.allLbl.textContent = t('selectAll');
      E.exportBtn.textContent = t('exportCsv');
      E.bulkBtn.textContent = this.state.bulking
        ? this.state.stopBulk
          ? t('scanStopping')
          : t('bulkStop')
        : t('bulkUnfollow');
      E.fab.setAttribute('aria-label', t('appTitle'));
      this.refreshDockBadge();
      if (this.store) this.render();
    }

    async switchLanguage(code) {
      if (I18N) I18N.setLang(code);
      await chrome.storage.local.set({ orbitx_lang: code });
      chrome.runtime.sendMessage({ cmd: 'SYNC_BADGE' }).catch(() => {});
      this.refreshLabels();
    }

    // ---------- 面板与标签页切换 ----------
    setPanelOpen(force) {
      const open = force === undefined ? this.el.panel.hidden : Boolean(force);
      this.el.panel.hidden = !open;
      if (!open) this.scheduleHideCard(true);
      this.el.dock.classList.toggle('open', open);
      if (open) {
        this.syncTheme();
        this.positionPanel();
        this.ensureAccount().then(() => {
          this.render();
          if (!this.getHandle()) this.resolveAccount().then(() => this.render());
        });
      }
    }

    selectTab(tab) {
      this.scheduleHideCard(true);
      this.state.tab = tab;
      this.state.selected.clear();
      this.el.tabUnf.classList.toggle('on', tab === 'unf');
      this.el.tabNfb.classList.toggle('on', tab === 'nfb');
      this.el.tabNonBlue.classList.toggle('on', tab === 'nonBlue');
      this.el.tabInactive.classList.toggle('on', tab === 'inactive');
      this.el.tabViews.classList.toggle('on', tab === 'views');
      this.resetScroll();
      this.render();
    }

    selectNonBlueGroup(group) {
      this.scheduleHideCard(true);
      this.state.nonBlueGroup = group;
      this.state.selected.clear();
      this.resetScroll();
      this.render();
    }

    selectViewsPane(mode) {
      this.state.viewsPane = mode;
      this.resetScroll();
      this.render();
    }

    async ensureAccount() {
      const id = readCookieViewerId();
      if (!id) return this.viewerId;
      if (this.store && this.viewerId === String(id)) return this.viewerId;
      this.viewerId = String(id);
      this.cachedHandle = null;
      this.cachedFollowingTotal = 0;
      this.store = new StoreClass(this.viewerId);
      await this.store.load();
      if (this.store.data.myHandle) this.cachedHandle = this.store.data.myHandle;
      return this.viewerId;
    }

    selectKind(kind) {
      this.state.kind = kind;
      this.state.selected.clear();
      this.el.kindReal.classList.toggle('on', kind === 'real');
      this.el.kindOdd.classList.toggle('on', kind === 'odd');
      this.resetScroll();
      this.render();
    }

    resetScroll() {
      this.state.limit = PAGE_BATCH_SIZE;
      this.el.list.scrollTop = 0;
    }

    setStatusText(text) {
      this.el.prog.textContent = text || '';
    }

    refreshDockBadge() {
      if (!this.store) return;
      const data = this.store.data;
      const count = Object.values(data.unfollowers).filter((u) => !data.ignored[u.id] && StoreClass.isGenuineUnfollow(u)).length;
      this.el.fabBadge.hidden = !count || this.state.scanning;
      this.el.fabBadge.textContent = count > 99 ? '99+' : String(count);
      this.el.fabTip.textContent = this.state.scanning ? t('fabScanning') : count ? t('fabUnfollowedTip', { n: count }) : 'OrbitX';
    }

    setDockProgress(pct, count) {
      const active = pct != null || count != null;
      this.el.dock.classList.toggle('busy', active);
      this.el.dock.classList.toggle('indet', active && pct == null);
      this.el.ringFg.style.strokeDashoffset = String(pct == null ? 204 * 0.7 : 204 * (1 - pct / 100));
      this.el.fabPct.textContent = !active ? '' : pct != null ? `${pct}%` : String(count || 0);
      this.refreshDockBadge();
    }

    // ---------- 列表过滤与排序 ----------
    getFilteredBase(tab) {
      const d = this.store.data;
      if (tab === 'nonBlue') {
        return d.nonBlue.filter((u) =>
          !d.ignored[u.id] && (!this.state.onlyNfbSub || u.followedBy === false) &&
          this.store.getNonBlueGroup(u) === this.state.nonBlueGroup
        );
      }
      if (tab === 'inactive') {
        return (d.inactive || []).filter(
          (u) => !d.ignored[u.id] && StoreClass.matchesInactiveFilter(u, this.state.inactiveFilter) && (!this.state.onlyNfbSub || u.followedBy === false)
        );
      }
      const source = tab === 'unf' ? Object.values(d.unfollowers) : d.nonFollowback;
      return source.filter((u) => !d.ignored[u.id] && (!this.state.onlyBlue || u.blue));
    }

    computeVisibleList() {
      let list = this.getFilteredBase(this.state.tab);
      if (this.state.tab === 'unf') {
        list = list.filter((u) => (this.state.kind === 'odd' ? !StoreClass.isGenuineUnfollow(u) : StoreClass.isGenuineUnfollow(u)));
      }
      if (this.state.query) {
        const q = this.state.query;
        list = list.filter((u) => (u.name || '').toLowerCase().includes(q) || (u.screen_name || '').toLowerCase().includes(q));
      }
      if (this.state.tab === 'unf') {
        return list.sort((a, b) => (b.detectedAt || 0) - (a.detectedAt || 0));
      }
      if (this.state.tab === 'inactive') {
        return list.sort((a, b) => {
          const da = a.idleDays || 0;
          const db = b.idleDays || 0;
          if (da !== db) return db - da;
          const za = a.statuses === 0 ? 1 : 0;
          const zb = b.statuses === 0 ? 1 : 0;
          if (za !== zb) return zb - za;
          return (b.followOrder ?? -1) - (a.followOrder ?? -1);
        });
      }
      const sort = this.state.tab === 'nonBlue' ? this.state.nonBlueSort : this.state.sort;
      if (sort === 'followers') {
        return list.sort((a, b) => (b.followers || 0) - (a.followers || 0));
      }
      return list.sort((a, b) => {
        if (sort === 'longestNoBlue' || sort === 'shortestNoBlue') {
          const durationA = this.store.getNonBlueDuration(a.id);
          const durationB = this.store.getNonBlueDuration(b.id);
          if (durationA == null && durationB != null) return 1;
          if (durationB == null && durationA != null) return -1;
          if (durationA !== durationB) return sort === 'longestNoBlue' ? durationB - durationA : durationA - durationB;
        }
        const order = (b.followOrder ?? -1) - (a.followOrder ?? -1);
        if (order) return sort === 'newest' ? -order : order;
        return (b.followers || 0) - (a.followers || 0);
      });
    }

    // ---------- 渲染 ----------
    buildHintText() {
      const d = this.store.data;
      let text = '';
      if (this.state.tab === 'unf') {
        if (!d.lastScanAt) text = t('hintUnfFirst');
        else if (!Object.keys(d.unfollowers).length) text = t('hintUnfBaseline', { n: Object.keys(d.mutual).length });
        else if (this.state.kind === 'odd') text = t('hintUnfOdd');
      } else if (this.state.tab === 'nfb') {
        const all = d.nonFollowback.filter((u) => !d.ignored[u.id]);
        text =
          t('hintNfb', { total: all.length, blue: all.filter((u) => u.blue).length }) +
          (this.state.onlyBlue ? t('hintNfbBlueOnly') : '');
        if (all.length && !all.some((u) => typeof u.followOrder === 'number')) text += t('hintNfbRescanOrder');
      } else if (this.state.tab === 'nonBlue') {
        text = t(NON_BLUE_GROUPS[this.state.nonBlueGroup].hint);
      } else {
        const { tracked, spanDays, zeroCount } = this.store.getActivitySummary();
        text = !tracked ? t('hintInactiveFirst') : t('hintInactive', { tracked, days: spanDays, zero: zeroCount });
      }
      if (d.lastScanAt) text += t('hintSaved');
      if (d.lastCount && d.unknown > d.lastCount * 0.5) text += t('hintUnknownWarn');
      return text;
    }

    buildRowMeta(user) {
      const parts = [user.followers != null ? t('followersCount', { n: fmtNum(user.followers) }) : t('followersUnknown')];
      if (this.state.tab === 'inactive') {
        if (typeof user.statuses === 'number') parts.push(t('tweetsCount', { n: fmtNum(user.statuses) }));
        if (typeof user.likes === 'number') parts.push(t('likesCount', { n: fmtNum(user.likes) }));
        if (user.idleDays >= 1) parts.push(t('idleDaysMeta', { d: user.idleDays }));
      } else if (this.state.tab !== 'unf' && typeof user.followOrder === 'number') {
        parts.push(t('followOrderMeta', { n: user.followOrder + 1 }));
      }
      if (user.detectedAt) parts.push(t('detectedAtMeta', { date: formatTimestamp(user.detectedAt) }));
      return parts.join(' · ');
    }

    buildRowTag(user) {
      if (this.state.tab === 'inactive') {
        if (user.statuses === 0 && user.likes === 0) return createEl('span', { className: 'ox-tag warn', title: t('tagZeroAllTitle'), text: t('tagZeroAll') });
        if (user.statuses === 0) return createEl('span', { className: 'ox-tag warn', title: t('tagZeroTweetsTitle'), text: t('tagZeroTweets') });
        if (user.idleDays >= 7) return createEl('span', { className: 'ox-tag warn', title: t('tagIdleDaysTitle'), text: t('tagIdleDays', { d: user.idleDays }) });
        return null;
      }
      if (this.state.tab === 'nonBlue') {
        if (user.followedBy === true) return createEl('span', { className: 'ox-tag ok', title: t('tagMutualTitle'), text: t('tagMutual') });
        if (user.followedBy === false) return createEl('span', { className: 'ox-tag', title: t('tagNfbTitle'), text: t('tagNfb') });
        return null;
      }
      if (this.state.tab !== 'unf') return null;
      const kind = StoreClass.classifyAccount(user);
      if (kind === 'restricted') return createEl('span', { className: 'ox-tag warn', title: t('tagRestrictedTitle'), text: t('tagRestricted') });
      if (kind === 'cleared') return createEl('span', { className: 'ox-tag', title: t('tagClearedTitle'), text: t('tagCleared') });
      return null;
    }

    buildNonBlueRowStatus(user) {
      const record = this.store.data.blueHistory[user.id];
      const group = this.store.getNonBlueGroup(user);
      const details = [];
      if (group === 'unknown') {
        const last = record ? t(record.lastKnownBlue ? 'nonBlueLastBlue' : 'nonBlueLastNoBlue') : t('nonBlueNoHistory');
        details.push(last);
      }
      if (record?.firstNoBlueAt) {
        const date = formatTimestamp(record.firstNoBlueAt);
        const duration = this.store.getNonBlueDuration(user.id);
        if (duration == null) {
          details.push(t('nonBlueFirstSeen', { date }));
        } else {
          const days = Math.floor(duration / 86400000);
          const period = days ? t('nonBlueDays', { n: days }) : t('nonBlueUnderDay');
          details.push(t('nonBlueObserved', { period, date }));
        }
      }
      if (record?.lostBlue && group === 'watching') {
        const labels = { avatar: 'nonBlueAvatarChanged', name: 'nonBlueNameChanged', handle: 'nonBlueHandleChanged' };
        const changes = record.changes.map((field) => t(labels[field])).join(' · ');
        details.push(t('nonBlueLost', { reason: changes || t('nonBlueReasonUnknown') }));
      }
      return createEl('div', {
        className: 'ox-meta',
        text: details.join(' · '),
        title: record?.lastNoBlueAt ? t('nonBlueLastChecked', { date: formatTimestamp(record.lastNoBlueAt) }) : undefined,
      });
    }

    canSelectInBatch(user) {
      return this.state.tab !== 'nonBlue' || this.store.getNonBlueGroup(user) === 'stable';
    }

    renderRow(user) {
      const status = this.state.rowStatus[user.id];
      const metaSpan = createEl('span', { text: this.buildRowMeta(user) });
      this.rowIndex.set(user.id, { user, metaSpan });
      const canSelect = this.canSelectInBatch(user);

      return createEl('div', { className: 'ox-row' }, [
        createEl('input', {
          type: 'checkbox',
          checked: this.state.selected.has(user.id),
          disabled: !canSelect,
          title: canSelect ? undefined : t('nonBlueProtected'),
          onChange: (e) => {
            if (e.target.checked && canSelect) this.state.selected.add(user.id);
            else this.state.selected.delete(user.id);
            this.refreshFooter();
          },
        }),
        createEl('img', { className: 'ox-av', 'data-uid': user.id, src: user.avatar || '', loading: 'lazy', decoding: 'async', alt: '' }),
        createEl('div', { className: 'ox-info' }, [
          createEl('div', { className: 'ox-name' }, [
            createEl('span', { className: 'ox-nm', 'data-uid': user.id, text: user.name || user.screen_name }),
            user.blue ? createEl('span', { className: `ox-badge${user.verifiedType === 'Business' ? ' gold' : ''}`, text: '✓' }) : null,
            this.buildRowTag(user),
          ]),
          createEl('a', {
            className: 'ox-handle',
            'data-uid': user.id,
            href: `/${user.screen_name}`,
            target: '_blank',
            rel: 'noopener',
            text: `@${user.screen_name}`,
          }),
          createEl('div', { className: 'ox-meta' }, [
            metaSpan,
            status ? createEl('span', { className: `ox-rs${status.err ? ' err' : ''}`, text: ` · ${status.text}` }) : null,
          ]),
          this.state.tab === 'nonBlue' ? this.buildNonBlueRowStatus(user) : null,
        ]),
        createEl('div', { className: 'ox-acts' }, [
          createEl('button', {
            className: 'ox-btn sm danger',
            disabled: this.state.bulking || (this.state.tab === 'nonBlue' && this.state.scanning),
            text: t('unfollowBtn'),
            onClick: () => this.unfollowOne(user),
          }),
          createEl('button', {
            className: 'ox-btn sm',
            title: t('ignoreTitle'),
            text: t('ignoreBtn'),
            onClick: () => this.ignoreAccount(user),
          }),
        ]),
      ]);
    }

    refreshFooter() {
      const total = this.state.visibleList.filter((user) => this.canSelectInBatch(user)).length;
      const selCount = this.state.selected.size;
      this.el.selN.textContent = selCount ? t('selectedN', { n: selCount }) : '';
      this.el.allCheck.disabled = this.state.tab === 'nonBlue' && !total;
      this.el.bulkBtn.disabled = this.state.tab === 'nonBlue' && !this.state.bulking && (!total || this.state.scanning);
      this.el.allCheck.checked = total > 0 && selCount === total;
    }

      // 曝光统计时间窗口计算：UTC 00:00 即北京时间 08:00
    getViewsCutoffMs() {
      const now = new Date();
      if (this.state.viewsRange === '24h') return now.getTime() - 24 * 3600 * 1000;
      return Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0);
    }

    getViewsWindowItems() {
      const snap = this.store?.data?.viewsSnapshot;
      if (!snap || !Array.isArray(snap.items)) return [];
      const cutoff = this.getViewsCutoffMs();
      return snap.items.filter((it) => it.createdAt >= cutoff).sort((a, b) => b.views - a.views || b.createdAt - a.createdAt);
    }

    getCommentSnapshot() {
      const snap = this.store?.data?.viewsSnapshot;
      if (!snap?.comments) return null;
      if (snap.accountId && this.viewerId && String(snap.accountId) !== String(this.viewerId)) return null;
      return snap.comments;
    }

    getCommentRows() {
      const people = this.getCommentSnapshot()?.people || [];
      const mode = this.state.viewsPane;
      let rows = people;
      if (mode === 'in') rows = people.filter((row) => row.inn > 0);
      else if (mode === 'gap') rows = people.filter((row) => row.out > 0 && row.inn === 0);
      else if (mode === 'both') rows = people.filter((row) => row.out > 0 && row.inn > 0);
      if (this.state.query) {
        const q = this.state.query;
        rows = rows.filter((row) =>
          (row.handle || '').toLowerCase().includes(q) ||
          (row.name || '').toLowerCase().includes(q) ||
          (row.outLatestText || '').toLowerCase().includes(q) ||
          (row.inLatestText || '').toLowerCase().includes(q)
        );
      }
      const score = (row) => (mode === 'in' ? row.inn : mode === 'both' ? row.out + row.inn : row.out);
      const time = (row) => (mode === 'in' ? row.inLatestAt : row.outLatestAt);
      return rows.slice().sort((a, b) => score(b) - score(a) || time(b) - time(a));
    }

    renderCommentPane(myHandle, commentSnap) {
      const E = this.el;
      const summary = commentSnap?.summary || null;
      const hasSnap = Boolean(this.store?.data?.viewsSnapshot);
      const winLabel = this.state.viewsRange === 'utc' ? t('viewsRangeUtc') : t('viewsRange24h');
      const account = myHandle ? `@${myHandle}` : this.viewerId ? `ID:${this.viewerId}` : '';
      E.vsTotalVal.textContent = summary ? fmtNum(summary.inboundComments) : '—';
      E.vsTotalLbl.textContent = t('cmtInComments');
      E.vsTotalSub.textContent = summary ? t('cmtPeople', { n: summary.inboundPeople }) : '—';
      E.vsPostsVal.textContent = summary ? fmtNum(summary.gapComments) : '—';
      E.vsPostsLbl.textContent = t('cmtGapComments');
      E.vsPostsSub.textContent = summary ? t('cmtPeople', { n: summary.gapPeople }) : '—';
      E.vsRepliesVal.textContent = summary ? fmtNum(summary.mutualPeople) : '—';
      E.vsRepliesLbl.textContent = t('cmtBoth');
      E.vsRepliesSub.textContent = summary ? t('cmtOutComments', { n: summary.outboundComments, people: summary.outboundPeople }) : '—';
      E.viewsSummary.hidden = false;
      E.hint.textContent = t('cmtHint', {
        window: winLabel,
        account: account || '—',
        posts: summary ? summary.postReplyCount : 0,
        known: summary ? summary.inboundComments : 0,
      });
      E.hint.hidden = false;

      const filtered = hasSnap ? this.getCommentRows() : [];
      this.state.visibleList = filtered;
      this.rowIndex.clear();
      const slice = filtered.slice(0, this.state.limit);
      const emptyText = !hasSnap ? t('cmtEmptyFirst') : !commentSnap ? t('cmtNeedRefresh') : t('cmtEmpty');
      const nodes = slice.length
        ? slice.map((row) => this.renderCommentRow(row, myHandle))
        : [createEl('div', { className: 'ox-empty', text: emptyText })];
      if (filtered.length > slice.length) {
        nodes.push(
          createEl('button', {
            className: 'ox-more',
            text: t('showMore', { n: filtered.length - slice.length }),
            onClick: () => {
              this.state.limit += PAGE_BATCH_SIZE;
              this.render();
            },
          })
        );
      }
      const prevTop = E.list.scrollTop;
      E.list.replaceChildren(...nodes);
      E.list.scrollTop = prevTop;
    }

    renderCommentRow(row, myHandle) {
      const mode = this.state.viewsPane;
      const outbound = mode !== 'in';
      const linkId = outbound ? row.outLatestId : row.inLatestId;
      const linkHandle = outbound ? myHandle : row.handle;
      const href = linkId
        ? linkHandle
          ? `/${linkHandle}/status/${linkId}`
          : `/i/web/status/${linkId}`
        : row.handle
          ? `/${row.handle}`
          : '#';
      const bits = [
        t('cmtCounts', { out: row.out || 0, inn: row.inn || 0 }),
        row.out ? t('cmtOutViews', { views: fmtNum(row.outViews || 0), likes: fmtNum(row.outLikes || 0) }) : '',
      ].filter(Boolean);
      const latestTime = outbound ? row.outLatestAt : row.inLatestAt;
      const latestText = outbound ? row.outLatestText : row.inLatestText;
      const otherText = mode === 'both' ? (outbound ? row.inLatestText : row.outLatestText) : row.inTargetText;
      return createEl('a', { className: 'ox-vrow', href, target: '_blank', rel: 'noopener' }, [
        createEl('div', { className: 'ox-vmain' }, [
          createEl('div', { className: 'ox-vtop' }, [
            createEl('span', { className: 'ox-tag post', text: row.name || `@${row.handle}` }),
            createEl('span', { className: 'ox-vtime', text: `@${row.handle}` }),
            latestTime ? createEl('span', { className: 'ox-vtime', text: formatTimestamp(latestTime) }) : null,
          ].filter(Boolean)),
          createEl('div', { className: 'ox-vtext', text: latestText || '—' }),
          otherText ? createEl('div', { className: 'ox-vtext', text: otherText }) : null,
          createEl('div', { className: 'ox-vmetrics' }, bits.map((text) => createEl('span', { text }))),
        ]),
        createEl('div', { className: 'ox-vright' }, [
          createEl('div', { className: 'ox-vnum', text: fmtNum(outbound ? row.out : row.inn) }),
          createEl('div', { className: 'ox-vlbl', text: outbound ? t('cmtOutShort') : t('cmtInShort') }),
        ]),
      ]);
    }

    renderViewRow(item, myHandle) {
      const link = myHandle ? `/${myHandle}/status/${item.id}` : `/i/web/status/${item.id}`;
      const isPost = item.type === 'post';
      const tagText = isPost
        ? t('viewsTagPost')
        : item.replyTo
          ? t('viewsReplyTo', { name: item.replyTo })
          : t('viewsTagReply');
      return createEl('a', { className: 'ox-vrow', href: link, target: '_blank', rel: 'noopener' }, [
        createEl('div', { className: 'ox-vmain' }, [
          createEl('div', { className: 'ox-vtop' }, [
            createEl('span', { className: `ox-tag${isPost ? ' post' : ''}`, text: tagText }),
            createEl('span', { className: 'ox-vtime', text: formatTimestamp(item.createdAt) }),
          ]),
          createEl('div', { className: 'ox-vtext', text: item.text || '—' }),
          createEl('div', { className: 'ox-vmetrics' }, [
            createEl('span', { text: `♥ ${fmtNum(item.likes)}` }),
            createEl('span', { text: `↻ ${fmtNum(item.retweets)}` }),
            createEl('span', { text: `💬 ${fmtNum(item.replies)}` }),
          ]),
        ]),
        createEl('div', { className: 'ox-vright' }, [
          createEl('div', { className: 'ox-vnum', text: fmtNum(item.views) }),
          createEl('div', { className: 'ox-vlbl', text: t('tabViews') }),
        ]),
      ]);
    }

    async fetchRecentViews() {
      if (this.state.viewsLoading || this.state.scanning) return;
      this.state.viewsLoading = true;
      this.el.viewsBtn.disabled = true;
      this.el.viewsBtn.textContent = t('viewsScanning');
      this.setStatusText(t('viewsScanning'));
      try {
        await this.ensureAccount();
        const acc = await this.resolveAccount();
        if (!acc.viewerId) {
          this.setStatusText(t('progNoAccount'));
          return;
        }
        // 仅按当前选中的时间窗口拉取，避免不必要的额外分页请求
        const sinceMs = this.getViewsCutoffMs();
        const resp = await this.bridge.request(
          'FETCH_RECENT_VIEWS',
          { viewerId: acc.viewerId, screenName: acc.handle, sinceMs },
          180000
        );
        if (!resp?.ok) {
          this.setStatusText(t('viewsFailed', { err: resp?.error || t('unknownErr') }));
          return;
        }
        await this.store.saveViewsSnapshot({
          fetchedAt: resp.fetchedAt || Date.now(),
          items: resp.items || [],
          comments: resp.comments || null,
          accountId: this.viewerId,
          handle: acc.handle || this.getHandle() || '',
        });
        const winItems = this.getViewsWindowItems();
        const posts = winItems.filter((x) => x.type === 'post').length;
        const replies = winItems.length - posts;
        const totalViews = winItems.reduce((sum, x) => sum + (x.views || 0), 0);
        this.setStatusText(
          t('viewsUpdated', { total: winItems.length, posts, replies, views: fmtNum(totalViews) }) +
            (resp.rateLimited ? ' (429)' : '') +
            (resp.warning ? ` · ${resp.warning}` : '')
        );
        this.render();
      } finally {
        this.state.viewsLoading = false;
        this.el.viewsBtn.disabled = false;
        this.el.viewsBtn.textContent = t('viewsScanBtn');
      }
    }

    render() {
      this.refreshDockBadge();
      if (!this.store || this.el.panel.hidden) return;
      const d = this.store.data;
      const E = this.el;
      const isViewsTab = this.state.tab === 'views';
      const isNonBlueTab = this.state.tab === 'nonBlue';

      const handle = this.getHandle();
      const identity = handle ? `@${handle}` : this.viewerId ? `ID:${this.viewerId}` : '';
      E.sub.textContent =
        (identity ? `${identity} · ` : '') +
        (d.lastScanAt ? t('lastScanSub', { date: formatTimestamp(d.lastScanAt), count: d.lastCount }) : t('neverScanned'));

      const nfbTotal = d.nonFollowback.filter((u) => !d.ignored[u.id]).length;
      const nonBlueCounts = { stable: 0, watching: 0, unknown: 0 };
      for (const user of d.nonBlue) {
        if (!d.ignored[user.id]) nonBlueCounts[this.store.getNonBlueGroup(user)]++;
      }
      const nonBlueTotal = nonBlueCounts.stable + nonBlueCounts.watching;
      const mutualApprox = d.lastScanAt ? Math.max(0, d.lastCount - d.nonFollowback.length) : null;

      E.statFollowingVal.textContent = d.lastScanAt ? fmtNum(d.lastCount) : '—';
      E.statMutualVal.textContent = mutualApprox != null ? fmtNum(mutualApprox) : '—';
      E.statNfbVal.textContent = d.lastScanAt ? fmtNum(nfbTotal) : '—';
      E.statNonBlueVal.textContent = d.lastScanAt ? fmtNum(nonBlueTotal) : '—';

      const unfAll = this.getFilteredBase('unf');
      const genuineN = unfAll.filter(StoreClass.isGenuineUnfollow).length;
      const winViewsAll = this.getViewsWindowItems();

      E.cUnf.textContent = String(genuineN);
      E.cReal.textContent = String(genuineN);
      E.cOdd.textContent = String(unfAll.length - genuineN);
      E.cNfb.textContent = String(nfbTotal);
      E.cNonBlue.textContent = String(nonBlueTotal);
      for (const [group, { button, count }] of Object.entries(E.nonBlueTabs)) {
        const active = group === this.state.nonBlueGroup;
        count.textContent = String(nonBlueCounts[group]);
        button.classList.toggle('on', active);
        button.setAttribute('aria-pressed', String(active));
      }
      E.cInactive.textContent = String((d.inactive || []).filter((u) => !d.ignored[u.id] && StoreClass.matchesInactiveFilter(u, 'all')).length);
      E.cViews.textContent = String(winViewsAll.length);

      const commentSnap = this.getCommentSnapshot();
      const commentSummary = commentSnap?.summary || null;
      const isCommentPane = isViewsTab && this.state.viewsPane !== 'list';
      E.cCmtList.textContent = String(winViewsAll.length);
      E.cCmtIn.textContent = String(commentSummary?.inboundPeople || 0);
      E.cCmtGap.textContent = String(commentSummary?.gapPeople || 0);
      E.cCmtBoth.textContent = String(commentSummary?.mutualPeople || 0);
      E.cmtListBtn.classList.toggle('on', this.state.viewsPane === 'list');
      E.cmtInBtn.classList.toggle('on', this.state.viewsPane === 'in');
      E.cmtGapBtn.classList.toggle('on', this.state.viewsPane === 'gap');
      E.cmtBothBtn.classList.toggle('on', this.state.viewsPane === 'both');

      E.scanBtn.hidden = isViewsTab || this.state.scanning;
      E.viewsBtn.hidden = !isViewsTab;
      E.viewsSummary.hidden = !isViewsTab || isCommentPane;
      E.cmtKinds.hidden = !isViewsTab;
      E.kinds.hidden = this.state.tab !== 'unf';
      E.nonBlueKinds.hidden = !isNonBlueTab;
      E.blueWrap.hidden = isViewsTab || isNonBlueTab || this.state.tab === 'inactive';
      E.onlyNfbWrap.hidden = !isNonBlueTab && this.state.tab !== 'inactive';
      E.sortSel.hidden = !isNonBlueTab && this.state.tab !== 'nfb';
      E.optLongestNoBlue.hidden = E.optLongestNoBlue.disabled = !isNonBlueTab;
      E.optShortestNoBlue.hidden = E.optShortestNoBlue.disabled = !isNonBlueTab;
      E.sortSel.value = isNonBlueTab ? this.state.nonBlueSort : this.state.sort;
      E.inactiveSel.hidden = this.state.tab !== 'inactive';
      E.inactiveSel.value = this.state.inactiveFilter;
      E.viewsRangeSel.hidden = !isViewsTab;
      E.viewsRangeSel.value = this.state.viewsRange;
      E.viewsTypeSel.hidden = !isViewsTab || isCommentPane;
      E.viewsTypeSel.value = this.state.viewsType;
      const showBulk = !isViewsTab && (!isNonBlueTab || this.state.nonBlueGroup === 'stable');
      E.allWrap.hidden = !showBulk;
      E.bulkBtn.hidden = !showBulk && !this.state.bulking;
      E.selN.hidden = !showBulk;

      if (isCommentPane) {
        this.renderCommentPane(handle, commentSnap);
        return;
      }

      if (isViewsTab) {
        const posts = winViewsAll.filter((x) => x.type === 'post');
        const replies = winViewsAll.filter((x) => x.type === 'reply');
        const postViews = posts.reduce((s, x) => s + (x.views || 0), 0);
        const replyViews = replies.reduce((s, x) => s + (x.views || 0), 0);
        const totalViews = postViews + replyViews;
        const hasSnap = Boolean(d.viewsSnapshot);

        E.vsTotalLbl.textContent = t('viewsTotalLbl');
        E.vsPostsLbl.textContent = t('viewsPostsLbl');
        E.vsRepliesLbl.textContent = t('viewsRepliesLbl');
        E.vsTotalVal.textContent = hasSnap ? fmtNum(totalViews) : '—';
        E.vsTotalSub.textContent = hasSnap ? t('viewsSubTotal', { n: winViewsAll.length }) : '—';
        E.vsPostsVal.textContent = hasSnap ? fmtNum(postViews) : '—';
        E.vsPostsSub.textContent = hasSnap ? t('viewsSubCount', { n: posts.length, avg: posts.length ? fmtNum(Math.round(postViews / posts.length)) : '0' }) : '—';
        E.vsRepliesVal.textContent = hasSnap ? fmtNum(replyViews) : '—';
        E.vsRepliesSub.textContent = hasSnap ? t('viewsSubCount', { n: replies.length, avg: replies.length ? fmtNum(Math.round(replyViews / replies.length)) : '0' }) : '—';

        const winLabel = this.state.viewsRange === 'utc' ? t('viewsRangeUtc') : t('viewsRange24h');
        E.hint.textContent = t('viewsHint', { window: winLabel });
        E.hint.hidden = false;

        let filtered = winViewsAll;
        if (this.state.viewsType !== 'all') filtered = filtered.filter((x) => x.type === this.state.viewsType);
        if (this.state.query) {
          const q = this.state.query;
          filtered = filtered.filter((x) => (x.text || '').toLowerCase().includes(q) || (x.replyTo || '').toLowerCase().includes(q));
        }
        this.state.visibleList = filtered;
        this.rowIndex.clear();

        const slice = filtered.slice(0, this.state.limit);
        const nodes = slice.length
          ? slice.map((it) => this.renderViewRow(it, handle))
          : [createEl('div', { className: 'ox-empty', text: hasSnap ? t('viewsEmptyWindow') : t('viewsEmptyFirst') })];
        if (filtered.length > slice.length) {
          nodes.push(
            createEl('button', {
              className: 'ox-more',
              text: t('showMore', { n: filtered.length - slice.length }),
              onClick: () => {
                this.state.limit += PAGE_BATCH_SIZE;
                this.render();
              },
            })
          );
        }
        const prevTop = E.list.scrollTop;
        E.list.replaceChildren(...nodes);
        E.list.scrollTop = prevTop;
        return;
      }

      const hintText = this.buildHintText();
      E.hint.textContent = hintText;
      E.hint.hidden = !hintText;

      const list = this.computeVisibleList();
      this.state.visibleList = list;
      const validIds = new Set(list.filter((u) => this.canSelectInBatch(u)).map((u) => u.id));
      for (const id of [...this.state.selected]) {
        if (!validIds.has(id)) this.state.selected.delete(id);
      }

      const slice = list.slice(0, this.state.limit);
      this.rowIndex.clear();
      const nodes = slice.length
        ? slice.map((u) => this.renderRow(u))
        : [createEl('div', { className: 'ox-empty', text: d.lastScanAt ? t('emptyNoMatch') : t('emptyFirst') })];

      if (list.length > slice.length) {
        nodes.push(
          createEl('button', {
            className: 'ox-more',
            text: t('showMore', { n: list.length - slice.length }),
            onClick: () => {
              this.state.limit += PAGE_BATCH_SIZE;
              this.render();
            },
          })
        );
      }

      const prevTop = E.list.scrollTop;
      E.list.replaceChildren(...nodes);
      E.list.scrollTop = prevTop;
      this.refreshFooter();
    }

    // ---------- 悬停资料卡 ----------
    attachHoverCardEvents() {
      this.el.list.addEventListener('mouseover', (e) => {
        const trigger = e.target.closest?.('[data-uid]');
        if (!trigger || trigger.contains(e.relatedTarget)) return;
        const entry = this.rowIndex.get(trigger.dataset.uid);
        if (!entry) return;
        clearTimeout(this.hoverState.showTimer);
        clearTimeout(this.hoverState.hideTimer);
        if (this.hoverState.uid === entry.user.id && !this.el.card.hidden) return;
        this.hoverState.showTimer = setTimeout(() => this.openHoverCard(trigger, entry.user), 380);
      });
      this.el.list.addEventListener('mouseout', (e) => {
        const trigger = e.target.closest?.('[data-uid]');
        if (!trigger || trigger.contains(e.relatedTarget)) return;
        this.scheduleHideCard(false);
      });
      this.el.list.addEventListener('scroll', () => this.scheduleHideCard(true), { passive: true });
    }

    scheduleHideCard(immediate) {
      clearTimeout(this.hoverState.showTimer);
      clearTimeout(this.hoverState.hideTimer);
      const hide = () => {
        this.el.card.hidden = true;
        this.hoverState.uid = null;
      };
      if (immediate) hide();
      else this.hoverState.hideTimer = setTimeout(hide, 240);
    }

    formatKnownSummary(info) {
      const names = info.users.map((x) => x.name || `@${x.screen_name}`);
      if (!info.total) return t('knownNone');
      if (info.total === 1) return t('known1', { a: names[0] });
      if (info.total === 2) return t('known2', { a: names[0], b: names[1] });
      if (info.total === 3 && names.length === 3) return t('known3', { a: names[0], b: names[1], c: names[2] });
      return t('knownMore', { a: names[0], b: names[1] || '', n: (info.total - Math.min(2, names.length)).toLocaleString('en-US') });
    }

    hydrateKnownBox(user, box) {
      const renderBox = (info) => {
        if (!info || !info.ok) return box.remove();
        const kids = [];
        if (info.users.length) {
          kids.push(
            createEl(
              'span',
              { className: 'ox-hc-kav' },
              info.users.map((u) => createEl('img', { src: u.avatar || '', alt: '' }))
            )
          );
        }
        kids.push(createEl('span', { className: 'ox-hc-ktxt', text: this.formatKnownSummary(info) }));
        box.replaceChildren(...kids);
        box.classList.remove('loading');
      };
      const cached = this.knownCache.get(user.id);
      if (cached && !(cached instanceof Promise)) return renderBox(cached);
      const req = cached || this.bridge.request('KNOWN_FOLLOWERS', { userId: user.id });
      this.knownCache.set(user.id, req);
      req.then((info) => {
        this.knownCache.set(user.id, info?.ok ? info : undefined);
        if (box.isConnected) renderBox(info);
      });
    }

    hydrateUserProfile(user) {
      if (user.bio !== undefined || this.profileCache.has(user.id)) return;
      const store = this.store;
      const req = this.bridge.request('USER_PROFILE', { screenName: user.screen_name });
      this.profileCache.set(user.id, req);
      req.then(async (resp) => {
        if (!resp?.ok || !resp.user) return;
        await store.patchUserProfile(user.id, resp.user, user);
        if (this.store === store && this.hoverState.uid === user.id && !this.el.card.hidden && this.hoverState.anchor?.isConnected) {
          this.openHoverCard(this.hoverState.anchor, user);
        }
      });
    }

    openHoverCard(anchor, user) {
      clearTimeout(this.hoverState.hideTimer);
      this.hoverState.uid = user.id;
      this.hoverState.anchor = anchor;
      const useLocalProfile = this.state.tab === 'nonBlue';
      if (!useLocalProfile) this.hydrateUserProfile(user);

      const url = `/${user.screen_name}`;
      const avatar = user.avatar || '';
      const cardAvatar = useLocalProfile ? avatar : avatar.replace(/_(normal|bigger|mini)\.(\w+)$/, '_200x200.$2');
      const fullNum = (n) => (typeof n === 'number' ? n.toLocaleString('en-US') : '—');
      const knownBox = useLocalProfile ? null : createEl('div', { className: 'ox-hc-known loading' });
      if (knownBox) this.hydrateKnownBox(user, knownBox);

      const nodes = [
        createEl('div', { className: 'ox-hc-top' }, [
          createEl('a', { href: url, target: '_blank', rel: 'noopener' }, [createEl('img', { className: 'ox-hc-av', src: cardAvatar, alt: '' })]),
          createEl(
            'button',
            {
              className: 'ox-hc-follow',
              disabled: this.state.bulking,
              onClick: () => {
                this.scheduleHideCard(true);
                this.unfollowOne(user);
              },
            },
            [createEl('span', { className: 'on', text: t('hcFollowing') }), createEl('span', { className: 'off', text: t('hcUnfollow') })]
          ),
        ]),
        createEl('div', { className: 'ox-hc-name' }, [
          createEl('a', { href: url, target: '_blank', rel: 'noopener', text: user.name || user.screen_name }),
          user.blue ? createEl('span', { className: `ox-badge${user.verifiedType === 'Business' ? ' gold' : ''}`, text: '✓' }) : null,
        ]),
        createEl('div', { className: 'ox-hc-handle' }, [
          createEl('a', { href: url, target: '_blank', rel: 'noopener', text: `@${user.screen_name}` }),
          user.followedBy ? createEl('span', { className: 'ox-hc-fy', text: t('hcFollowsYou') }) : null,
          StoreClass.classifyAccount(user) === 'restricted' ? createEl('span', { className: 'ox-tag warn', text: t('tagRestricted') }) : null,
        ]),
        user.bio ? createEl('div', { className: 'ox-hc-bio', text: user.bio }) : null,
        createEl('div', { className: 'ox-hc-counts' }, [
          createEl('a', { href: `${url}/following`, target: '_blank', rel: 'noopener' }, [createEl('b', { text: fullNum(user.followingCount) }), t('hcFollowingCount')]),
          createEl('a', { href: `${url}/verified_followers`, target: '_blank', rel: 'noopener' }, [createEl('b', { text: fullNum(user.followers) }), t('hcFollowersCount')]),
        ]),
        knownBox,
        createEl('a', { className: 'ox-hc-profile', href: url, target: '_blank', rel: 'noopener', text: t('hcViewProfile') }),
      ].filter(Boolean);

      this.el.card.replaceChildren(...nodes);
      this.el.card.hidden = false;

      const rect = anchor.getBoundingClientRect();
      const cw = this.el.card.offsetWidth;
      const ch = this.el.card.offsetHeight;
      const left = Math.max(8, Math.min(window.innerWidth - cw - 8, rect.left - 12));
      let top = rect.bottom + 8;
      if (top + ch > window.innerHeight - 8) top = Math.max(8, rect.top - ch - 8);
      this.el.card.style.left = `${left}px`;
      this.el.card.style.top = `${top}px`;
    }

    // ---------- 扫描控制 ----------
    setScanningState(active) {
      this.state.scanning = active;
      this.el.scanBtn.hidden = active;
      this.el.stopBtn.hidden = !active;
      this.el.stopBtn.disabled = false;
      this.el.stopBtn.textContent = t('scanStop');
      this.el.pwrap.hidden = !active;
      this.el.root.classList.toggle('ox-busy', active);
      clearInterval(this.scanTracker.timer);
      if (active) this.scanTracker.timer = setInterval(() => this.drawScanProgress(), 1000);
      else this.setDockProgress(null, null);
    }

    drawScanProgress() {
      if (!this.state.scanning) return;
      const { count, total, startedAt, note } = this.scanTracker;
      const elapsed = Date.now() - startedAt;
      const pct = total ? Math.min(99, Math.floor((count / total) * 100)) : 0;
      this.el.pfill.style.width = total ? `${pct}%` : '';
      this.el.pbar.classList.toggle('indet', !total);
      let line = total
        ? t('ptextWithTotal', { count, total, pct, elapsed: fmtDur(elapsed) })
        : t('ptextNoTotal', { count, elapsed: fmtDur(elapsed) });
      if (total && count > 20 && count < total) {
        line += t('ptextEta', { eta: fmtDur((elapsed / count) * (total - count)) });
      }
      this.el.ptext.textContent = line;
      this.setDockProgress(total ? pct : null, count);
      if (note) this.setStatusText(note);
    }

    handleScanProgress(evt) {
      this.scanTracker.count = evt.count || 0;
      if (evt.total) this.scanTracker.total = evt.total;
      this.scanTracker.note = evt.noteKey ? t(evt.noteKey, evt.noteParams) : evt.note || '';
      this.drawScanProgress();
    }

    readDomFollowingCount(handle) {
      if (!handle) return 0;
      const link = document.querySelector(`a[href="/${handle}/following" i]`);
      const hit = link?.textContent?.replace(/[,\s]/g, '').match(/^(\d+)/);
      return hit ? Number(hit[1]) : 0;
    }

    async startScan() {
      if (this.state.scanning || this.state.bulking) return;
      this.setStatusText(t('progDetecting'));
      const acc = await this.resolveAccount();
      if (this.state.scanning || this.state.bulking) return;
      if (!acc.viewerId) return this.setStatusText(t('progNoAccount'));

      const targetPath = acc.handle ? `/${acc.handle}/following` : null;
      const onFollowingPage = targetPath
        ? location.pathname.toLowerCase() === targetPath.toLowerCase()
        : /\/following\/?$/i.test(location.pathname);

      const token = ++this.scanTracker.token;
      const domTotal = this.readDomFollowingCount(acc.handle);
      Object.assign(this.scanTracker, {
        startedAt: Date.now(),
        count: 0,
        total: domTotal || acc.followingCount || this.store.data.lastCount || 0,
        note: '',
      });
      this.setScanningState(true);
      this.setStatusText(t('progReading'));
      this.drawScanProgress();
      this.render();

      const resp = await this.bridge.request('START_SCAN', {
        viewerId: acc.viewerId,
        allowScroll: onFollowingPage,
        expectTotal: this.scanTracker.total,
      });
      if (token !== this.scanTracker.token) return;

      if (resp.needScroll) {
        this.setScanningState(false);
        const err = resp.fastErr || t('unknownErr');
        if (targetPath) {
          sessionStorage.setItem('orbitx_autoscan', '1');
          this.setStatusText(t('progNeedScrollRedirect', { err }));
          setTimeout(() => {
            location.href = targetPath;
          }, 800);
        } else {
          this.setStatusText(t('progNeedScrollManual', { err }));
        }
        return;
      }
      try {
        await this.completeScan(resp, Date.now() - this.scanTracker.startedAt);
      } finally {
        this.setScanningState(false);
        this.render();
      }
    }

    async completeScan(resp, elapsedMs) {
      if (resp.error) return this.setStatusText(resp.error);
      const users = resp.users || [];
      if (!users.length) return this.setStatusText(resp.aborted ? t('progStoppedNoData') : t('progNoData'));
      const mutualN = users.filter((u) => u.followedBy === true).length;
      if (users.length >= 20 && mutualN === 0) return this.setStatusText(t('progApiChanged'));

      const partial = Boolean(resp.aborted);
      const added = await this.store.commitScan(users, {
        endReached: Boolean(resp.endReached) && !partial,
        partial,
        handle: this.cachedHandle,
      });
      const nfbN = users.filter((u) => u.followedBy === false).length;
      const modeLabel =
        resp.mode === 'fast'
          ? t('modeFast')
          : t('modeScroll') + (resp.fastErr ? t('modeFastErrSuffix', { err: resp.fastErr }) : '');

      this.setStatusText(
        (partial ? t('progDonePartial', { total: users.length }) : t('progDoneFull', { total: users.length })) +
          t('progDoneDetail', { mutual: mutualN, nfb: nfbN, added, dur: fmtDur(elapsedMs), mode: modeLabel }) +
          (!partial && !resp.endReached ? t('progNotEndWarn') : '')
      );
      window.scrollTo(0, 0);
      if (added) this.selectTab('unf');
      else this.render();
    }

    stopScan() {
      if (!this.state.scanning) return;
      this.el.stopBtn.disabled = true;
      this.el.stopBtn.textContent = t('scanStopping');
      this.scanTracker.note = t('progStoppingSave');
      this.setStatusText(this.scanTracker.note);
      this.bridge.notify('STOP_SCAN');
      const token = this.scanTracker.token;
      setTimeout(() => {
        if (this.state.scanning && token === this.scanTracker.token) {
          this.scanTracker.token++;
          this.setScanningState(false);
          this.setStatusText(t('progStopped'));
        }
      }, 3000);
    }

    // ---------- 交互操作：全选、忽略、取关、导出 ----------
    toggleSelectAll(checked) {
      this.state.selected.clear();
      if (checked) {
        for (const u of this.state.visibleList) {
          if (this.canSelectInBatch(u)) this.state.selected.add(u.id);
        }
      }
      this.render();
    }

    async ignoreAccount(user) {
      this.state.selected.delete(user.id);
      await this.store.markIgnored(user.id);
      this.render();
    }

    async performUnfollow(user) {
      this.state.rowStatus[user.id] = { text: t('rowUnfollowing') };
      this.render();
      let res = await this.bridge.request('UNFOLLOW', { userId: user.id });
      if (!res?.ok) {
        this.state.rowStatus[user.id] = { text: t('rowApiFailFallback', { err: res?.error || '' }) };
        this.render();
        res = await chrome.runtime
          .sendMessage({
            cmd: 'TAB_UNFOLLOW',
            payload: { userId: user.id, handle: user.screen_name, origin: location.origin },
          })
          .catch((e) => ({ ok: false, error: String(e) }));
      }
      if (res?.ok) {
        this.state.selected.delete(user.id);
        delete this.state.rowStatus[user.id];
        await this.store.removeAfterUnfollow(user.id);
      } else {
        this.state.rowStatus[user.id] = { text: t('rowFailed', { err: res?.error || t('unknownErr') }), err: true };
      }
      this.render();
      return Boolean(res?.ok);
    }

    async unfollowOne(user) {
      if (this.state.bulking || (this.state.tab === 'nonBlue' && this.state.scanning)) return;
      const message = this.canSelectInBatch(user) ? 'confirmSingleUnfollow' : 'confirmNonBlueUnfollow';
      if (!confirm(t(message, { name: user.screen_name }))) return;
      await this.performUnfollow(user);
    }

    async runBatchUnfollow() {
      if (this.state.bulking) {
        this.state.stopBulk = true;
        this.el.bulkBtn.textContent = t('scanStopping');
        return;
      }
      if (this.state.tab === 'nonBlue') {
        if (this.state.scanning) return;
        const store = this.store;
        await store.load();
        if (this.store !== store || this.state.tab !== 'nonBlue' || this.state.scanning || this.state.bulking) return;
        this.render();
      }
      const targets = this.state.visibleList.filter((u) => this.state.selected.has(u.id) && this.canSelectInBatch(u));
      if (!targets.length) return this.setStatusText(t('bulkSelectFirst'));
      if (!confirm(t('confirmBulkUnfollow', { n: targets.length, min: BATCH_DELAY_MIN_MS / 1000, max: BATCH_DELAY_MAX_MS / 1000 }))) return;

      this.state.bulking = true;
      this.state.stopBulk = false;
      this.el.bulkBtn.textContent = t('bulkStop');
      let ok = 0;
      let fail = 0;

      for (let i = 0; i < targets.length && !this.state.stopBulk; i++) {
        this.setStatusText(t('bulkProgress', { cur: i + 1, total: targets.length, ok, fail }));
        if (await this.performUnfollow(targets[i])) ok++;
        else fail++;
        if (fail >= 3 && ok === 0) {
          this.setStatusText(t('bulkRateLimitStop'));
          break;
        }
        if (i < targets.length - 1 && !this.state.stopBulk) {
          await sleep(BATCH_DELAY_MIN_MS + Math.random() * (BATCH_DELAY_MAX_MS - BATCH_DELAY_MIN_MS));
        }
      }

      if (!(fail >= 3 && ok === 0)) {
        this.setStatusText(t('bulkDone', { ok, fail, stopped: this.state.stopBulk ? t('bulkDoneStopped') : '' }));
      }
      this.state.bulking = false;
      this.el.bulkBtn.textContent = t('bulkUnfollow');
      this.render();
    }

    exportCsv() {
      const list = this.state.visibleList;
      if (!list.length) return this.setStatusText(t('csvEmpty'));
      if (this.state.tab === 'views' && this.state.viewsPane !== 'list') {
        const rows = [t('cmtCsvHeaders')].concat(
          list.map((row) => [
            row.handle,
            row.name,
            row.out,
            row.inn,
            row.outViews,
            row.outLikes,
            row.outLatestAt ? formatTimestamp(row.outLatestAt) : '',
            row.outLatestText,
            row.inLatestAt ? formatTimestamp(row.inLatestAt) : '',
            row.inLatestText,
            row.inTargetText,
          ])
        );
        const csv = '\ufeff' + rows.map((r) => r.map((cell) => `"${String(cell ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
        const link = createEl('a', {
          href: URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' })),
          download: `orbitx-${t('cmtCsvFile')}-${this.getHandle() || 'account'}-${formatTimestamp(Date.now()).slice(0, 10)}.csv`,
        });
        document.body.append(link);
        link.click();
        link.remove();
        return;
      }
      if (this.state.tab === 'views') {
        const myHandle = this.getHandle();
        const rows = [t('viewsCsvHeaders')].concat(
          list.map((it) => [
            it.type === 'post' ? t('viewsTagPost') : t('viewsTagReply'),
            formatTimestamp(it.createdAt),
            it.views,
            it.likes,
            it.retweets,
            it.replies,
            it.bookmarks,
            it.text,
            myHandle ? `${location.origin}/${myHandle}/status/${it.id}` : `${location.origin}/i/web/status/${it.id}`,
          ])
        );
        const csv = '\ufeff' + rows.map((r) => r.map((cell) => `"${String(cell ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
        const link = createEl('a', {
          href: URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' })),
          download: `orbitx-${t('viewsCsvFile')}-${formatTimestamp(Date.now()).slice(0, 10)}.csv`,
        });
        document.body.append(link);
        link.click();
        link.remove();
        return;
      }
      const stateCopy = {
        real: t('csvStateReal'),
        restricted: t('csvStateRestricted'),
        cleared: t('csvStateCleared'),
      };
      const rows = [t('csvHeaders')].concat(
        list.map((u) => [
          u.name,
          `@${u.screen_name}`,
          `${location.origin}/${u.screen_name}`,
          u.followers,
          u.blue == null || (this.state.tab === 'nonBlue' && this.store.getNonBlueGroup(u) === 'unknown')
            ? ''
            : t(u.blue ? 'csvYes' : 'csvNo'),
          this.state.tab === 'unf'
            ? stateCopy[StoreClass.classifyAccount(u)]
            : this.state.tab === 'nonBlue'
              ? this.store.getNonBlueGroup(u) === 'unknown'
                ? t('nonBlueUnknown')
                : u.followedBy === true
                  ? t('csvStateNonBlueMutual')
                  : t('csvStateNonBlueNfb')
              : this.state.tab === 'inactive'
                ? u.statuses === 0
                  ? t('csvStateZero')
                  : t('csvStateIdle', { d: u.idleDays || 0 })
                : t('csvStateNfb'),
          typeof u.statuses === 'number' ? u.statuses : '',
          typeof u.likes === 'number' ? u.likes : '',
          typeof u.idleDays === 'number' ? u.idleDays : '',
          typeof u.followOrder === 'number' ? u.followOrder + 1 : '',
          u.detectedAt ? formatTimestamp(u.detectedAt) : '',
        ])
      );
      const csv = '\ufeff' + rows.map((r) => r.map((cell) => `"${String(cell ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
      const fileTag =
        this.state.tab === 'unf'
          ? t('csvFileUnf')
          : this.state.tab === 'nonBlue'
            ? t('csvFileNonBlue')
            : this.state.tab === 'inactive'
              ? t('csvFileInactive')
              : t('csvFileNfb');
      const link = createEl('a', {
        href: URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' })),
        download: `orbitx-${fileTag}-${formatTimestamp(Date.now()).slice(0, 10)}.csv`,
      });
      document.body.append(link);
      link.click();
      link.remove();
    }

    // ---------- 启动生命周期 ----------
    async mount() {
      const { orbitx_lang: savedLang } = await chrome.storage.local.get('orbitx_lang');
      if (I18N) I18N.setLang(savedLang || 'auto');
      this.refreshLabels();

      for (let i = 0; i < 20 && !(this.viewerId = readCookieViewerId()); i++) await sleep(400);
      if (!this.viewerId) {
        const resp = await this.bridge.request('RESOLVE_VIEWER', {}, 8000);
        if (resp?.viewerId) this.viewerId = String(resp.viewerId);
        if (resp?.screen_name) this.cachedHandle = sanitizeHandle(resp.screen_name) || this.cachedHandle;
        if (typeof resp?.followingCount === 'number') this.cachedFollowingTotal = resp.followingCount;
      }
      if (!this.viewerId) return;

      this.store = new StoreClass(this.viewerId);
      await this.store.load();
      if (this.store.data.myHandle && !this.cachedHandle) this.cachedHandle = this.store.data.myHandle;

      const applyEnabled = (enabled, openAfter) => {
        if (enabled) {
          if (!this.el.root.isConnected) {
            document.body.append(this.el.root);
            this.syncTheme();
            this.refreshLabels();
            chrome.storage.local.get('orbitx_dock_y').then(({ orbitx_dock_y }) => {
              this.positionDock(typeof orbitx_dock_y === 'number' ? orbitx_dock_y * window.innerHeight : null);
            });
            this.refreshDockBadge();
          }
          if (openAfter) this.setPanelOpen(true);
        } else {
          if (this.state.scanning) this.stopScan();
          if (this.state.bulking) this.state.stopBulk = true;
          this.setPanelOpen(false);
          this.el.root.remove();
        }
      };

      chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== 'local') return;
        if (changes.orbitx_enabled) applyEnabled(Boolean(changes.orbitx_enabled.newValue), true);
        if (changes.orbitx_lang && I18N) {
          I18N.setLang(changes.orbitx_lang.newValue || 'auto');
          this.refreshLabels();
        }
      });

      const { orbitx_enabled } = await chrome.storage.local.get('orbitx_enabled');
      const isEnabled = orbitx_enabled === undefined ? true : Boolean(orbitx_enabled);
      applyEnabled(isEnabled, false);
      if (!isEnabled) return;

      if (sessionStorage.getItem('orbitx_autoscan')) {
        sessionStorage.removeItem('orbitx_autoscan');
        this.setPanelOpen(true);
        this.setStatusText(t('progWaitFollowingList'));
        await waitForElement('[data-testid="UserCell"]', 15000);
        await sleep(1000);
        this.startScan();
      } else if (sessionStorage.getItem('orbitx_autoviews')) {
        sessionStorage.removeItem('orbitx_autoviews');
        this.setPanelOpen(true);
        this.selectTab('views');
        this.setStatusText(t('viewsScanning'));
        await waitForElement('article[data-testid="tweet"]', 15000);
        await sleep(1200);
        this.fetchRecentViews();
      }
    }
  }

  new OrbitXWorkspace().mount();
})();
