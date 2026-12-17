/**
 * OrbitX AI Reply Prompts, Models & Output Sanitizer
 * 统一管理：
 * - Google Gemini API 与 Antigravity CLI 的预设模型（优先 low / 轻量高速）及思考级别
 * - Jack 回复风格规范与通用自然风 Prompt 构建
 * - 回复结果清洗与近期防重复辅助
 * 同时兼容浏览器（window）与 Service Worker（self）环境。
 */
((globalScope) => {
  const GOOGLE_MODELS = Object.freeze([
    { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite (Fastest · Free Tier OK)' },
    { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen (Gemini 4 · Fast)' },
    { id: 'gemini-4-neon', label: 'Gemini 4 Neon (Gemini 4 · Frontier)' },
    { id: 'gemini-4-carbon', label: 'Gemini 4 Carbon (Gemini 4 · Flagship)' },
    { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash (Balanced)' },
    { id: 'gemini-3.5-flash', label: 'Gemini 3.5 Flash' },
    { id: 'gemini-3.1-flash-lite', label: 'Gemini 3.1 Flash-Lite (Free Tier OK)' },
    { id: 'gemini-flash-lite-latest', label: 'Gemini Flash-Lite Latest' },
    { id: 'gemini-3.1-pro-preview', label: 'Gemini 3.1 Pro Preview' },
    { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash (Legacy)' },
    { id: '__custom__', label: 'Custom Model ID...' },
  ]);

  const GOOGLE_THINKING_LEVELS = Object.freeze([
    { id: 'minimal', label: 'Minimal (Fastest)', budget: 0, level: 'MINIMAL' },
    { id: 'low', label: 'Low (Recommended)', budget: 256, level: 'LOW' },
    { id: 'medium', label: 'Medium', budget: 1024, level: 'MEDIUM' },
    { id: 'high', label: 'High', budget: 4096, level: 'HIGH' },
    { id: 'xhigh', label: 'XHigh (Deepest · Gemini 4)', budget: 8192, level: 'XHIGH' },
  ]);

  const CLI_DEFAULT_MODELS = Object.freeze([
    { id: 'gemini-4-hydrogen-low', label: 'Gemini 4 Hydrogen (Low · Fastest)' },
    { id: 'gemini-4-neon-low', label: 'Gemini 4 Neon (Low · Recommended)' },
    { id: 'gemini-4-carbon-low', label: 'Gemini 4 Carbon (Low)' },
    { id: 'claude-sonnet-5-5-low', label: 'Claude Sonnet 5.5 (Low)' },
    { id: 'claude-opus-5-5-low', label: 'Claude Opus 5.5 (Low)' },
    { id: 'gemini-4-hydrogen-medium', label: 'Gemini 4 Hydrogen (Medium)' },
    { id: 'gemini-4-neon-medium', label: 'Gemini 4 Neon (Medium)' },
    { id: 'gemini-4-carbon-medium', label: 'Gemini 4 Carbon (Medium)' },
    { id: 'gemini-4-hydrogen-high', label: 'Gemini 4 Hydrogen (High)' },
    { id: 'gemini-4-neon-high', label: 'Gemini 4 Neon (High)' },
    { id: 'gemini-4-carbon-high', label: 'Gemini 4 Carbon (High)' },
    { id: 'gemini-4-hydrogen-xhigh', label: 'Gemini 4 Hydrogen (XHigh)' },
    { id: 'gemini-4-neon-xhigh', label: 'Gemini 4 Neon (XHigh)' },
    { id: 'claude-sonnet-5-5-medium', label: 'Claude Sonnet 5.5 (Medium)' },
    { id: 'claude-sonnet-5-5-high', label: 'Claude Sonnet 5.5 (High)' },
    { id: 'claude-opus-5-5-medium', label: 'Claude Opus 5.5 (Medium)' },
    { id: 'claude-opus-5-5-high', label: 'Claude Opus 5.5 (High)' },
    { id: '__custom__', label: 'Custom Model ID...' },
  ]);

  const CLI_EFFORT_LEVELS = Object.freeze([
    { id: 'none', label: 'None (Fastest)' },
    { id: 'low', label: 'Low (Recommended)' },
    { id: 'medium', label: 'Medium' },
    { id: 'high', label: 'High' },
    { id: 'xhigh', label: 'XHigh' },
    { id: 'max', label: 'Max' },
  ]);

  const REPLY_STYLES = Object.freeze([
    { id: 'auto', i18nKey: 'aiStyleAuto', descKey: 'aiStyleAutoDesc' },
    { id: 'wild', i18nKey: 'aiStyleWild' },
    { id: 'short', i18nKey: 'aiStyleShort' },
    { id: 'empathy', i18nKey: 'aiStyleEmpathy' },
    { id: 'insight', i18nKey: 'aiStyleInsight' },
    { id: 'question', i18nKey: 'aiStyleQuestion' },
    { id: 'disagree', i18nKey: 'aiStyleDisagree' },
  ]);

  const DEFAULT_AI_CONFIG = Object.freeze({
    enabled: false,
    provider: 'google', // 'google' | 'cli'
    persona: 'natural', // 'natural' (商店默认通用自然风) | 'jack' (Jack 风格)
    customInstructions: '',
    google: Object.freeze({
      apiKey: '',
      baseUrl: 'https://generativelanguage.googleapis.com',
      model: 'gemini-3.5-flash-lite',
      customModel: '',
      thinkingLevel: 'low',
    }),
    cli: Object.freeze({
      endpoint: 'http://127.0.0.1:18789',
      token: '',
      model: 'gemini-4-hydrogen-low',
      customModel: '',
      effort: 'low',
      warmSession: true,
    }),
  });

  function mergeAiConfig(saved) {
    const raw = saved && typeof saved === 'object' ? saved : {};
    return {
      enabled: Boolean(raw.enabled),
      provider: raw.provider === 'cli' ? 'cli' : 'google',
      persona: raw.persona === 'jack' ? 'jack' : 'natural',
      customInstructions: String(raw.customInstructions || '').slice(0, 600),
      google: {
        apiKey: String(raw.google?.apiKey || '').trim(),
        baseUrl: String(raw.google?.baseUrl || DEFAULT_AI_CONFIG.google.baseUrl).trim().replace(/\/+$/, ''),
        model: String(raw.google?.model || DEFAULT_AI_CONFIG.google.model).trim(),
        customModel: String(raw.google?.customModel || '').trim(),
        thinkingLevel: (() => {
          const rawLvl = raw.google?.thinkingLevel === 'none' ? 'minimal' : raw.google?.thinkingLevel;
          return GOOGLE_THINKING_LEVELS.some((x) => x.id === rawLvl)
            ? rawLvl
            : DEFAULT_AI_CONFIG.google.thinkingLevel;
        })(),
      },
      cli: {
        endpoint: String(raw.cli?.endpoint || DEFAULT_AI_CONFIG.cli.endpoint).trim().replace(/\/+$/, ''),
        token: String(raw.cli?.token || '').trim(),
        model: String(raw.cli?.model || DEFAULT_AI_CONFIG.cli.model).trim(),
        customModel: String(raw.cli?.customModel || '').trim(),
        effort: CLI_EFFORT_LEVELS.some((x) => x.id === raw.cli?.effort)
          ? raw.cli.effort
          : DEFAULT_AI_CONFIG.cli.effort,
        warmSession: raw.cli?.warmSession !== false,
      },
    };
  }

  function resolveActiveModel(config) {
    if (config.provider === 'cli') {
      return config.cli.model === '__custom__'
        ? config.cli.customModel || DEFAULT_AI_CONFIG.cli.model
        : config.cli.model || DEFAULT_AI_CONFIG.cli.model;
    }
    return config.google.model === '__custom__'
      ? config.google.customModel || DEFAULT_AI_CONFIG.google.model
      : config.google.model || DEFAULT_AI_CONFIG.google.model;
  }

  function resolveOriginPattern(rawUrl) {
    try {
      const parsed = new URL(rawUrl);
      if (!/^https?:$/i.test(parsed.protocol)) return null;
      return `${parsed.origin}/*`;
    } catch {
      return null;
    }
  }

  function detectTextLanguageHint(text) {
    const clean = String(text || '').replace(/https?:\/\/\S+|@\w+/g, '').trim();
    if (!clean) return 'cjk';
    if (/[\u3040-\u30ff]/.test(clean)) return 'ja';
    if (/[\uac00-\ud7af]/.test(clean)) return 'ko';
    if (/[\u4e00-\u9fff]/.test(clean)) return 'zh';
    if (/[a-zA-Z]{3,}/.test(clean)) return 'latin';
    return 'cjk';
  }

  const STYLE_DIRECTIVES = {
    auto: '按原帖真实语境自然接话：问事直答、诉苦先接情绪、玩梗顺手接梗、分享细节就挑一个具体点回应，不要强行硬凹风格。',
    wild: '口吻更放开、幽默、带点损或轻度成人双关（如适合可用「卧槽」或俏皮调侃），但必须贴合原帖具体内容，严禁辱骂对方本人。',
    short: '极简随口短回，像微信聊天顺手接半句（例如接个梗、轻松附和一句或短回应），绝不凑字数、不强行加观点。',
    empathy: '温和接住对方的情绪、疲惫或开心点，表达感同身受或简短打气，禁止爹味说教或空洞鸡汤。',
    insight: '针对原帖提到的具体细节补充一个干脆、有信息量的小切入点，依然保持口语短评，禁止「说到底」「这才是」等总结腔。',
    question: '顺着原帖的一个具体细节抛出一个自然、好接话的简短问题，不要连环追问，也不要像客服做调研。',
    disagree: '温和但直率地提出一个不同视角或轻度反驳，围绕事本身聊，不杠精、不攻击对方本人。',
  };

  function buildSystemInstruction(config, ctx) {
    const isOwnPost = Boolean(ctx?.isOwnPost);
    const isReplyingCommentOnMyPost = Boolean(ctx?.isReplyingCommentOnMyPost);
    const isSelfThread = Boolean(ctx?.isSelfThread);
    const langHint = detectTextLanguageHint(`${ctx?.targetText || ''} ${ctx?.parentText || ''}`);
    const isLatin = langHint === 'latin';
    const maxChars = isLatin ? (isOwnPost ? 45 : 60) : (isOwnPost ? 15 : 20);

    const commonRules = [
      '你正在帮用户在 X (Twitter) 撰写一条真实、自然的短回复。',
      '输出铁律：只输出最终可以直接发送的一条纯文本回复，不要加引号、不要写“回复：”前缀、不要解释、不要给多个备选、不要带 Markdown。',
      `语言铁律：必须严格跟随对方原帖/评论的语言（对方发中文回中文，发英文回英文，发日语回日语，发韩语回韩语）。`,
      `长度上限：尽量简洁短平快，不超过 ${maxChars} 个可见字符（这是上限不是必须填满的目标，一句话说完就停）。`,
      '禁止 AI 腔与死板套话：禁止对仗金句、总结腔（「说到底」「这才是」「真正的…」）、空泛附和（「太真实了」「打工人懂了」「这词太准」「这现实太狠了」）、复述画面（「图里是××」）。',
      '禁止互动交换暗语：不要出现互关、回访、串门、浇水、礼尚往来、蓝朋友、脚印等拉互动话术。',
      '安全底线：绝不辱骂对方本人，不编造共同经历或虚构事实，不生成色情招徕、涉未成年人或违禁政治抹黑内容。',
    ];

    if (isReplyingCommentOnMyPost) {
      commonRules.push(
        '视角铁律（最关键）：上面的原帖是你自己发的！现在是别人在你的原帖下评论，你以「原帖楼主」的身份顺着对方说的话接话（比如对方夸你/惊叹/提问/吐槽，你从楼主视角自然接住）。绝对禁止反客为主（绝不能向评论者要链接、求教程、说“蹲一个”或把评论者当成原帖作者）！'
      );
    } else if (isSelfThread) {
      commonRules.push(
        '视角铁律：这是你自己发的帖子，你在下面补充一句自然的追评。'
      );
    } else {
      commonRules.push(
        '视角铁律：这是别人发的帖子或评论，你以读者/同行网友的视角，紧扣对方提到的具体内容自然接话，绝不答非所问。'
      );
    }

    if (config.persona === 'jack') {
      commonRules.push(
        '人设口吻（Jack 风格）：像酒桌上会接话的男人——幽默、豪放、语境合适时可带轻度成人双关或俏皮损一句，但多数时候是正常人微信随口短回，不是条条都「卧槽」、不是客服、不是摘词点评机。',
        isOwnPost
          ? '当前场景（自家帖下回复评论）：结合你自己原帖的内容，顺着对方刚说的那一下（事、梗、情绪）轻松接话，正常短句为主，适合时再带点幽默或自嘲，不机械加粗口或表情。'
          : '当前场景（评别人的帖）：从原帖挑一个具体细节来接，可以比自家回复略野一点（允许「卧槽」「真疼」「蹲一个」等活人口语），但仍要贴题不骂人。',
        '约一半场景可以非常简短自然接话（如「先躺，别想了」「谢了兄弟」「哈哈哈」「确实离谱」），问事先答，诉苦先接情绪不硬笑。'
      );
    } else {
      commonRules.push(
        '人设口吻（通用自然风）：像真实活人在刷时间线时随手留的一句短评，自然、克制、真诚、有网感，像微信聊天一样顺口，不要客服腔也不要过度亢奋。'
      );
    }

    if (config.customInstructions) {
      commonRules.push(`用户补充偏好：${config.customInstructions}`);
    }

    return commonRules.join('\n');
  }

  function buildUserPrompt(ctx, styleId, customHint, recentReplies = [], avoidReply = '') {
    const lines = [];
    const who = [ctx?.targetAuthorName, ctx?.targetHandle ? `@${ctx.targetHandle}` : ''].filter(Boolean).join(' ');
    const parentWho = [ctx?.parentAuthorName, ctx?.parentHandle ? `@${ctx.parentHandle}` : ''].filter(Boolean).join(' ');

    if (ctx?.isReplyingCommentOnMyPost) {
      if (ctx?.parentText) {
        lines.push(`【你发出的原帖正文】：${String(ctx.parentText).slice(0, 420)}`);
      }
      lines.push(`【对方在你的原帖下的评论】${who ? `（${who}）` : ''}：${String(ctx?.targetText || '').slice(0, 500)}`);
      lines.push('提示：你是原帖作者，请结合你的原帖内容，顺着对方这条评论自然接话。');
    } else {
      if (ctx?.parentText) {
        lines.push(`【上文主帖/引用帖】${parentWho ? `（${parentWho}）` : ''}：${String(ctx.parentText).slice(0, 380)}`);
      }
      if (who) lines.push(`【被回复对象】：${who}`);
      lines.push(`【对方原帖/评论正文】：${String(ctx?.targetText || '(未读取到文字，可能是纯图帖，请给一句自然百搭短接话)').slice(0, 500)}`);
    }

    const styleDirective = STYLE_DIRECTIVES[styleId] || STYLE_DIRECTIVES.auto;
    lines.push(`本次回复方向：${styleDirective}`);

    if (customHint && String(customHint).trim()) {
      lines.push(`临时额外要求：${String(customHint).trim().slice(0, 160)}`);
    }

    const dedupeList = [...(recentReplies || [])];
    if (avoidReply && !dedupeList.includes(avoidReply)) dedupeList.unshift(avoidReply);
    if (dedupeList.length > 0) {
      lines.push(
        `近期已用回复（请避开相同的开头、句式、笑点和句尾表情）：${dedupeList.slice(0, 5).map((s) => `「${s}」`).join('、')}`
      );
    }
    if (avoidReply) {
      lines.push(`注意：上一版「${avoidReply}」用户不满意，请换一个完全不同的切入点和句式重写。`);
    }

    lines.push('请直接输出最终的一条回复正文：');
    return lines.join('\n');
  }

  function buildCombinedPrompt(ctx, config, { styleId = 'auto', customHint = '', recentReplies = [], avoidReply = '' } = {}) {
    const system = buildSystemInstruction(config, ctx);
    const user = buildUserPrompt(ctx, styleId, customHint, recentReplies, avoidReply);
    return {
      system,
      user,
      combined: `[系统规则]\n${system}\n\n[本次任务]\n${user}`,
    };
  }

  function cleanGeneratedReply(raw) {
    let text = String(raw || '');
    // 清除潜在思维链标签与代码块包裹
    text = text.replace(/<think>[\s\S]*?<\/think>/gi, '');
    text = text.replace(/^```(?:\w+)?\s*\n?([\s\S]*?)\n?```$/m, '$1');
    text = text.trim();

    // 只保留非空首段（防止模型多嘴附带“解释：...”）
    const lines = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .filter((l) => !/^(?:解释|说明|理由|备选|note|explanation)\s*[:：]/i.test(l));
    if (lines.length > 0) text = lines[0];

    // 去除常见前缀
    text = text.replace(/^(?:回复|评论|正文|文案|reply|draft)\s*[:：]\s*/i, '');
    // 去除成对外层引号
    const quotePairs = [
      ['"', '"'],
      ["'", "'"],
      ['“', '”'],
      ['「', '」'],
      ['『', '』'],
    ];
    for (const [open, close] of quotePairs) {
      if (text.length >= 2 && text.startsWith(open) && text.endsWith(close)) {
        text = text.slice(open.length, text.length - close.length).trim();
      }
    }
    return text.replace(/\s+/g, ' ').trim();
  }

  globalScope.__orbitxAiPrompts = {
    GOOGLE_MODELS,
    GOOGLE_THINKING_LEVELS,
    CLI_DEFAULT_MODELS,
    CLI_EFFORT_LEVELS,
    REPLY_STYLES,
    DEFAULT_AI_CONFIG,
    mergeAiConfig,
    resolveActiveModel,
    resolveOriginPattern,
    detectTextLanguageHint,
    buildSystemInstruction,
    buildUserPrompt,
    buildCombinedPrompt,
    cleanGeneratedReply,
  };
})(typeof self !== 'undefined' ? self : window);
