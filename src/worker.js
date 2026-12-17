/**
 * OrbitX Service Worker (MV3)
 * 负责工具栏开关状态、多语言徽标同步、后台兜底取关标签页调度，以及 AI 回复双引擎推理调度。
 */

if (typeof importScripts === 'function') {
  importScripts('ai-prompts.js', 'ai-provider.js');
}

const TOOLBAR_COPY = {
  zh_CN: { badge: '开', active: 'OrbitX：已开启（点击隐藏）', inactive: 'OrbitX：已关闭（点击开启）' },
  zh_TW: { badge: '開', active: 'OrbitX：已開啟（點擊隱藏）', inactive: 'OrbitX：已關閉（點擊開啟）' },
  en: { badge: 'ON', active: 'OrbitX: Active (Click to hide)', inactive: 'OrbitX: Off (Click to enable)' },
  ja: { badge: 'ON', active: 'OrbitX：オン（クリックで非表示）', inactive: 'OrbitX：オフ（クリックで有効化）' },
  ko: { badge: 'ON', active: 'OrbitX: 켜짐 (클릭하여 숨기기)', inactive: 'OrbitX: 꺼짐 (클릭하여 켜기)' },
  es: { badge: 'ON', active: 'OrbitX: Activo (Clic para ocultar)', inactive: 'OrbitX: Inactivo (Clic para activar)' },
  fr: { badge: 'ON', active: 'OrbitX : Actif (Cliquer pour masquer)', inactive: 'OrbitX : Inactif (Cliquer pour activer)' },
};

const STORAGE_KEYS = {
  ENABLED: 'orbitx_enabled',
  LANG: 'orbitx_lang',
  TAB_TASK_PREFIX: 'orbitx_task_unfollow_',
};

class ToolbarController {
  static resolveLanguage(pref) {
    if (pref && pref !== 'auto' && TOOLBAR_COPY[pref]) return pref;
    const raw = (chrome.i18n?.getUILanguage?.() || 'en').toLowerCase().replace(/_/g, '-');
    if (raw.startsWith('zh')) {
      return /(tw|hk|mo|hant)/.test(raw) ? 'zh_TW' : 'zh_CN';
    }
    for (const code of ['ja', 'ko', 'es', 'fr']) {
      if (raw.startsWith(code)) return code;
    }
    return 'en';
  }

  static async syncBadge() {
    const data = await chrome.storage.local.get([STORAGE_KEYS.ENABLED, STORAGE_KEYS.LANG]);
    const isEnabled = data[STORAGE_KEYS.ENABLED] === undefined ? true : Boolean(data[STORAGE_KEYS.ENABLED]);
    if (data[STORAGE_KEYS.ENABLED] === undefined) {
      await chrome.storage.local.set({ [STORAGE_KEYS.ENABLED]: true });
    }
    const lang = this.resolveLanguage(data[STORAGE_KEYS.LANG]);
    const copy = TOOLBAR_COPY[lang] || TOOLBAR_COPY.en;
    try {
      await chrome.action.setBadgeBackgroundColor({ color: '#4f46e5' });
      await chrome.action.setBadgeText({ text: isEnabled ? copy.badge : '' });
      await chrome.action.setTitle({ title: isEnabled ? copy.active : copy.inactive });
    } catch {
      // 兼容部分移动端浏览器（如 Firefox Android）不支持徽标接口的情况
    }
  }

  static async toggleFromClick(tab) {
    const data = await chrome.storage.local.get(STORAGE_KEYS.ENABLED);
    const current = data[STORAGE_KEYS.ENABLED] === undefined ? true : Boolean(data[STORAGE_KEYS.ENABLED]);
    const next = !current;
    await chrome.storage.local.set({ [STORAGE_KEYS.ENABLED]: next });
    await this.syncBadge();
    if (next && !/^https:\/\/(x|twitter)\.com\//i.test(tab?.url || '')) {
      await chrome.tabs.create({ url: 'https://x.com/home' });
    }
  }
}

class TabUnfollowTask {
  static async run({ userId, handle, origin }) {
    const storageKey = `${STORAGE_KEYS.TAB_TASK_PREFIX}${userId}`;
    await chrome.storage.local.remove(storageKey);

    const host = origin || 'https://x.com';
    const targetUrl = `${host}/${encodeURIComponent(handle)}?orbitx_action=unfollow&uid=${encodeURIComponent(userId)}`;
    const bgTab = await chrome.tabs.create({ url: targetUrl, active: false });

    const outcome = await new Promise((resolve) => {
      let settled = false;
      const finish = (payload) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeoutId);
        chrome.storage.onChanged.removeListener(handleStorageUpdate);
        resolve(payload);
      };
      const handleStorageUpdate = (changes, area) => {
        if (area === 'local' && changes[storageKey]?.newValue) {
          finish(changes[storageKey].newValue);
        }
      };
      const timeoutId = setTimeout(() => finish({ ok: false, error: 'Timeout' }), 30000);
      chrome.storage.onChanged.addListener(handleStorageUpdate);
    });

    try {
      await chrome.tabs.remove(bgTab.id);
    } catch {
      // 标签页可能已被手动关闭
    }
    await chrome.storage.local.remove(storageKey);
    return outcome;
  }
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || typeof message !== 'object') return;
  if (message.cmd === 'TAB_UNFOLLOW') {
    TabUnfollowTask.run(message.payload || {}).then(sendResponse);
    return true;
  }
  if (message.cmd === 'SYNC_BADGE') {
    ToolbarController.syncBadge().then(() => sendResponse({ ok: true }));
    return true;
  }
  if (message.cmd === 'OPEN_AI_OPTIONS') {
    if (chrome.runtime.openOptionsPage) {
      chrome.runtime.openOptionsPage(() => sendResponse({ ok: true }));
    } else {
      chrome.tabs.create({ url: chrome.runtime.getURL('src/options.html') }).then(() => sendResponse({ ok: true }));
    }
    return true;
  }

  const ai = self.__orbitxAiProvider;
  if (!ai) return;

  if (message.cmd === 'AI_GENERATE_REPLY') {
    ai.generateReply(message.payload || {}).then(sendResponse);
    return true;
  }
  if (message.cmd === 'AI_TEST_CONNECTION') {
    ai.testConnection(message.payload?.config || null).then(sendResponse);
    return true;
  }
  if (message.cmd === 'AI_GOOGLE_MODELS') {
    ai.googleModels(message.payload?.config || null).then(sendResponse);
    return true;
  }
  if (message.cmd === 'AI_CLI_STATUS') {
    ai.cliStatus(message.payload?.config || null).then(sendResponse);
    return true;
  }
  if (message.cmd === 'AI_CLI_MODELS') {
    ai.cliModels(message.payload?.config || null, Boolean(message.payload?.refresh)).then(sendResponse);
    return true;
  }
  if (message.cmd === 'AI_CLI_WARMUP') {
    ai.cliWarmup(message.payload?.config || null, Boolean(message.payload?.forceRestart)).then(sendResponse);
    return true;
  }
});

chrome.action.onClicked.addListener((tab) => ToolbarController.toggleFromClick(tab));
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes[STORAGE_KEYS.LANG]) {
    ToolbarController.syncBadge();
  }
});
chrome.runtime.onInstalled.addListener(() => ToolbarController.syncBadge());
chrome.runtime.onStartup.addListener(() => ToolbarController.syncBadge());
