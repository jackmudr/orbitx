(() => {
  if (window.top !== window) return;

  const POST = 'article[data-testid="tweet"]';
  const BADGE = '[data-orbitx-timeline-views]';
  const STATUS = /^\/(?:i\/web|[a-z0-9_]+)\/status\/(\d+)(?:\/|$)/i;
  const LIKE = '[data-testid="like"],[data-testid="unlike"]';
  const ACTION = '[data-testid="reply"],[data-testid="retweet"],[data-testid="bookmark"],[data-testid="removeBookmark"]';
  const metrics = new Map();
  const i18n = window.__orbitxI18n;
  let enabled = false;
  let frame = 0;

  function belongsToPost(node, post) {
    return node.closest('article') === post && !node.closest('[data-testid="quoteTweet"]');
  }

  function postId(post) {
    for (const time of post.querySelectorAll('a[href*="/status/"] time')) {
      if (!belongsToPost(time, post)) continue;
      const link = time.closest('a');
      const id = link.origin === location.origin && link.pathname.match(STATUS)?.[1];
      if (id) return id;
    }
    return null;
  }

  function likeAnchor(post) {
    const like = [...post.querySelectorAll(LIKE)].find((item) => belongsToPost(item, post));
    const group = like?.closest('[role="group"]');
    if (!group || !belongsToPost(group, post) || !group.querySelector(ACTION)) return null;
    let anchor = like;
    while (anchor.parentElement !== group) anchor = anchor.parentElement;
    return anchor;
  }

  function hasNativeViews(group, id) {
    for (const control of group.querySelectorAll('a[href*="/analytics"], [data-testid="analytics"], [data-testid="viewCount"]')) {
      if (control.matches('a') && control.pathname.match(STATUS)?.[1] !== id) continue;
      if (!/\d/.test(control.textContent) && !/^\s*\d/.test(control.getAttribute('aria-label') || '')) continue;
      if (control.closest('[hidden], [aria-hidden="true"]') || getComputedStyle(control).visibility === 'hidden') continue;
      let node = control;
      while (node !== group && getComputedStyle(node).display !== 'none') node = node.parentElement;
      if (node === group) return true;
    }
    return false;
  }

  function createBadge() {
    const badge = document.createElement('span');
    badge.setAttribute('data-orbitx-timeline-views', '');
    badge.setAttribute('role', 'img');
    const ns = 'http://www.w3.org/2000/svg';
    const icon = document.createElementNS(ns, 'svg');
    icon.setAttribute('viewBox', '0 0 24 24');
    icon.setAttribute('aria-hidden', 'true');
    const bars = document.createElementNS(ns, 'path');
    bars.setAttribute('d', 'M5 19v-5m5 5V9m5 10V5m5 14v-8');
    icon.append(bars);
    badge.append(icon, document.createTextNode(''));
    return badge;
  }

  function render() {
    frame = 0;
    const openPost = location.pathname.match(STATUS)?.[1];
    const locale = i18n?.getLang().replace('_', '-');
    for (const post of document.querySelectorAll(POST)) {
      if (post.parentElement?.closest('article')) continue;
      const existing = [...post.querySelectorAll(BADGE)].filter((badge) => badge.closest('article') === post);
      const id = postId(post);
      const count = metrics.get(id);
      const anchor = count != null && id !== openPost ? likeAnchor(post) : null;
      if (!anchor || hasNativeViews(anchor.parentElement, id)) {
        existing.forEach((badge) => badge.remove());
        continue;
      }
      const badge = existing.shift() || createBadge();
      existing.forEach((old) => old.remove());
      const label = i18n
        ? i18n.t('timelineViewsCount', { n: count.toLocaleString(locale) })
        : `${count} views`;
      const text = i18n ? i18n.fmtNum(count) : String(count);
      if (badge.title !== label) {
        badge.title = label;
        badge.setAttribute('aria-label', label);
      }
      if (badge.lastChild.data !== text) badge.lastChild.data = text;
      // Insert only the OrbitX badge, without moving any other controls.
      if (anchor.nextElementSibling !== badge) anchor.after(badge);
    }
  }

  function scheduleRender() {
    if (enabled && !frame) frame = requestAnimationFrame(render);
  }

  const observer = new MutationObserver((records) => {
    if (records.some(({ target, addedNodes }) => {
      const element = target.nodeType === Node.ELEMENT_NODE ? target : target.parentElement;
      return (element?.closest(POST) && !element.closest(BADGE)) ||
        [...addedNodes].some((node) => node.matches?.(POST) || node.querySelector?.(POST));
    })) scheduleRender();
  });

  function setEnabled(next) {
    if (enabled === next) return;
    enabled = next;
    if (enabled) {
      observer.observe(document.body, {
        childList: true, characterData: true, subtree: true,
        attributes: true, attributeFilter: ['href', 'data-testid', 'hidden', 'aria-hidden', 'aria-label'],
      });
      window.postMessage({ channel: 'ORBITX_CMD', cmd: 'GET_TIMELINE_VIEWS' }, location.origin);
      scheduleRender();
    } else {
      observer.disconnect();
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      metrics.clear();
      document.querySelectorAll(BADGE).forEach((badge) => badge.remove());
    }
  }

  window.addEventListener('message', (event) => {
    const msg = event.data;
    if (!enabled || event.source !== window || event.origin !== location.origin ||
        msg?.channel !== 'ORBITX_EVT' || msg.evt !== 'TIMELINE_VIEWS' || !Array.isArray(msg.entries)) return;
    let changed = false;
    for (const entry of msg.entries) {
      if (!Array.isArray(entry)) continue;
      const [id, count] = entry;
      if (typeof id !== 'string' || !/^\d{1,25}$/.test(id) || !Number.isSafeInteger(count) || count < 0) continue;
      if (count <= (metrics.get(id) ?? -1)) continue;
      metrics.delete(id);
      metrics.set(id, count);
      changed = true;
    }
    while (metrics.size > 3000) metrics.delete(metrics.keys().next().value);
    if (changed) scheduleRender();
  });
  window.addEventListener('popstate', scheduleRender);
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes.orbitx_enabled) setEnabled(changes.orbitx_enabled.newValue !== false);
    if (changes.orbitx_lang) scheduleRender();
  });
  chrome.storage.local.get('orbitx_enabled').then(({ orbitx_enabled }) => setEnabled(orbitx_enabled !== false));
})();
