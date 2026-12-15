/**
 * OrbitX Page Bridge (MAIN world)
 * 全新原创实现：负责只读监听 X 页面网络请求、自动发现 GraphQL 接口编号、
 * 多源识别当前登录账号、分页拉取关注列表以及执行取关与用户资料查询。
 */
(() => {
  if (window.__orbitxBridgeReady) return;
  window.__orbitxBridgeReady = true;

  const CHANNEL_CMD = 'ORBITX_CMD';
  const CHANNEL_EVT = 'ORBITX_EVT';

  // X 网页版公开客户端令牌（优先使用页面真实请求捕获到的 Authorization）
  const PUBLIC_WEB_BEARER =
    'Bearer AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs%3D1Zv7ttfk8LF81IUq16cHjhLTvJu4FA33AGWWjCpTnA';

  const DEFAULT_GQL_FEATURES = Object.freeze({
    rweb_video_screen_enabled: false,
    profile_label_improvements_pcf_label_in_post_enabled: true,
    rweb_tipjar_consumption_enabled: true,
    responsive_web_graphql_exclude_directive_enabled: true,
    verified_phone_label_enabled: false,
    creator_subscriptions_tweet_preview_api_enabled: true,
    responsive_web_graphql_timeline_navigation_enabled: true,
    responsive_web_graphql_skip_user_profile_image_extensions_enabled: false,
    premium_content_api_read_enabled: false,
    communities_web_enable_tweet_community_results_fetch: true,
    c9s_tweet_anatomy_moderator_badge_enabled: true,
    responsive_web_grok_analyze_button_fetch_trends_enabled: false,
    responsive_web_grok_analyze_post_followups_enabled: false,
    responsive_web_jetfuel_frame: false,
    responsive_web_grok_share_attachment_enabled: false,
    articles_preview_enabled: true,
    responsive_web_edit_tweet_api_enabled: true,
    graphql_is_translatable_rweb_tweet_is_translatable_enabled: true,
    view_counts_everywhere_api_enabled: true,
    longform_notetweets_consumption_enabled: true,
    responsive_web_twitter_article_tweet_consumption_enabled: true,
    tweet_awards_web_tipping_enabled: false,
    responsive_web_grok_show_grok_translated_post: false,
    responsive_web_grok_analysis_button_from_backend: false,
    creator_subscriptions_quote_tweet_preview_enabled: false,
    freedom_of_speech_not_reach_fetch_enabled: true,
    standardized_nudges_misinfo: true,
    tweet_with_visibility_results_prefer_gql_limited_actions_policy_enabled: true,
    longform_notetweets_rich_text_read_enabled: true,
    longform_notetweets_inline_media_enabled: true,
    responsive_web_grok_image_annotation_enabled: false,
    responsive_web_enhance_cards_enabled: false,
  });

  const RE_FOLLOWING_OP = /\/graphql\/([^/]+)\/Following(?:\?|$)/;
  const RE_ANY_GQL = /\/graphql\/([^/]+)\/([A-Za-z0-9_]+)(?:\?|$)/;
  const RE_ACCOUNT_API = /\/(account\/(settings|verify_credentials)\.json|graphql\/[^/]+\/Viewer)(?:\?|$)/;
  const RE_POST_FEED_OP = /\/graphql\/[^/]+\/(?:\w*Timeline\w*|UserTweets(?:AndReplies)?|UserMedia|UserLikes|Likes|Bookmarks|TweetDetail|TweetResults?ByRestIds?)(?:\?|$)/i;
  const TIMELINE_VIEW_CACHE_LIMIT = 3000;
  const PROFILE_TIMELINES = {
    UserOriginalsTimeline: { withQuickPromoteEligibilityTweetFields: true },
    UserRepliesTimeline: { withCommunity: true },
  };

  // X's profile timelines use the web client's GraphQL feature switches.
  const PROFILE_TIMELINE_FEATURES = {
    rweb_video_screen_enabled: false,
    rweb_cashtags_enabled: true,
    profile_label_improvements_pcf_label_in_post_enabled: true,
    responsive_web_profile_redirect_enabled: true,
    rweb_tipjar_consumption_enabled: false,
    verified_phone_label_enabled: false,
    creator_subscriptions_tweet_preview_api_enabled: true,
    responsive_web_graphql_timeline_navigation_enabled: true,
    premium_content_api_read_enabled: false,
    communities_web_enable_tweet_community_results_fetch: true,
    c9s_tweet_anatomy_moderator_badge_enabled: true,
    responsive_web_grok_analyze_button_fetch_trends_enabled: false,
    responsive_web_grok_analyze_post_followups_enabled: true,
    rweb_cashtags_composer_attachment_enabled: true,
    responsive_web_jetfuel_frame: true,
    rweb_sports_post_context_enabled: true,
    x_elections_post_context_enabled: true,
    responsive_web_grok_share_attachment_enabled: true,
    responsive_web_grok_annotations_enabled: true,
    articles_preview_enabled: true,
    responsive_web_edit_tweet_api_enabled: true,
    rweb_conversational_replies_downvote_enabled: false,
    graphql_is_translatable_rweb_tweet_is_translatable_enabled: true,
    view_counts_everywhere_api_enabled: true,
    longform_notetweets_consumption_enabled: true,
    responsive_web_twitter_article_tweet_consumption_enabled: true,
    content_disclosure_indicator_enabled: true,
    content_disclosure_ai_generated_indicator_enabled: true,
    responsive_web_grok_show_grok_translated_post: true,
    responsive_web_grok_analysis_button_from_backend: true,
    post_ctas_fetch_enabled: false,
    freedom_of_speech_not_reach_fetch_enabled: true,
    standardized_nudges_misinfo: true,
    tweet_with_visibility_results_prefer_gql_limited_actions_policy_enabled: true,
    longform_notetweets_rich_text_read_enabled: true,
    longform_notetweets_inline_media_enabled: false,
    responsive_web_nested_quote_preview_enabled: true,
    responsive_web_grok_image_annotation_enabled: true,
    responsive_web_grok_imagine_annotation_enabled: true,
    responsive_web_made_on_x_label_enabled: false,
    responsive_web_grok_community_note_auto_translation_is_enabled: true,
    responsive_web_enhance_cards_enabled: false,
  };

  const waitMs = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  function readCookieValue(name) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = document.cookie.match(new RegExp(`(?:^|;\\s*)${escaped}=([^;]+)`));
    return match ? match[1] : '';
  }

  function parseViewerIdFromCookie() {
    const raw = readCookieValue('twid');
    if (!raw) return null;
    try {
      const m = decodeURIComponent(raw).match(/u=(\d+)/);
      return m ? m[1] : null;
    } catch {
      return null;
    }
  }

  // 使用队列迭代遍历 GraphQL 响应树，提取用户节点与 Bottom 分页游标
  function extractTimelinePayload(rootObj) {
    const rawUsers = [];
    let nextCursor = null;
    if (!rootObj || typeof rootObj !== 'object') return { rawUsers, nextCursor };

    const queue = [rootObj];
    let head = 0;
    while (head < queue.length) {
      const node = queue[head++];
      if (!node || typeof node !== 'object') continue;
      if (Array.isArray(node)) {
        for (let i = 0; i < node.length; i++) queue.push(node[i]);
        continue;
      }
      if (node.user_results && node.user_results.result) {
        rawUsers.push(node.user_results.result);
      }
      if (!nextCursor && node.cursorType === 'Bottom' && typeof node.value === 'string' && node.value) {
        nextCursor = node.value;
      }
      const keys = Object.keys(node);
      for (let i = 0; i < keys.length; i++) {
        const val = node[keys[i]];
        if (val && typeof val === 'object') queue.push(val);
      }
    }
    return { rawUsers, nextCursor };
  }

  // 在用户节点及其子对象中兼容提取新版/旧版 X 的数值统计字段
  function pickNumericField(rootObj, candidateKeys) {
    if (!rootObj || typeof rootObj !== 'object') return null;
    for (const k of candidateKeys) {
      if (typeof rootObj[k] === 'number') return rootObj[k];
    }
    for (const subKey of ['legacy', 'tweet_counts', 'action_counts', 'activity_counts', 'profile_counts', 'counts', 'relationship_counts']) {
      const sub = rootObj[subKey];
      if (!sub || typeof sub !== 'object') continue;
      for (const k of candidateKeys) {
        if (typeof sub[k] === 'number') return sub[k];
      }
    }
    return null;
  }

  // 将 X 新旧版本的 GraphQL 用户结构统一映射为 OrbitX 标准对象
  function mapGraphqlUser(rawNode) {
    let node = rawNode;
    if (node && node.__typename === 'UserWithVisibilityResults' && node.user) {
      node = node.user;
    }
    if (!node || !node.rest_id) return null;

    const legacy = node.legacy || {};
    const core = node.core || {};
    const rel = node.relationship_perspectives || {};
    const counts = node.relationship_counts || {};

    let isFollowingMe =
      rel.followed_by !== undefined
        ? rel.followed_by
        : legacy.followed_by !== undefined
          ? legacy.followed_by
          : node.followed_by;
    if (isFollowingMe === undefined && (node.legacy || node.relationship_perspectives)) {
      isFollowingMe = false;
    }

    const followers =
      typeof counts.followers === 'number'
        ? counts.followers
        : typeof legacy.followers_count === 'number'
          ? legacy.followers_count
          : null;

    const followingCount =
      typeof counts.following === 'number'
        ? counts.following
        : typeof legacy.friends_count === 'number'
          ? legacy.friends_count
          : null;

    const statuses = pickNumericField(node, ['statuses_count', 'tweets_count', 'tweet_count', 'tweets']);
    const likes = pickNumericField(node, ['favourites_count', 'favorites_count', 'likes_count', 'likes']);

    return {
      id: String(node.rest_id),
      screen_name: core.screen_name || legacy.screen_name || '',
      name: core.name || legacy.name || '',
      avatar: node.avatar?.image_url || legacy.profile_image_url_https || '',
      blue: typeof node.is_blue_verified === 'boolean' ? node.is_blue_verified : null,
      verifiedType: node.verification?.verified_type || legacy.verified_type || '',
      followers,
      followedBy: isFollowingMe === undefined || isFollowingMe === null ? null : Boolean(isFollowingMe),
      interstitial: node.profile_metadata?.profile_interstitial_type || legacy.profile_interstitial_type || '',
      followingCount,
      statuses,
      likes,
      bio: String(node.profile_bio?.description || legacy.description || '').slice(0, 200),
    };
  }

  function readGraphqlError(body) {
    const err = body?.errors?.[0];
    if (!err || typeof err !== 'object') return { message: '', variable: '' };
    const path = Array.isArray(err.path) ? err.path : [];
    const variable = path[0] === 'variable' && typeof path[1] === 'string' ? path[1] : '';
    return { message: String(err.message || ''), variable };
  }

  function readCount(value) {
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (typeof value === 'string' && value.trim() && !Number.isNaN(Number(value))) return Number(value);
    if (value && typeof value === 'object') {
      if (value.count != null) return readCount(value.count);
      if (value.value != null) return readCount(value.value);
    }
    return 0;
  }

  function readViewCount(node) {
    for (const field of [
      node?.views, node?.ext_views, node?.legacy?.ext_views,
      node?.view_count, node?.counts?.view_count, node?.legacy?.view_count, node?.legacy?.views_count,
    ]) {
      const value = field?.count ?? field?.value ?? field;
      const count = typeof value === 'string' && /^\d+$/.test(value.trim()) ? Number(value) : value;
      if (Number.isSafeInteger(count) && count >= 0) return count;
    }
    return null;
  }

  function isPostFeedUrl(url) {
    if (!RE_POST_FEED_OP.test(url)) return false;
    try {
      return /^(?:api\.)?(?:x|twitter)\.com$/i.test(new URL(url, location.origin).hostname);
    } catch {
      return false;
    }
  }

  function readMetrics(node) {
    const own = readOwnMetrics(node);
    const nested = node?.tweet || node?.result;
    if (nested && typeof nested === 'object') {
      const extra = readOwnMetrics(nested);
      if (extra.views > own.views) own.views = extra.views;
      if (extra.likes > own.likes) own.likes = extra.likes;
      if (extra.retweets > own.retweets) own.retweets = extra.retweets;
      if (extra.replies > own.replies) own.replies = extra.replies;
      if (extra.bookmarks > own.bookmarks) own.bookmarks = extra.bookmarks;
    }
    return own;
  }

  function readOwnMetrics(node) {
    const counts = node?.counts || {};
    const legacy = node?.legacy || {};
    return {
      views: readViewCount(node) ?? 0,
      likes: readCount(counts.favorite_count) || readCount(counts.like_count) || readCount(legacy.favorite_count),
      retweets: readCount(counts.retweet_count) || readCount(legacy.retweet_count),
      replies: readCount(counts.reply_count) || readCount(legacy.reply_count),
      bookmarks: readCount(counts.bookmark_count) || readCount(legacy.bookmark_count),
    };
  }

  function sameViewer(authorId, viewerId) {
    if (authorId == null || authorId === '' || viewerId == null || viewerId === '') return false;
    const a = String(authorId);
    const b = String(viewerId);
    if (a === b) return true;
    return /^\d{16,}$/.test(a) && /^\d{16,}$/.test(b) && a.slice(0, 15) === b.slice(0, 15);
  }

  // 同一条推文可能先出现一份没有互动数的壳，后面才是带 views/counts 的完整对象。按 id 保留数字更大的那份。
  function indexTweetMetrics(rootObj) {
    const byId = new Map();
    const stack = [rootObj];
    let seen = 0;
    while (stack.length && seen < 20000) {
      const node = stack.pop();
      seen++;
      if (!node || typeof node !== 'object') continue;
      if (Array.isArray(node)) {
        for (let i = 0; i < node.length; i++) stack.push(node[i]);
        continue;
      }
      const id = node.rest_id || node.legacy?.id_str || node.id_str || (/^\d{15,}$/.test(String(node.id || '')) ? String(node.id) : '');
      if (id) {
        const metrics = readMetrics(node);
        const key = String(id);
        const prev = byId.get(key);
        if (prev) upgradeMetrics(prev, metrics);
        else byId.set(key, metrics);
      }
      const keys = Object.keys(node);
      for (let i = 0; i < keys.length; i++) {
        const val = node[keys[i]];
        if (val && typeof val === 'object') stack.push(val);
      }
    }
    return byId;
  }

  // 提取推文/回复时间线中的条目与分页游标。
  function normHandle(value) {
    return String(value || '').replace(/^@/, '').trim();
  }

  function readTweetRecord(rawNode) {
    let node = rawNode;
    if (node && node.__typename === 'TweetWithVisibilityResults' && node.tweet) node = node.tweet;
    if (!node || typeof node !== 'object') return null;
    const legacy = node.legacy || {};
    const details = node.details || {};
    const author = node.core?.user_results?.result || {};
    const authorCore = author.core || author.legacy || {};
    const replyUser = node.reply_to_user_results?.result || {};
    const replyCore = replyUser.core || replyUser.legacy || {};
    const fullText = String(details.full_text || legacy.full_text || '');
    const id = String(node.rest_id || legacy.id_str || '');
    if (!id) return null;
    let createdAt = NaN;
    if (typeof details.created_at_ms === 'number') createdAt = details.created_at_ms;
    else if (typeof details.created_at_ms === 'string' && details.created_at_ms && !Number.isNaN(Number(details.created_at_ms))) {
      createdAt = Number(details.created_at_ms);
    } else if (legacy.created_at) createdAt = Date.parse(legacy.created_at);
    if (Number.isNaN(createdAt)) return null;
    const replyToStatusId = String(node.reply_to_results?.rest_id || legacy.in_reply_to_status_id_str || '');
    const replyTo = replyCore.screen_name || legacy.in_reply_to_screen_name || '';
    const replyToUserId = String(replyUser.rest_id || replyUser.id_str || legacy.in_reply_to_user_id_str || '');
    const metrics = readMetrics(rawNode);
    return {
      id,
      authorId: String(author.rest_id || author.id_str || legacy.user_id_str || ''),
      screenName: authorCore.screen_name || '',
      name: authorCore.name || '',
      text: fullText.replace(/\s+/g, ' ').slice(0, 140),
      createdAt,
      isReply: Boolean(replyToStatusId || replyTo || replyToUserId),
      replyTo,
      replyToUserId,
      replyToStatusId,
      views: metrics.views,
      likes: metrics.likes,
      retweets: metrics.retweets,
      replies: metrics.replies,
      bookmarks: metrics.bookmarks,
      isRetweet: Boolean(node.retweeted_status_result || legacy.retweeted_status_result || /^RT @/i.test(fullText)),
    };
  }

  function upgradeMetrics(prev, next) {
    if (next.views > prev.views) prev.views = next.views;
    if (next.likes > prev.likes) prev.likes = next.likes;
    if (next.retweets > prev.retweets) prev.retweets = next.retweets;
    if (next.replies > prev.replies) prev.replies = next.replies;
    if (next.bookmarks > prev.bookmarks) prev.bookmarks = next.bookmarks;
    if (!prev.replyTo && next.replyTo) prev.replyTo = next.replyTo;
    if (!prev.replyToUserId && next.replyToUserId) prev.replyToUserId = next.replyToUserId;
    if (!prev.replyToStatusId && next.replyToStatusId) prev.replyToStatusId = next.replyToStatusId;
    if (!prev.text && next.text) prev.text = next.text;
    if (!prev.screenName && next.screenName) prev.screenName = next.screenName;
    if (!prev.name && next.name) prev.name = next.name;
  }

  // 用同一次时间线结果归纳评论往来，不再为评论单独请求。
  function buildCommentReport(mine, others, viewerId, myHandle, sinceMs) {
    const me = normHandle(myHandle).toLowerCase();
    const cutoff = Number(sinceMs) || 0;
    const myIds = new Set(mine.map((item) => item.id));
    const mineById = new Map(mine.map((item) => [item.id, item]));
    const people = new Map();

    const touch = (handle, name) => {
      const raw = normHandle(handle);
      const key = raw.toLowerCase();
      if (!key || (me && key === me)) return null;
      let row = people.get(key);
      if (!row) {
        row = {
          handle: raw,
          name: name || '',
          out: 0,
          inn: 0,
          outViews: 0,
          outLikes: 0,
          outLatestAt: 0,
          outLatestText: '',
          outLatestId: '',
          inLatestAt: 0,
          inLatestText: '',
          inLatestId: '',
          inTargetText: '',
        };
        people.set(key, row);
      } else if (name && !row.name) row.name = name;
      return row;
    };

    for (const item of mine) {
      if (item.type !== 'reply' || item.createdAt < cutoff) continue;
      const row = touch(item.replyTo, '');
      if (!row) continue;
      row.out += 1;
      row.outViews += item.views || 0;
      row.outLikes += item.likes || 0;
      if (item.createdAt >= row.outLatestAt) {
        row.outLatestAt = item.createdAt;
        row.outLatestText = item.text || '';
        row.outLatestId = item.id;
      }
    }

    for (const other of others) {
      if (!other || other.createdAt < cutoff) continue;
      const toMe =
        sameViewer(other.replyToUserId, viewerId) ||
        (me && normHandle(other.replyTo).toLowerCase() === me) ||
        (other.replyToStatusId && myIds.has(other.replyToStatusId));
      if (!toMe) continue;
      const row = touch(other.screenName, other.name);
      if (!row) continue;
      row.inn += 1;
      if (other.createdAt >= row.inLatestAt) {
        row.inLatestAt = other.createdAt;
        row.inLatestText = other.text || '';
        row.inLatestId = other.id;
        const target = other.replyToStatusId ? mineById.get(other.replyToStatusId) : null;
        row.inTargetText = target?.text || '';
      }
    }

    const list = [...people.values()];
    const sum = (rows, field) => rows.reduce((total, row) => total + (row[field] || 0), 0);
    const inbound = list.filter((row) => row.inn > 0);
    const outbound = list.filter((row) => row.out > 0);
    const gap = list.filter((row) => row.out > 0 && row.inn === 0);
    const postReplyCount = mine
      .filter((item) => item.type === 'post' && item.createdAt >= cutoff)
      .reduce((total, item) => total + (item.replies || 0), 0);
    return {
      people: list,
      summary: {
        inboundPeople: inbound.length,
        inboundComments: sum(inbound, 'inn'),
        outboundPeople: outbound.length,
        outboundComments: sum(outbound, 'out'),
        gapPeople: gap.length,
        gapComments: sum(gap, 'out'),
        mutualPeople: list.filter((row) => row.out > 0 && row.inn > 0).length,
        postReplyCount,
      },
    };
  }

  function extractTweetsAndReplies(rootObj, viewerId) {
    const items = [];
    const others = [];
    let nextCursor = null;
    if (!rootObj || typeof rootObj !== 'object') return { items, others, nextCursor };

    const seenIds = new Map();
    const seenOthers = new Map();
    const visitTweet = (rawNode, isPinned) => {
      const record = readTweetRecord(rawNode);
      if (!record || record.isRetweet) return;
      const mine = sameViewer(record.authorId, viewerId);
      if (!mine) {
        const prevOther = seenOthers.get(record.id);
        if (prevOther) {
          upgradeMetrics(prevOther, record);
          return;
        }
        seenOthers.set(record.id, record);
        others.push(record);
        return;
      }

      const prev = seenIds.get(record.id);
      if (prev) {
        upgradeMetrics(prev, record);
        return;
      }
      const item = {
        id: record.id,
        type: record.isReply ? 'reply' : 'post',
        createdAt: record.createdAt,
        views: record.views,
        likes: record.likes,
        retweets: record.retweets,
        replies: record.replies,
        bookmarks: record.bookmarks,
        text: record.text,
        replyTo: record.replyTo,
        replyToUserId: record.replyToUserId,
        replyToStatusId: record.replyToStatusId,
        pinned: Boolean(isPinned),
      };
      seenIds.set(record.id, item);
      items.push(item);
    };

    const queue = [{ node: rootObj, pinned: false }];
    let head = 0;
    while (head < queue.length) {
      const { node, pinned } = queue[head++];
      if (!node || typeof node !== 'object') continue;
      if (Array.isArray(node)) {
        for (let i = 0; i < node.length; i++) queue.push({ node: node[i], pinned });
        continue;
      }
      const nextPinned = pinned || node.type === 'TimelinePinEntry' || node.__typename === 'TimelinePinEntry';
      if (node.tweet_results && node.tweet_results.result) {
        visitTweet(node.tweet_results.result, nextPinned);
      }
      if (
        !nextCursor &&
        (node.cursorType === 'Bottom' || node.cursor_type === 'Bottom') &&
        typeof node.value === 'string' &&
        node.value
      ) {
        nextCursor = node.value;
      }
      const keys = Object.keys(node);
      for (let i = 0; i < keys.length; i++) {
        const val = node[keys[i]];
        if (val && typeof val === 'object') queue.push({ node: val, pinned: nextPinned });
      }
    }
    return { items, others, nextCursor };
  }

  class OrbitXNetworkEngine {
    constructor() {
      this.nativeFetch = window.fetch.bind(window);
      this.authToken = null;
      this.observedFollowingUrl = null;
      this.observedOps = new Map();
      this.observedFeatures = {};
      this.dynamicFeatures = { ...DEFAULT_GQL_FEATURES };
      this.viewerCache = { id: null, screen_name: null, followingCount: null };
      this.scrollBuckets = new Map();
      this.bucketExhausted = {};
      this.scriptBundleCache = new Map();
      this.timelineViews = new Map();
      this.interceptCounter = 0;
      this.cooldownUntil = 0;
      this.isScanning = false;
      this.abortRequested = false;

      this.installInterceptors();
      this.bindCommandChannel();
    }

    emit(evt, payload = {}) {
      window.postMessage({ channel: CHANNEL_EVT, evt, ...payload }, location.origin);
    }

    buildHeaders(extra = {}) {
      return {
        authorization: this.authToken || PUBLIC_WEB_BEARER,
        'x-csrf-token': readCookieValue('ct0'),
        'x-twitter-auth-type': 'OAuth2Session',
        'x-twitter-active-user': 'yes',
        'x-twitter-client-language': document.documentElement.lang || 'en',
        ...extra,
      };
    }

    recordCooldown(resetEpochSec) {
      const resetMs = Number(resetEpochSec) * 1000;
      const now = Date.now();
      this.cooldownUntil = resetMs > now ? Math.min(resetMs, now + 15 * 60e3) : now + 60e3;
    }

    async interruptibleWait(ms) {
      const deadline = Date.now() + ms;
      while (!this.abortRequested && Date.now() < deadline) {
        await waitMs(Math.min(100, deadline - Date.now()));
      }
    }

    captureAuthHeader(headers) {
      if (!headers) return;
      let token = '';
      if (headers instanceof Headers) {
        token = headers.get('authorization') || '';
      } else if (Array.isArray(headers)) {
        const hit = headers.find(([k]) => String(k).toLowerCase() === 'authorization');
        token = hit ? hit[1] : '';
      } else {
        for (const k of Object.keys(headers)) {
          if (k.toLowerCase() === 'authorization') {
            token = headers[k];
            break;
          }
        }
      }
      if (token && /^Bearer /i.test(token)) this.authToken = token;
    }

    harvestFeatures(url) {
      try {
        const parsed = new URL(url, location.origin);
        const opHit = parsed.pathname.match(RE_ANY_GQL);
        if (opHit) {
          const [, qid, opName] = opHit;
          this.observedOps.set(opName, url);
          try { localStorage.setItem(`orbitx_gql_${opName.toLowerCase()}`, qid); } catch {}
        }
        const raw = parsed.searchParams.get('features');
        if (raw) {
          const obj = JSON.parse(raw);
          if (obj && typeof obj === 'object') {
            Object.assign(this.observedFeatures, obj);
            Object.assign(this.dynamicFeatures, obj);
          }
        }
      } catch {
        // 忽略非法 URL
      }
    }

    mergeViewerMetadata(source) {
      if (!source || typeof source !== 'object') return;
      if (typeof source.screen_name === 'string' && source.screen_name) {
        this.viewerCache.screen_name = source.screen_name;
      }
      const id = source.id_str || source.rest_id || (source.id && /^\d+$/.test(String(source.id)) ? String(source.id) : null);
      if (id && !this.viewerCache.id) this.viewerCache.id = String(id);
      if (typeof source.friends_count === 'number') this.viewerCache.followingCount = source.friends_count;
    }

    ingestObservedResponse(url, payload) {
      if (!payload || typeof payload !== 'object') return;
      if (RE_FOLLOWING_OP.test(url)) {
        let ownerId = '';
        try {
          ownerId = JSON.parse(new URL(url, location.origin).searchParams.get('variables') || '{}').userId || '';
        } catch {}
        if (!ownerId) return;
        if (!this.scrollBuckets.has(ownerId)) this.scrollBuckets.set(ownerId, new Map());
        const { rawCount } = this.appendUsers(this.scrollBuckets.get(ownerId), ownerId, payload);
        this.bucketExhausted[ownerId] = rawCount === 0;
        this.interceptCounter++;
        return;
      }
      if (isPostFeedUrl(url)) {
        const changed = this.cacheTimelineViews(payload.data ?? payload);
        if (changed.length) this.emit('TIMELINE_VIEWS', { entries: changed });
      } else if (/\/account\/settings\.json(?:\?|$)/.test(url) && payload.screen_name) {
        this.viewerCache.screen_name = payload.screen_name;
      } else if (/\/account\/verify_credentials\.json(?:\?|$)/.test(url)) {
        this.mergeViewerMetadata(payload);
      } else if (/\/graphql\/[^/]+\/Viewer(?:\?|$)/.test(url)) {
        const mapped = mapGraphqlUser(payload.data?.viewer?.user_results?.result);
        if (mapped) {
          if (mapped.id) this.viewerCache.id = mapped.id;
          if (mapped.screen_name) this.viewerCache.screen_name = mapped.screen_name;
          if (mapped.followingCount != null) this.viewerCache.followingCount = mapped.followingCount;
        }
      }
    }

    cacheTimelineViews(root) {
      const changed = new Map();
      const pending = [root];
      for (let scanned = 0; pending.length && scanned < 60000; scanned++) {
        const node = pending.pop();
        if (!node || typeof node !== 'object') continue;
        const id = node.rest_id ?? node.legacy?.id_str ?? node.id_str ?? node.tweet?.rest_id;
        if (typeof id === 'string' && /^\d{1,25}$/.test(id)) {
          const views = readViewCount(node);
          if (views !== null && views > (this.timelineViews.get(id) ?? -1)) {
            this.timelineViews.delete(id);
            this.timelineViews.set(id, views);
            changed.set(id, views);
          }
        }
        for (const child of Object.values(node)) {
          if (child && typeof child === 'object') pending.push(child);
        }
      }
      while (this.timelineViews.size > TIMELINE_VIEW_CACHE_LIMIT) {
        this.timelineViews.delete(this.timelineViews.keys().next().value);
      }
      return [...changed];
    }

    installInterceptors() {
      const self = this;
      const origFetch = window.fetch;
      window.fetch = async function (input, init) {
        let url = '';
        try {
          url = typeof input === 'string' ? input : input?.url || String(input);
          self.captureAuthHeader(init?.headers);
          if (input instanceof Request) self.captureAuthHeader(input.headers);
          if (RE_ANY_GQL.test(url)) {
            self.harvestFeatures(url);
          }
        } catch {}

        const response = await origFetch.apply(this, arguments);
        try {
          if (RE_FOLLOWING_OP.test(url)) {
            self.observedFollowingUrl = url;
            if (response.status === 429) {
              self.recordCooldown(response.headers.get('x-rate-limit-reset'));
            } else {
              response.clone().json().then((d) => self.ingestObservedResponse(url, d)).catch(() => {});
            }
          } else if ((RE_ACCOUNT_API.test(url) || isPostFeedUrl(url)) && response.ok) {
            response.clone().json().then((d) => self.ingestObservedResponse(url, d)).catch(() => {});
          }
        } catch {}
        return response;
      };

      const xhrOpen = XMLHttpRequest.prototype.open;
      const xhrHeader = XMLHttpRequest.prototype.setRequestHeader;
      const xhrSend = XMLHttpRequest.prototype.send;

      XMLHttpRequest.prototype.open = function (_method, url) {
        this.__orbitxReqUrl = String(url);
        if (RE_ANY_GQL.test(this.__orbitxReqUrl)) self.harvestFeatures(this.__orbitxReqUrl);
        return xhrOpen.apply(this, arguments);
      };

      XMLHttpRequest.prototype.setRequestHeader = function (key, value) {
        if (String(key).toLowerCase() === 'authorization' && /^Bearer /i.test(value)) {
          self.authToken = value;
        }
        return xhrHeader.apply(this, arguments);
      };

      XMLHttpRequest.prototype.send = function (body) {
        const url = this.__orbitxReqUrl;
        if (url && (RE_FOLLOWING_OP.test(url) || RE_ACCOUNT_API.test(url) || isPostFeedUrl(url))) {
          if (RE_FOLLOWING_OP.test(url)) self.observedFollowingUrl = url;
          this.addEventListener('load', () => {
            try {
              if (this.status === 429 && RE_FOLLOWING_OP.test(url)) {
                self.recordCooldown(this.getResponseHeader('x-rate-limit-reset'));
                return;
              }
              if (this.status >= 200 && this.status < 300) {
                const parsed = this.responseType === 'json' ? this.response : JSON.parse(this.responseText);
                if (parsed) self.ingestObservedResponse(url, parsed);
              }
            } catch {}
          });
        }
        return xhrSend.apply(this, arguments);
      };
    }

    appendUsers(targetMap, ownerId, graphqlData) {
      const { rawUsers, nextCursor } = extractTimelinePayload(graphqlData);
      let addedCount = 0;
      for (const raw of rawUsers) {
        const user = mapGraphqlUser(raw);
        if (!user || user.id === ownerId) continue;
        const existing = targetMap.get(user.id);
        if (!existing) {
          addedCount++;
          user.followOrder = targetMap.size;
          targetMap.set(user.id, user);
        } else {
          targetMap.set(user.id, {
            ...existing,
            ...user,
            followOrder: existing.followOrder,
            followedBy: existing.followedBy || user.followedBy,
            blue: user.blue ?? existing.blue,
          });
        }
      }
      return { rawCount: rawUsers.length, addedCount, nextCursor };
    }

    listClientScripts() {
      const urls = new Set();
      for (const s of document.scripts) {
        if (s.src && /twimg\.com\/(?:x-web|responsive-web)|client-web/.test(s.src)) urls.add(s.src);
      }
      try {
        for (const entry of performance.getEntriesByType('resource')) {
          if (entry.name && /\.js(?:\?|$)/.test(entry.name) && /twimg\.com\/(?:x-web|responsive-web)|client-web/.test(entry.name)) {
            urls.add(entry.name);
          }
        }
      } catch {}
      return [...urls].sort((a, b) => (/main\.|api\.|bundle\.|entry-client/i.test(a) ? 0 : 1) - (/main\.|api\.|bundle\.|entry-client/i.test(b) ? 0 : 1));
    }

    async findQueryId(opName) {
      const patterns = [
        new RegExp(`["'\`]?queryId["'\`]?\\s*:\\s*["'\`]([^"'\`]+)["'\`]\\s*,\\s*["'\`]?operationName["'\`]?\\s*:\\s*["'\`]${opName}["'\`]`),
        new RegExp(`["'\`]?operationName["'\`]?\\s*:\\s*["'\`]${opName}["'\`]\\s*,\\s*["'\`]?queryId["'\`]?\\s*:\\s*["'\`]([^"'\`]+)["'\`]`),
        new RegExp(`params\\s*:\\s*\\{\\s*id\\s*:\\s*["'\`]([^"'\`]+)["'\`]\\s*,[^\\}]{0,80}name\\s*:\\s*["'\`]${opName}["'\`]`),
      ];
      const matchCode = (code) => {
        for (const re of patterns) {
          const hit = code.match(re);
          if (hit) return hit[1];
        }
        return null;
      };

      const scripts = this.listClientScripts();
      let cdnBase = '';
      const lazyCandidates = new Set();

      for (const src of scripts) {
        if (!cdnBase) {
          const baseMatch = src.match(/^(https:\/\/abs\.twimg\.com\/responsive-web\/[^/]+\/)/);
          if (baseMatch) cdnBase = baseMatch[1];
        }
        try {
          let code = this.scriptBundleCache.get(src);
          if (code === undefined) {
            const res = await this.nativeFetch(src);
            if (!res.ok) continue;
            code = await res.text();
            if (this.scriptBundleCache.size < 60) this.scriptBundleCache.set(src, code);
          }
          const hit = matchCode(code);
          if (hit) return hit;

          // 从 main/runtime 脚本中发现与 Profile / UserTweets 相关的懒加载静态 JS chunk
          if (/main\.|runtime\./i.test(src) && cdnBase) {
            const chunkRe = /"([^"]*(?:Profile|UserTweets|api|endpoints)[^"]*)"\s*:\s*"([a-f0-9]{6,12})"/gi;
            let cm;
            while ((cm = chunkRe.exec(code)) !== null) {
              lazyCandidates.add(`${cdnBase}${cm[1]}.${cm[2]}a.js`);
            }
          }
        } catch {}
      }

      // 拉取未加载的静态 CDN chunk 查找目标 operationName（不涉及 X API）
      for (const chunkUrl of lazyCandidates) {
        try {
          let code = this.scriptBundleCache.get(chunkUrl);
          if (code === undefined) {
            const res = await this.nativeFetch(chunkUrl);
            if (!res.ok) continue;
            code = await res.text();
            if (this.scriptBundleCache.size < 80) this.scriptBundleCache.set(chunkUrl, code);
          }
          const hit = matchCode(code);
          if (hit) return hit;
        } catch {}
      }
      return null;
    }

    async resolveQueryId(opName, forceRefresh = false, fallbackId = null) {
      const cacheKey = `orbitx_gql_${opName.toLowerCase()}`;
      if (!forceRefresh) {
        const obsUrl = this.observedOps.get(opName);
        if (obsUrl) {
          const hit = obsUrl.match(RE_ANY_GQL);
          if (hit) return hit[1];
        }
        if (opName === 'Following' && this.observedFollowingUrl) {
          const hit = this.observedFollowingUrl.match(RE_FOLLOWING_OP);
          if (hit) return hit[1];
        }
        try {
          const cached = localStorage.getItem(cacheKey);
          if (cached) return cached;
        } catch {}
      }
      const discovered = await this.findQueryId(opName);
      if (discovered) {
        try {
          localStorage.setItem(cacheKey, discovered);
        } catch {}
      }
      return discovered || fallbackId;
    }

    async resolveCurrentViewer() {
      try {
        const init = window.__INITIAL_STATE__;
        const uid = init?.session?.user_id || init?.session?.userId || parseViewerIdFromCookie();
        if (uid) this.viewerCache.id = String(uid);
        const userDict = init?.entities?.users?.entities;
        if (userDict && this.viewerCache.id && userDict[this.viewerCache.id]) {
          this.mergeViewerMetadata(userDict[this.viewerCache.id]);
        }
      } catch {}

      const cookieId = parseViewerIdFromCookie();
      if (cookieId && !this.viewerCache.id) this.viewerCache.id = cookieId;

      if (!this.viewerCache.screen_name && readCookieValue('ct0')) {
        try {
          const res = await this.nativeFetch(`${location.origin}/i/api/1.1/account/settings.json`, {
            credentials: 'include',
            headers: this.buildHeaders(),
          });
          if (res.ok) {
            const json = await res.json();
            if (json?.screen_name) this.viewerCache.screen_name = json.screen_name;
          }
        } catch {}
      }

      if ((!this.viewerCache.id || this.viewerCache.followingCount == null) && readCookieValue('ct0')) {
        try {
          const res = await this.nativeFetch(`${location.origin}/i/api/1.1/account/verify_credentials.json?skip_status=true`, {
            credentials: 'include',
            headers: this.buildHeaders(),
          });
          if (res.ok) this.mergeViewerMetadata(await res.json());
        } catch {}
      }

      if (this.viewerCache.id && !this.viewerCache.screen_name && readCookieValue('ct0')) {
        try {
          const qid = await this.resolveQueryId('UserByRestId', false, null);
          if (qid) {
            const qs = new URLSearchParams({
              variables: JSON.stringify({ userId: this.viewerCache.id }),
              features: JSON.stringify(this.dynamicFeatures),
            });
            const res = await this.nativeFetch(`${location.origin}/i/api/graphql/${qid}/UserByRestId?${qs}`, {
              credentials: 'include',
              headers: this.buildHeaders(),
            });
            if (res.ok) {
              const mapped = mapGraphqlUser((await res.json())?.data?.user?.result);
              if (mapped) {
                if (mapped.screen_name) this.viewerCache.screen_name = mapped.screen_name;
                if (mapped.followingCount != null) this.viewerCache.followingCount = mapped.followingCount;
              }
            }
          }
        } catch {}
      }

      return {
        ok: Boolean(this.viewerCache.id || this.viewerCache.screen_name),
        viewerId: this.viewerCache.id,
        screen_name: this.viewerCache.screen_name,
        followingCount: this.viewerCache.followingCount,
      };
    }

    async fetchViaGraphql(viewerId, collector, expectTotal) {
      let qid = await this.resolveQueryId('Following', false, 'ath0FIohYC_c3Hj3SsxoCg');
      let retriedQid = false;
      const features = { ...this.dynamicFeatures };
      if (this.observedFollowingUrl) {
        try {
          Object.assign(features, JSON.parse(new URL(this.observedFollowingUrl, location.origin).searchParams.get('features') || '{}'));
        } catch {}
      }

      let cursor = null;
      let errCount = 0;

      while (!this.abortRequested) {
        if (Date.now() < this.cooldownUntil) {
          const sec = Math.ceil((this.cooldownUntil - Date.now()) / 1000);
          this.emit('SCAN_PROGRESS', { count: collector.size, total: expectTotal, noteKey: 'progRateLimited', noteParams: { s: sec } });
          await this.interruptibleWait(2000);
          continue;
        }

        const variables = { userId: viewerId, count: 100, includePromotedContent: false };
        if (cursor) variables.cursor = cursor;
        const qs = new URLSearchParams({
          variables: JSON.stringify(variables),
          features: JSON.stringify(features),
        });
        const endpoint = `${location.origin}/i/api/graphql/${qid}/Following?${qs}`;

        const controller = new AbortController();
        const startedAt = Date.now();
        const watchdog = setInterval(() => {
          if (this.abortRequested || Date.now() - startedAt > 20000) controller.abort();
        }, 120);

        let response = null;
        try {
          response = await this.nativeFetch(endpoint, {
            credentials: 'include',
            headers: this.buildHeaders(),
            signal: controller.signal,
          });
        } catch {
          response = null;
        } finally {
          clearInterval(watchdog);
        }

        if (this.abortRequested) break;
        if (!response) {
          if (++errCount >= 3) return { ok: false, error: 'Network error' };
          await this.interruptibleWait(1500);
          continue;
        }
        if (response.status === 429) {
          this.recordCooldown(response.headers.get('x-rate-limit-reset'));
          continue;
        }

        let body = null;
        try {
          body = await response.json();
        } catch {}

        if (!response.ok || !body?.data) {
          const errMsg = body?.errors?.[0]?.message || '';
          const missingMatch = errMsg.match(/cannot be null:\s*(.+)$/);
          if (missingMatch && errCount < 5) {
            errCount++;
            for (const key of missingMatch[1].split(',').map((k) => k.trim()).filter(Boolean)) {
              features[key] = true;
              this.dynamicFeatures[key] = true;
            }
            continue;
          }
          if ((response.status === 400 || response.status === 404) && !retriedQid) {
            retriedQid = true;
            qid = await this.resolveQueryId('Following', true, qid);
            continue;
          }
          return { ok: false, error: `HTTP ${response.status}${errMsg ? ' ' + errMsg.slice(0, 80) : ''}` };
        }

        errCount = 0;
        const { rawCount, addedCount, nextCursor } = this.appendUsers(collector, viewerId, body);
        this.emit('SCAN_PROGRESS', { count: collector.size, total: expectTotal, noteKey: 'progFastScanning' });
        if (!rawCount || !nextCursor || nextCursor === cursor || !addedCount) {
          return { ok: true, completed: true };
        }
        cursor = nextCursor;
      }

      return { ok: true, completed: false };
    }

    async fetchViaPageScroll(viewerId, expectTotal) {
      if (!this.scrollBuckets.has(viewerId)) this.scrollBuckets.set(viewerId, new Map());
      const bucket = this.scrollBuckets.get(viewerId);
      this.bucketExhausted[viewerId] = false;

      let prevSize = -1;
      let stalledRounds = 0;

      while (!this.abortRequested) {
        if (Date.now() < this.cooldownUntil) {
          this.emit('SCAN_PROGRESS', { count: bucket.size, total: expectTotal, noteKey: 'progRateLimitedSoon' });
          await this.interruptibleWait(2000);
          stalledRounds = 0;
          continue;
        }
        if (stalledRounds > 0 && stalledRounds % 3 === 0) {
          window.scrollBy(0, -1200);
          await this.interruptibleWait(300);
        }
        const beforeSeq = this.interceptCounter;
        const scroller = document.scrollingElement || document.documentElement;
        window.scrollTo(0, scroller.scrollHeight);

        const waitDeadline = Date.now() + 2500;
        while (!this.abortRequested && this.interceptCounter === beforeSeq && Date.now() < waitDeadline) {
          await waitMs(100);
        }
        await this.interruptibleWait(200);

        const curSize = bucket.size;
        this.emit('SCAN_PROGRESS', { count: curSize, total: expectTotal, noteKey: 'progScrollScanning' });

        if (curSize !== prevSize) {
          prevSize = curSize;
          stalledRounds = 0;
        } else {
          stalledRounds++;
        }
        if ((this.bucketExhausted[viewerId] && stalledRounds >= 2) || stalledRounds >= 5) break;
      }
      return bucket;
    }

    async runScan({ viewerId, reqId, allowScroll, expectTotal }) {
      if (this.isScanning) {
        this.emit('SCAN_RESULT', { reqId, error: 'Scan already running' });
        return;
      }
      this.isScanning = true;
      this.abortRequested = false;

      const collected = new Map();
      let mode = 'fast';
      let fastErr = null;
      let endReached = false;

      const fastResult = await this.fetchViaGraphql(String(viewerId), collected, expectTotal);
      if (fastResult.ok) {
        endReached = fastResult.completed;
      } else {
        fastErr = fastResult.error;
        if (!allowScroll || this.abortRequested) {
          this.isScanning = false;
          this.emit('SCAN_RESULT', {
            reqId,
            needScroll: !this.abortRequested,
            fastErr,
            users: [...collected.values()],
            aborted: this.abortRequested,
          });
          return;
        }
        mode = 'scroll';
        this.emit('SCAN_PROGRESS', { count: collected.size, total: expectTotal, noteKey: 'progFallbackScroll' });
        const scrolled = await this.fetchViaPageScroll(String(viewerId), expectTotal);
        for (const [id, user] of scrolled) {
          const existing = collected.get(id);
          if (!existing) {
            collected.set(id, { ...user, followOrder: user.followOrder ?? collected.size });
          } else if (existing.blue == null && user.blue != null) {
            collected.set(id, { ...existing, name: user.name, screen_name: user.screen_name, avatar: user.avatar, blue: user.blue });
          }
        }
        endReached = Boolean(this.bucketExhausted[String(viewerId)]);
      }

      this.isScanning = false;
      this.emit('SCAN_RESULT', {
        reqId,
        users: [...collected.values()],
        mode,
        fastErr,
        endReached,
        aborted: this.abortRequested,
      });
    }

    async executeUnfollow(userId) {
      if (!readCookieValue('ct0')) return { ok: false, error: 'Missing ct0 token' };
      try {
        const res = await this.nativeFetch(`${location.origin}/i/api/1.1/friendships/destroy.json`, {
          method: 'POST',
          credentials: 'include',
          headers: this.buildHeaders({ 'content-type': 'application/x-www-form-urlencoded' }),
          body: new URLSearchParams({ user_id: String(userId) }).toString(),
        });
        let json = null;
        try {
          json = await res.json();
        } catch {}
        if (res.ok && json && (json.id_str === String(userId) || json.screen_name)) {
          return { ok: true };
        }
        return { ok: false, status: res.status, error: json?.errors?.[0]?.message || `HTTP ${res.status}` };
      } catch (err) {
        return { ok: false, error: String(err) };
      }
    }

    async fetchUserProfile(screenName) {
      try {
        const features = { ...this.dynamicFeatures };
        for (let attempt = 0; attempt < 3; attempt++) {
          const qid = await this.resolveQueryId('UserByScreenName', attempt > 0, null);
          if (!qid) return { ok: false, error: 'Profile endpoint unavailable' };
          const qs = new URLSearchParams({
            variables: JSON.stringify({ screen_name: screenName, withSafetyModeUserFields: true }),
            features: JSON.stringify(features),
          });
          const res = await this.nativeFetch(`${location.origin}/i/api/graphql/${qid}/UserByScreenName?${qs}`, {
            credentials: 'include',
            headers: this.buildHeaders(),
          });
          let json = null;
          try {
            json = await res.json();
          } catch {}
          if (!res.ok || !json?.data) {
            const msg = json?.errors?.[0]?.message || '';
            const missing = msg.match(/cannot be null:\s*(.+)$/);
            if (missing) {
              for (const k of missing[1].split(',').map((s) => s.trim()).filter(Boolean)) {
                features[k] = true;
                this.dynamicFeatures[k] = true;
              }
              continue;
            }
            if (res.status === 400 || res.status === 404) continue;
            return { ok: false, error: `HTTP ${res.status}` };
          }
          const mapped = mapGraphqlUser(json.data.user?.result);
          return mapped ? { ok: true, user: mapped } : { ok: false, error: 'Empty profile' };
        }
        return { ok: false, error: 'Profile endpoint unavailable' };
      } catch (err) {
        return { ok: false, error: String(err) };
      }
    }

    async fetchKnownFollowers(userId) {
      try {
        const qs = new URLSearchParams({
          include_ext_is_blue_verified: '1',
          skip_status: '1',
          cursor: '-1',
          user_id: String(userId),
          count: '3',
          with_total_count: 'true',
        });
        const res = await this.nativeFetch(`${location.origin}/i/api/1.1/friends/following/list.json?${qs}`, {
          credentials: 'include',
          headers: this.buildHeaders(),
        });
        if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
        const json = await res.json();
        return {
          ok: true,
          total: typeof json.total_count === 'number' ? json.total_count : (json.users || []).length,
          users: (json.users || []).slice(0, 3).map((u) => ({
            name: u.name,
            screen_name: u.screen_name,
            avatar: u.profile_image_url_https,
          })),
        };
      } catch (err) {
        return { ok: false, error: String(err) };
      }
    }

    async resolveProfileTimeline(opName) {
      const seen = this.observedOps.get(opName);
      if (seen) {
        const url = new URL(seen, location.origin);
        try {
          const variables = JSON.parse(url.searchParams.get('variables'));
          const features = JSON.parse(url.searchParams.get('features'));
          if (url.origin === location.origin && url.pathname.startsWith('/i/api/graphql/') && variables?.userId && features) {
            return { url, variables, features };
          }
        } catch {}
      }

      // Resolve the ID from the currently loaded client so old Relay IDs in
      // localStorage cannot determine which request format is sent.
      const qid = await this.findQueryId(opName);
      if (!qid) return null;
      const url = new URL(`/i/api/graphql/${qid}/${opName}`, location.origin);
      const variables = { count: 20, includePromotedContent: true, withVoice: true, ...PROFILE_TIMELINES[opName] };
      const features = Object.fromEntries(
        Object.entries(PROFILE_TIMELINE_FEATURES).map(([key, value]) => [
          key, typeof this.observedFeatures[key] === 'boolean' ? this.observedFeatures[key] : value,
        ])
      );
      url.searchParams.set('fieldToggles', JSON.stringify({ withPayments: false, withArticlePlainText: false }));
      return { url, variables, features };
    }

    async fetchProfileTimeline({ opName, uid, cutoff, maxPages, collected, others }) {
      const request = await this.resolveProfileTimeline(opName);
      if (!request) return { ok: false, error: 'Timeline query unavailable' };
      const { url, variables, features } = request;
      url.searchParams.set('features', JSON.stringify({ ...features, view_counts_everywhere_api_enabled: true }));
      delete variables.cursor;
      const seenCursors = new Set();
      let cursor = null;

      for (let page = 0; page < maxPages; page++) {
        url.searchParams.set('variables', JSON.stringify({
          ...variables,
          userId: uid,
          count: 20,
          ...(cursor ? { cursor } : {}),
        }));
        let response;
        try {
          response = await this.nativeFetch(url.href, { credentials: 'include', headers: this.buildHeaders() });
        } catch {
          return { ok: false, error: 'Network error' };
        }
        if (response.status === 429) {
          this.recordCooldown(response.headers.get('x-rate-limit-reset'));
          return { ok: false, rateLimited: true, error: 'HTTP 429 Rate limited' };
        }

        let body = null;
        try {
          body = await response.json();
        } catch {}

        const timeline = body?.data?.user?.result?.timeline?.timeline;
        if (!response.ok || !Array.isArray(timeline?.instructions)) {
          const info = readGraphqlError(body);
          const detail = info.variable ? `${info.message} (${info.variable})` : info.message;
          return { ok: false, error: `HTTP ${response.status} ${detail.slice(0, 120) || 'Timeline unavailable'}` };
        }

        const { items, others: pageOthers, nextCursor } = extractTweetsAndReplies(timeline.instructions, uid);
        for (const other of pageOthers) {
          const prev = others.get(other.id);
          if (prev) upgradeMetrics(prev, other);
          else others.set(other.id, other);
        }
        const metricIndex = indexTweetMetrics(timeline.instructions);
        let nonPinnedOlder = 0;
        let nonPinnedTotal = 0;
        let addedAny = false;

        for (const item of items) {
          if (!item.pinned) {
            nonPinnedTotal++;
            if (item.createdAt < cutoff) nonPinnedOlder++;
          }
          if (item.createdAt < cutoff) continue;
          const metrics = metricIndex.get(item.id);
          if (metrics) upgradeMetrics(item, metrics);
          const prev = collected.get(item.id);
          if (prev) upgradeMetrics(prev, item);
          else {
            collected.set(item.id, item);
            addedAny = true;
          }
        }

        this.emit('VIEWS_PROGRESS', { count: collected.size });

        if (!nextCursor || seenCursors.has(nextCursor)) break;
        if (nonPinnedTotal > 0 && nonPinnedOlder >= Math.min(2, nonPinnedTotal)) break;
        if (!addedAny && page >= 1 && nonPinnedOlder > 0) break;
        seenCursors.add(nextCursor);
        cursor = nextCursor;
      }
      return { ok: true };
    }

    async fetchRecentViews({ viewerId, screenName, sinceMs }) {
      if (Date.now() < this.cooldownUntil) return { ok: false, error: 'HTTP 429 Rate limited' };
      const uid = String(viewerId);
      const handle = screenName || this.viewerCache.screen_name || '';
      const cutoff = Number(sinceMs) || Date.now() - 24 * 3600 * 1000;
      const collected = new Map();
      const others = new Map();

      const rPosts = await this.fetchProfileTimeline({
        opName: 'UserOriginalsTimeline',
        uid,
        cutoff,
        maxPages: 20,
        collected,
        others,
      });
      const rReplies = rPosts.rateLimited ? null : await this.fetchProfileTimeline({
        opName: 'UserRepliesTimeline',
        uid,
        cutoff,
        maxPages: 100,
        collected,
        others,
      });

      if (!rPosts.ok && !rReplies?.ok && collected.size === 0) {
        return { ok: false, error: rReplies?.error || rPosts.error || 'Failed to load timeline' };
      }

      return {
        ok: true,
        rateLimited: Boolean(rPosts.rateLimited || rReplies?.rateLimited),
        warning: [!rPosts.ok ? `推文：${rPosts.error || ''}` : '', rReplies && !rReplies.ok ? `回复：${rReplies.error || ''}` : '']
          .filter(Boolean)
          .join('；'),
        fetchedAt: Date.now(),
        items: [...collected.values()].sort((a, b) => b.views - a.views || b.createdAt - a.createdAt),
        comments: buildCommentReport([...collected.values()], [...others.values()], uid, handle, cutoff),
      };
    }

    bindCommandChannel() {
      window.addEventListener('message', (event) => {
        if (event.source !== window || !event.data || event.data.channel !== CHANNEL_CMD) return;
        const { cmd, reqId, payload = {} } = event.data;
        if (cmd === 'RESOLVE_VIEWER') {
          this.resolveCurrentViewer().then((r) => this.emit('CMD_REPLY', { reqId, ...r }));
        } else if (cmd === 'START_SCAN') {
          this.runScan({ ...payload, reqId });
        } else if (cmd === 'STOP_SCAN') {
          this.abortRequested = true;
        } else if (cmd === 'UNFOLLOW') {
          this.executeUnfollow(payload.userId).then((r) => this.emit('CMD_REPLY', { reqId, ...r }));
        } else if (cmd === 'USER_PROFILE') {
          this.fetchUserProfile(payload.screenName).then((r) => this.emit('CMD_REPLY', { reqId, ...r }));
        } else if (cmd === 'KNOWN_FOLLOWERS') {
          this.fetchKnownFollowers(payload.userId).then((r) => this.emit('CMD_REPLY', { reqId, ...r }));
        } else if (cmd === 'FETCH_RECENT_VIEWS') {
          this.fetchRecentViews(payload).then((r) => this.emit('CMD_REPLY', { reqId, ...r }));
        } else if (cmd === 'GET_TIMELINE_VIEWS') {
          this.cacheTimelineViews(window.__INITIAL_STATE__?.entities?.tweets?.entities);
          this.emit('TIMELINE_VIEWS', { entries: [...this.timelineViews] });
        }
      });
    }
  }

  new OrbitXNetworkEngine();
})();
