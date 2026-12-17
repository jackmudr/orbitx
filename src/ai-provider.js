/**
 * OrbitX AI Provider Layer (Runs in Background Service Worker / Background Script)
 * 负责在扩展后台统一调用：
 * 1. Google Gemini API（支持官方地址与自定义中转 Base URL、模型与思考级别配置）
 * 2. 本地 Antigravity CLI Bridge（热会话常驻接稿 + 健康检查 + 动态拉取 agy models）
 * 所有外部请求前均严格核验 optional_host_permissions 授权状态。
 */
((globalScope) => {
  const PROMPTS = globalScope.__orbitxAiPrompts;
  const STORAGE_KEY_AI_CONFIG = 'orbitx_ai_config';
  const STORAGE_KEY_RECENT = 'orbitx_ai_recent_replies';

  async function loadAiConfig() {
    const res = await chrome.storage.local.get(STORAGE_KEY_AI_CONFIG);
    return PROMPTS.mergeAiConfig(res[STORAGE_KEY_AI_CONFIG]);
  }

  async function loadRecentReplies() {
    const res = await chrome.storage.local.get(STORAGE_KEY_RECENT);
    return Array.isArray(res[STORAGE_KEY_RECENT]) ? res[STORAGE_KEY_RECENT].slice(0, 8) : [];
  }

  async function pushRecentReply(text) {
    if (!text) return;
    const prev = await loadRecentReplies();
    const next = [text, ...prev.filter((item) => item !== text)].slice(0, 8);
    await chrome.storage.local.set({ [STORAGE_KEY_RECENT]: next });
  }

  async function ensureOriginPermission(rawUrl) {
    const originPattern = PROMPTS.resolveOriginPattern(rawUrl);
    if (!originPattern) {
      return { ok: false, code: 'INVALID_URL', error: `Invalid endpoint URL: ${rawUrl}` };
    }
    if (!chrome.permissions?.contains) return { ok: true, originPattern };
    try {
      const granted = await chrome.permissions.contains({ origins: [originPattern] });
      if (!granted) {
        return {
          ok: false,
          code: 'PERMISSION_REQUIRED',
          origin: originPattern,
          error: `Permission required for ${originPattern}`,
        };
      }
      return { ok: true, originPattern };
    } catch {
      return { ok: true, originPattern };
    }
  }

  function buildGoogleThinkingConfig(modelId, thinkingLevel) {
    const normalized = thinkingLevel === 'none' ? 'minimal' : thinkingLevel;
    const levelObj =
      PROMPTS.GOOGLE_THINKING_LEVELS.find((item) => item.id === normalized) ||
      PROMPTS.GOOGLE_THINKING_LEVELS[1];
    const lower = String(modelId || '').toLowerCase();
    // Gemini 4 与 Gemini 3 系列使用 thinkingLevel 枚举；Gemini 2.5 系列使用 thinkingBudget 数值
    if (/gemini-[34]/.test(lower)) {
      return { thinkingLevel: levelObj.level };
    }
    if (/gemini-2\.5/.test(lower)) {
      return { thinkingBudget: levelObj.budget };
    }
    return null;
  }

  function extractGeminiText(json) {
    const parts = json?.candidates?.[0]?.content?.parts;
    if (!Array.isArray(parts)) return '';
    // 过滤模型可能返回的 thought 片段，仅提取最终正文
    const visible = parts.filter((p) => !p.thought && typeof p.text === 'string').map((p) => p.text);
    if (visible.length > 0) return visible.join('\n').trim();
    return parts.filter((p) => typeof p.text === 'string').map((p) => p.text).join('\n').trim();
  }

  async function callGoogleGemini({ config, system, user, timeoutMs = 35000 }) {
    const apiKey = config.google.apiKey;
    if (!apiKey) {
      return { ok: false, code: 'MISSING_API_KEY', error: 'Google Gemini API Key is not configured' };
    }
    const baseUrl = config.google.baseUrl || PROMPTS.DEFAULT_AI_CONFIG.google.baseUrl;
    const perm = await ensureOriginPermission(baseUrl);
    if (!perm.ok) return perm;

    const model = PROMPTS.resolveActiveModel({ ...config, provider: 'google' });
    const endpoint = `${baseUrl}/v1beta/models/${encodeURIComponent(model)}:generateContent`;

    const doRequest = async (thinkingOverride = undefined) => {
      const generationConfig = {
        temperature: 0.85,
        // Thinking 模型思考 token 也会计入输出上限，预留 512 避免正文被截断
        maxOutputTokens: 512,
      };
      if (thinkingOverride !== null) {
        const tc = thinkingOverride !== undefined
          ? thinkingOverride
          : buildGoogleThinkingConfig(model, config.google.thinkingLevel);
        if (tc) generationConfig.thinkingConfig = tc;
      }

      const payload = {
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts: [{ text: user }] }],
        generationConfig,
      };

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-goog-api-key': apiKey,
          },
          body: JSON.stringify(payload),
          signal: controller.signal,
        });
        let json = null;
        try {
          json = await res.json();
        } catch {}
        return { res, json };
      } finally {
        clearTimeout(timer);
      }
    };

    const startedAt = Date.now();
    try {
      let { res, json } = await doRequest();
      // 部分模型（如 gemini-4-hydrogen / gemini-3.8-flash）不支持 MINIMAL 或 XHIGH 时，优先降级到 LOW 保持高速
      if (!res.ok && res.status === 400 && /thinking|budget|level/i.test(json?.error?.message || '')) {
        const errMsg = json?.error?.message || '';
        const canFallbackLow = /MINIMAL|XHIGH/i.test(errMsg) && /gemini-[34]/i.test(model);
        ({ res, json } = await doRequest(canFallbackLow ? { thinkingLevel: 'LOW' } : null));
        if (!res.ok && res.status === 400 && canFallbackLow && /thinking|budget|level/i.test(json?.error?.message || '')) {
          ({ res, json } = await doRequest(null));
        }
      }
      if (!res.ok) {
        const msg = json?.error?.message || `HTTP ${res.status}`;
        return { ok: false, code: res.status === 429 ? 'QUOTA_EXCEEDED' : res.status === 503 ? 'OVERLOADED' : 'API_ERROR', error: msg };
      }
      const rawText = extractGeminiText(json);
      const text = PROMPTS.cleanGeneratedReply(rawText);
      if (!text) {
        const blockReason = json?.candidates?.[0]?.finishReason || json?.promptFeedback?.blockReason || 'Empty response';
        return { ok: false, code: 'EMPTY_RESPONSE', error: `Model returned no text (${blockReason})` };
      }
      return {
        ok: true,
        text,
        provider: 'google',
        model,
        thinkingLevel: config.google.thinkingLevel,
        elapsedMs: Date.now() - startedAt,
      };
    } catch (err) {
      const msg = err?.name === 'AbortError' ? 'Request timed out' : err?.message || String(err);
      return { ok: false, code: 'NETWORK_ERROR', error: msg };
    }
  }

  async function callCliBridge({ config, pathName, method = 'GET', body = null, timeoutMs = 45000 }) {
    const endpoint = config.cli.endpoint || PROMPTS.DEFAULT_AI_CONFIG.cli.endpoint;
    const perm = await ensureOriginPermission(endpoint);
    if (!perm.ok) return perm;

    const url = `${endpoint}${pathName}`;
    const headers = {};
    if (config.cli.token) headers['x-orbitx-token'] = config.cli.token;
    if (body !== null) headers['content-type'] = 'application/json';

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        method,
        headers,
        body: body !== null ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });
      let json = null;
      try {
        json = await res.json();
      } catch {}
      if (!res.ok || !json?.ok) {
        const code = res.status === 401 ? 'INVALID_TOKEN' : 'CLI_ERROR';
        return { ok: false, code, error: json?.error || `HTTP ${res.status}` };
      }
      return json;
    } catch (err) {
      const isTimeout = err?.name === 'AbortError';
      return {
        ok: false,
        code: isTimeout ? 'TIMEOUT' : 'BRIDGE_OFFLINE',
        error: isTimeout ? 'CLI bridge timed out' : `Cannot connect to local CLI bridge (${endpoint})`,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  async function generateReply({ context, styleId = 'auto', customHint = '', avoidReply = '', overrideConfig = null }) {
    const config = overrideConfig ? PROMPTS.mergeAiConfig(overrideConfig) : await loadAiConfig();
    const recentReplies = await loadRecentReplies();
    const { system, user, combined } = PROMPTS.buildCombinedPrompt(context, config, {
      styleId,
      customHint,
      recentReplies,
      avoidReply,
    });

    if (config.provider === 'cli') {
      const model = PROMPTS.resolveActiveModel(config);
      const result = await callCliBridge({
        config,
        pathName: '/generate',
        method: 'POST',
        body: {
          prompt: combined,
          model,
          effort: config.cli.effort,
          warmSession: config.cli.warmSession,
          timeoutMs: 45000,
        },
        timeoutMs: 50000,
      });
      if (!result.ok) return result;
      const text = PROMPTS.cleanGeneratedReply(result.text);
      if (!text) return { ok: false, code: 'EMPTY_RESPONSE', error: 'CLI returned empty text' };
      await pushRecentReply(text);
      return {
        ok: true,
        text,
        provider: 'cli',
        model: result.model || model,
        effort: result.effort || config.cli.effort,
        warm: Boolean(result.warm),
        turns: result.turns || 1,
        elapsedMs: result.elapsedMs || 0,
      };
    }

    const result = await callGoogleGemini({ config, system, user });
    if (result.ok) await pushRecentReply(result.text);
    return result;
  }

  async function testConnection(overrideConfig = null) {
    const config = overrideConfig ? PROMPTS.mergeAiConfig(overrideConfig) : await loadAiConfig();
    if (config.provider === 'cli') {
      const health = await callCliBridge({ config, pathName: '/health', method: 'GET', timeoutMs: 8000 });
      if (!health.ok) return health;
      return {
        ok: true,
        provider: 'cli',
        session: health.session,
      };
    }
    return callGoogleGemini({
      config,
      system: 'Reply with OK only.',
      user: 'Ping',
      timeoutMs: 30000,
    });
  }

  async function googleModels(overrideConfig = null) {
    const config = overrideConfig ? PROMPTS.mergeAiConfig(overrideConfig) : await loadAiConfig();
    const apiKey = config.google.apiKey;
    if (!apiKey) {
      return { ok: false, code: 'MISSING_API_KEY', error: 'Google Gemini API Key is not configured' };
    }
    const baseUrl = config.google.baseUrl || PROMPTS.DEFAULT_AI_CONFIG.google.baseUrl;
    const perm = await ensureOriginPermission(baseUrl);
    if (!perm.ok) return perm;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const res = await fetch(`${baseUrl}/v1beta/models?pageSize=200`, {
        method: 'GET',
        headers: { 'x-goog-api-key': apiKey },
        signal: controller.signal,
      });
      let json = null;
      try {
        json = await res.json();
      } catch {}
      if (!res.ok) {
        return { ok: false, code: 'API_ERROR', error: json?.error?.message || `HTTP ${res.status}` };
      }
      const rawList = Array.isArray(json?.models) ? json.models : Array.isArray(json?.data) ? json.data : [];
      const seen = new Set();
      const models = [];
      for (const item of rawList) {
        const rawId = String(item?.name || item?.id || '').replace(/^models\//i, '').trim();
        if (!rawId || seen.has(rawId)) continue;
        // 仅保留支持文本回复生成的 Gemini 模型，过滤嵌入/生图/视频/实时语音等非文本模型
        const methods = Array.isArray(item?.supportedGenerationMethods) ? item.supportedGenerationMethods : null;
        if (methods && !methods.includes('generateContent')) continue;
        if (/(embedding|imagen|veo|aqa|tts|audio|live|robotics|computer-use|image|transcribe|nano-banana|customtools)/i.test(rawId)) continue;
        if (!/gemini/i.test(rawId)) continue;
        seen.add(rawId);
        const display = String(item?.displayName || '').trim();
        models.push({
          id: rawId,
          label: display && display.toLowerCase() !== rawId.toLowerCase() ? `${display} (${rawId})` : rawId,
        });
      }
      // 按代际降序与轻量高速优先排序：Gemini 4（hydrogen > neon > carbon）→ Gemini 3.x → 2.5 → 其余
      const rank = (id) => {
        const s = id.toLowerCase();
        if (s.startsWith('gemini-4')) {
          if (s.includes('hydrogen')) return 0;
          if (s.includes('neon')) return 1;
          if (s.includes('carbon')) return 2;
          return 3;
        }
        if (s.startsWith('gemini-3')) return s.includes('lite') ? 10 : s.includes('flash') ? 11 : 12;
        if (s.startsWith('gemini-2.5')) return s.includes('lite') ? 20 : s.includes('flash') ? 21 : 22;
        return 30;
      };
      models.sort((a, b) => rank(a.id) - rank(b.id) || b.id.localeCompare(a.id));
      return { ok: true, models };
    } catch (err) {
      const msg = err?.name === 'AbortError' ? 'Request timed out' : err?.message || String(err);
      return { ok: false, code: 'NETWORK_ERROR', error: msg };
    } finally {
      clearTimeout(timer);
    }
  }

  async function cliStatus(overrideConfig = null) {
    const config = overrideConfig ? PROMPTS.mergeAiConfig(overrideConfig) : await loadAiConfig();
    return callCliBridge({ config, pathName: '/health', method: 'GET', timeoutMs: 6000 });
  }

  async function cliModels(overrideConfig = null, refresh = false) {
    const config = overrideConfig ? PROMPTS.mergeAiConfig(overrideConfig) : await loadAiConfig();
    return callCliBridge({
      config,
      pathName: `/models${refresh ? '?refresh=1' : ''}`,
      method: 'GET',
      timeoutMs: 18000,
    });
  }

  async function cliWarmup(overrideConfig = null, forceRestart = false) {
    const config = overrideConfig ? PROMPTS.mergeAiConfig(overrideConfig) : await loadAiConfig();
    const model = PROMPTS.resolveActiveModel({ ...config, provider: 'cli' });
    return callCliBridge({
      config,
      pathName: forceRestart ? '/session/reset' : '/warmup',
      method: 'POST',
      body: { model, effort: config.cli.effort, forceRestart },
      timeoutMs: 30000,
    });
  }

  globalScope.__orbitxAiProvider = {
    STORAGE_KEY_AI_CONFIG,
    loadAiConfig,
    generateReply,
    testConnection,
    googleModels,
    cliStatus,
    cliModels,
    cliWarmup,
    buildGoogleThinkingConfig,
    extractGeminiText,
  };
})(typeof self !== 'undefined' ? self : window);
