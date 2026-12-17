/**
 * OrbitX AI Settings Page Controller
 * 在扩展自有页面（options.html）中合法执行 chrome.permissions.request 申请可选域名权限，
 * 管理 Google Gemini API 与 Antigravity CLI 本地热会话的完整配置与状态检测。
 */
(() => {
  const I18N = window.__orbitxI18n;
  const PROMPTS = window.__orbitxAiPrompts;
  const STORAGE_KEY_AI_CONFIG = 'orbitx_ai_config';

  const t = (k, p) => (I18N ? I18N.t(k, p) : k);
  const $ = (id) => document.getElementById(id);

  let config = PROMPTS.mergeAiConfig(null);
  let dynamicGoogleModels = [];
  let dynamicCliModels = [];

  function setStatus(text, type = 'ok') {
    const bar = $('statusBar');
    bar.textContent = text;
    bar.className = `status-bar show ${type}`;
  }

  function populateSelect(selectEl, items, selectedValue) {
    selectEl.replaceChildren();
    for (const item of items) {
      const opt = document.createElement('option');
      opt.value = item.id;
      opt.textContent = item.label;
      if (item.id === selectedValue) opt.selected = true;
      selectEl.append(opt);
    }
    if (selectedValue && !items.some((x) => x.id === selectedValue)) {
      const custom = document.createElement('option');
      custom.value = selectedValue;
      custom.textContent = selectedValue;
      custom.selected = true;
      selectEl.prepend(custom);
    }
  }

  function getGoogleModelOptions() {
    if (dynamicGoogleModels.length > 0) {
      return [...dynamicGoogleModels, { id: '__custom__', label: t('aiOptCustomModel') }];
    }
    return PROMPTS.GOOGLE_MODELS;
  }

  function getCliModelOptions() {
    if (dynamicCliModels.length > 0) {
      // 优先把 low 档模型排在前面，符合快速轻量的偏好
      const sorted = [...dynamicCliModels].sort((a, b) => {
        const score = (id) => (/low$/i.test(id) ? 0 : /medium$/i.test(id) ? 1 : 2);
        return score(a.id) - score(b.id);
      });
      return [...sorted, { id: '__custom__', label: t('aiOptCustomModel') }];
    }
    return PROMPTS.CLI_DEFAULT_MODELS;
  }

  function readFormToConfig() {
    return PROMPTS.mergeAiConfig({
      enabled: $('chkEnabled').checked,
      provider: $('btnProvCli').classList.contains('on') ? 'cli' : 'google',
      persona: $('btnPersonaJack').classList.contains('on') ? 'jack' : 'natural',
      customInstructions: $('txtCustomInstr').value,
      google: {
        apiKey: $('inpGoogleKey').value,
        baseUrl: $('inpGoogleBase').value,
        model: $('selGoogleModel').value,
        customModel: $('inpGoogleCustom').value,
        thinkingLevel: $('selGoogleThinking').value,
      },
      cli: {
        endpoint: $('inpCliEndpoint').value,
        token: $('inpCliToken').value,
        model: $('selCliModel').value,
        customModel: $('inpCliCustom').value,
        effort: $('selCliEffort').value,
        warmSession: $('chkWarmSession').checked,
      },
    });
  }

  function activeOriginPattern(cfg) {
    const raw = cfg.provider === 'cli' ? cfg.cli.endpoint : cfg.google.baseUrl;
    return PROMPTS.resolveOriginPattern(raw);
  }

  async function refreshPermissionPill(cfg) {
    const pill = $('permPill');
    const origin = activeOriginPattern(cfg);
    if (!origin) {
      pill.textContent = t('aiPermInvalidUrl');
      pill.className = 'pill err';
      return false;
    }
    if (!chrome.permissions?.contains) {
      pill.textContent = origin;
      pill.className = 'pill ok';
      return true;
    }
    try {
      const ok = await chrome.permissions.contains({ origins: [origin] });
      pill.textContent = ok ? t('aiPermGranted', { origin }) : t('aiPermNeeded', { origin });
      pill.className = `pill ${ok ? 'ok' : 'warn'}`;
      return ok;
    } catch {
      pill.textContent = origin;
      pill.className = 'pill';
      return true;
    }
  }

  // 必须在用户点击手势内调用 chrome.permissions.request
  async function requestActivePermission(cfg) {
    const origin = activeOriginPattern(cfg);
    if (!origin) {
      setStatus(t('aiPermInvalidUrl'), 'err');
      return false;
    }
    if (!chrome.permissions?.request) return true;
    try {
      const already = await chrome.permissions.contains({ origins: [origin] });
      if (already) return true;
      const granted = await chrome.permissions.request({ origins: [origin] });
      await refreshPermissionPill(cfg);
      if (!granted) {
        setStatus(t('aiPermDenied', { origin }), 'warn');
        return false;
      }
      return true;
    } catch (err) {
      setStatus(err?.message || String(err), 'err');
      return false;
    }
  }

  function applyProviderUi(provider) {
    const isCli = provider === 'cli';
    $('btnProvGoogle').classList.toggle('on', !isCli);
    $('btnProvCli').classList.toggle('on', isCli);
    $('secGoogle').hidden = isCli;
    $('secCli').hidden = !isCli;
    refreshPermissionPill(readFormToConfig());
  }

  function applyPersonaUi(persona) {
    const isJack = persona === 'jack';
    $('btnPersonaNatural').classList.toggle('on', !isJack);
    $('btnPersonaJack').classList.toggle('on', isJack);
  }

  function syncCustomModelVisibility() {
    $('wrapGoogleCustom').hidden = $('selGoogleModel').value !== '__custom__';
    $('wrapCliCustom').hidden = $('selCliModel').value !== '__custom__';
  }

  function renderCliSessionBadge(session) {
    const pill = $('cliStatePill');
    if (!session) {
      pill.textContent = t('aiCliStateOffline');
      pill.className = 'pill err';
      return;
    }
    const map = {
      ready: { cls: 'ok', text: t('aiCliStateReady', { model: session.model, effort: session.effort, turns: session.turns || 0 }) },
      warming: { cls: 'warn', text: t('aiCliStateWarming') },
      busy: { cls: 'warn', text: t('aiCliStateBusy') },
      stopped: { cls: '', text: t('aiCliStateStopped') },
    };
    const info = map[session.state] || map.stopped;
    pill.textContent = info.text;
    pill.className = `pill ${info.cls}`;
  }

  function applyI18nLabels() {
    document.title = `OrbitX · ${t('aiOptPageTitle')}`;
    $('pageTitle').textContent = `OrbitX · ${t('aiOptPageTitle')}`;
    $('pageSub').textContent = t('aiOptPageSub');
    $('lblEnable').textContent = t('aiOptEnable');
    $('descEnable').textContent = t('aiOptEnableDesc');
    $('lblProvider').textContent = t('aiOptProvider');
    $('lblProvGoogle').textContent = t('aiOptProvGoogle');
    $('descProvGoogle').textContent = t('aiOptProvGoogleDesc');
    $('lblProvCli').textContent = t('aiOptProvCli');
    $('descProvCli').textContent = t('aiOptProvCliDesc');
    $('lblGoogleSec').textContent = t('aiOptGoogleSec');
    $('lblApiKey').textContent = t('aiOptApiKey');
    $('hintApiKey').textContent = t('aiOptApiKeyHint');
    $('lblBaseUrl').textContent = t('aiOptBaseUrl');
    $('hintBaseUrl').textContent = t('aiOptBaseUrlHint');
    $('lblGoogleModel').textContent = t('aiOptGoogleModel');
    $('btnRefreshGoogleModels').textContent = t('aiOptRefreshGoogleModels');
    $('lblGoogleThinking').textContent = t('aiOptThinking');
    $('lblGoogleCustom').textContent = t('aiOptCustomModel');
    $('lblCliSec').textContent = t('aiOptCliSec');
    $('lblCliEndpoint').textContent = t('aiOptCliEndpoint');
    $('lblCliToken').textContent = t('aiOptCliToken');
    $('hintCliToken').textContent = t('aiOptCliTokenHint');
    $('lblCliModel').textContent = t('aiOptCliModel');
    $('btnRefreshModels').textContent = t('aiOptRefreshModels');
    $('lblCliEffort').textContent = t('aiOptEffort');
    $('lblCliCustom').textContent = t('aiOptCustomModel');
    $('lblWarmSession').textContent = t('aiOptWarmSession');
    $('descWarmSession').textContent = t('aiOptWarmSessionDesc');
    $('lblStartCmd').textContent = t('aiOptStartCmd');
    $('btnCopyCmd').textContent = t('aiOptCopy');
    $('btnCliCheck').textContent = t('aiOptCliCheck');
    $('btnCliWarmup').textContent = t('aiOptCliWarmup');
    $('btnCliReset').textContent = t('aiOptCliReset');
    $('lblPersonaSec').textContent = t('aiOptPersonaSec');
    $('lblPersonaNatural').textContent = t('aiOptPersonaNatural');
    $('descPersonaNatural').textContent = t('aiOptPersonaNaturalDesc');
    $('lblPersonaJack').textContent = t('aiOptPersonaJack');
    $('descPersonaJack').textContent = t('aiOptPersonaJackDesc');
    $('lblCustomInstr').textContent = t('aiOptCustomInstr');
    $('hintCustomInstr').textContent = t('aiOptCustomInstrHint');
    $('btnTest').textContent = t('aiOptTestBtn');
    $('btnSave').textContent = t('aiOptSaveBtn');
    $('btnToggleKey').textContent = $('inpGoogleKey').type === 'password' ? t('aiOptShowKey') : t('aiOptHideKey');
  }

  function hydrateForm(cfg) {
    $('chkEnabled').checked = cfg.enabled;
    $('inpGoogleKey').value = cfg.google.apiKey;
    $('inpGoogleBase').value = cfg.google.baseUrl;
    populateSelect($('selGoogleModel'), getGoogleModelOptions(), cfg.google.model);
    populateSelect($('selGoogleThinking'), PROMPTS.GOOGLE_THINKING_LEVELS, cfg.google.thinkingLevel);
    $('inpGoogleCustom').value = cfg.google.customModel;

    $('inpCliEndpoint').value = cfg.cli.endpoint;
    $('inpCliToken').value = cfg.cli.token;
    populateSelect($('selCliModel'), getCliModelOptions(), cfg.cli.model);
    populateSelect($('selCliEffort'), PROMPTS.CLI_EFFORT_LEVELS, cfg.cli.effort);
    $('inpCliCustom').value = cfg.cli.customModel;
    $('chkWarmSession').checked = cfg.cli.warmSession;

    $('txtCustomInstr').value = cfg.customInstructions;
    applyProviderUi(cfg.provider);
    applyPersonaUi(cfg.persona);
    syncCustomModelVisibility();
    refreshPermissionPill(cfg);
  }

  async function saveConfig({ silent = false } = {}) {
    const next = readFormToConfig();
    if (next.enabled) {
      const granted = await requestActivePermission(next);
      if (!granted) return false;
    }
    config = next;
    await chrome.storage.local.set({ [STORAGE_KEY_AI_CONFIG]: config });
    await refreshPermissionPill(config);
    if (!silent) setStatus(t('aiOptSaved'), 'ok');

    // 如果启用了 CLI 热会话模式，保存后顺手通知后台按新模型预热
    if (config.enabled && config.provider === 'cli' && config.cli.warmSession) {
      chrome.runtime
        .sendMessage({ cmd: 'AI_CLI_WARMUP', payload: { config, forceRestart: false } })
        .then((r) => {
          if (r?.ok && r.session) renderCliSessionBadge(r.session);
        })
        .catch(() => {});
    }
    return true;
  }

  async function checkCliHealth(cfg, showResult = true) {
    const granted = await requestActivePermission(cfg);
    if (!granted) return;
    const res = await chrome.runtime.sendMessage({ cmd: 'AI_CLI_STATUS', payload: { config: cfg } });
    if (res?.ok) {
      renderCliSessionBadge(res.session);
      if (showResult) setStatus(t('aiOptCliOnline'), 'ok');
    } else {
      renderCliSessionBadge(null);
      if (showResult) setStatus(res?.error || t('aiErrBridgeOffline'), 'err');
    }
  }

  function bindEvents() {
    $('btnProvGoogle').addEventListener('click', () => applyProviderUi('google'));
    $('btnProvCli').addEventListener('click', () => applyProviderUi('cli'));
    $('btnPersonaNatural').addEventListener('click', () => applyPersonaUi('natural'));
    $('btnPersonaJack').addEventListener('click', () => applyPersonaUi('jack'));
    $('selGoogleModel').addEventListener('change', syncCustomModelVisibility);
    $('selCliModel').addEventListener('change', syncCustomModelVisibility);
    $('inpGoogleBase').addEventListener('change', () => refreshPermissionPill(readFormToConfig()));
    $('inpCliEndpoint').addEventListener('change', () => refreshPermissionPill(readFormToConfig()));

    $('btnToggleKey').addEventListener('click', () => {
      const inp = $('inpGoogleKey');
      inp.type = inp.type === 'password' ? 'text' : 'password';
      $('btnToggleKey').textContent = inp.type === 'password' ? t('aiOptShowKey') : t('aiOptHideKey');
    });

    $('btnCopyCmd').addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText($('txtStartCmd').textContent);
        setStatus(t('aiOptCopied'), 'ok');
      } catch {
        setStatus($('txtStartCmd').textContent, 'ok');
      }
    });

    $('btnSave').addEventListener('click', () => saveConfig());

    $('btnTest').addEventListener('click', async () => {
      const cfg = readFormToConfig();
      const granted = await requestActivePermission(cfg);
      if (!granted) return;
      $('btnTest').disabled = true;
      setStatus(t('aiOptTesting'), 'warn');
      try {
        const res = await chrome.runtime.sendMessage({ cmd: 'AI_TEST_CONNECTION', payload: { config: cfg } });
        if (res?.ok) {
          if (res.provider === 'cli') {
            renderCliSessionBadge(res.session);
            setStatus(t('aiOptCliOnline'), 'ok');
          } else {
            const ms = res.elapsedMs ? `${(res.elapsedMs / 1000).toFixed(1)}s` : '';
            setStatus(t('aiOptTestOk', { model: res.model, info: ms }), 'ok');
          }
        } else {
          setStatus(res?.error || t('aiErrUnknown'), 'err');
        }
      } finally {
        $('btnTest').disabled = false;
      }
    });

    $('btnCliCheck').addEventListener('click', () => checkCliHealth(readFormToConfig(), true));

    $('btnRefreshGoogleModels').addEventListener('click', async () => {
      const cfg = readFormToConfig();
      if (!cfg.google.apiKey) {
        setStatus(t('aiErrNoKey'), 'err');
        return;
      }
      const granted = await requestActivePermission(cfg);
      if (!granted) return;
      $('btnRefreshGoogleModels').disabled = true;
      setStatus(t('aiOptLoadingGoogleModels'), 'warn');
      try {
        const res = await chrome.runtime.sendMessage({ cmd: 'AI_GOOGLE_MODELS', payload: { config: cfg } });
        if (res?.ok && Array.isArray(res.models) && res.models.length > 0) {
          dynamicGoogleModels = res.models;
          populateSelect($('selGoogleModel'), getGoogleModelOptions(), $('selGoogleModel').value);
          syncCustomModelVisibility();
          setStatus(t('aiOptGoogleModelsLoaded', { n: res.models.length }), 'ok');
        } else {
          setStatus(res?.error || t('aiErrUnknown'), 'err');
        }
      } finally {
        $('btnRefreshGoogleModels').disabled = false;
      }
    });

    $('btnRefreshModels').addEventListener('click', async () => {
      const cfg = readFormToConfig();
      const granted = await requestActivePermission(cfg);
      if (!granted) return;
      $('btnRefreshModels').disabled = true;
      setStatus(t('aiOptLoadingModels'), 'warn');
      try {
        const res = await chrome.runtime.sendMessage({ cmd: 'AI_CLI_MODELS', payload: { config: cfg, refresh: true } });
        if (res?.ok && Array.isArray(res.models) && res.models.length > 0) {
          dynamicCliModels = res.models;
          populateSelect($('selCliModel'), getCliModelOptions(), $('selCliModel').value);
          syncCustomModelVisibility();
          setStatus(t('aiOptModelsLoaded', { n: res.models.length }), 'ok');
        } else {
          setStatus(res?.error || t('aiErrBridgeOffline'), 'err');
        }
      } finally {
        $('btnRefreshModels').disabled = false;
      }
    });

    const runWarmup = async (forceRestart) => {
      const cfg = readFormToConfig();
      const granted = await requestActivePermission(cfg);
      if (!granted) return;
      setStatus(t('aiOptWarmingUp'), 'warn');
      const res = await chrome.runtime.sendMessage({ cmd: 'AI_CLI_WARMUP', payload: { config: cfg, forceRestart } });
      if (res?.ok) {
        renderCliSessionBadge(res.session);
        setStatus(t('aiOptWarmupReady'), 'ok');
      } else {
        renderCliSessionBadge(null);
        setStatus(res?.error || t('aiErrBridgeOffline'), 'err');
      }
    };
    $('btnCliWarmup').addEventListener('click', () => runWarmup(false));
    $('btnCliReset').addEventListener('click', () => runWarmup(true));
  }

  async function init() {
    const stored = await chrome.storage.local.get(['orbitx_lang', STORAGE_KEY_AI_CONFIG]);
    if (I18N) I18N.setLang(stored.orbitx_lang || 'auto');
    config = PROMPTS.mergeAiConfig(stored[STORAGE_KEY_AI_CONFIG]);
    applyI18nLabels();
    hydrateForm(config);
    bindEvents();

    // 若已选 CLI 且已授权本机地址，静默查一次桥接在线状态
    if (config.provider === 'cli') {
      const hasPerm = await refreshPermissionPill(config);
      if (hasPerm) {
        chrome.runtime
          .sendMessage({ cmd: 'AI_CLI_STATUS', payload: { config } })
          .then((r) => renderCliSessionBadge(r?.ok ? r.session : null))
          .catch(() => renderCliSessionBadge(null));
      }
    }
  }

  init();
})();
