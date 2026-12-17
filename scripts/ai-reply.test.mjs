import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { PassThrough } from 'node:stream';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

import { createBridgeServer, parseModelsOutput } from '../bridge-server/orbitx-cli-bridge.mjs';

const promptsSource = readFileSync(new URL('../src/ai-prompts.js', import.meta.url), 'utf8');
const providerSource = readFileSync(new URL('../src/ai-provider.js', import.meta.url), 'utf8');
const replySource = readFileSync(new URL('../src/ai-reply.js', import.meta.url), 'utf8');

function createProviderSandbox({ initialStorage = {}, grantedOrigins = null, fetchImpl = null } = {}) {
  const storage = { ...initialStorage };
  const fetchCalls = [];
  const scope = {
    URL,
    AbortController,
    setTimeout,
    clearTimeout,
    Date,
    chrome: {
      storage: {
        local: {
          async get(key) {
            if (typeof key === 'string') return { [key]: storage[key] };
            return { ...storage };
          },
          async set(patch) {
            Object.assign(storage, patch);
          },
        },
      },
      permissions: {
        async contains({ origins }) {
          if (grantedOrigins === null) return true;
          return origins.every((o) => grantedOrigins.includes(o));
        },
      },
    },
    fetch: async (url, init) => {
      fetchCalls.push({ url, init });
      if (!fetchImpl) throw new Error('Unexpected fetch call');
      return fetchImpl(url, init);
    },
  };
  scope.self = scope;
  runInNewContext(promptsSource, scope);
  runInNewContext(providerSource, scope);
  return {
    prompts: scope.__orbitxAiPrompts,
    provider: scope.__orbitxAiProvider,
    storage,
    fetchCalls,
  };
}

function createFakeAgySpawn({ failWarm = false } = {}) {
  let spawnCount = 0;
  const spawnedArgs = [];
  const receivedPayloads = [];

  const spawnFn = (_bin, args) => {
    spawnCount++;
    spawnedArgs.push([...args]);
    const child = new EventEmitter();
    child.stdin = new PassThrough();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.killed = false;
    child.kill = () => {
      if (child.killed) return;
      child.killed = true;
      child.emit('exit', 0, 'SIGKILL');
    };

    const modelIdx = args.indexOf('--model');
    const activeModel = modelIdx >= 0 ? args[modelIdx + 1] : 'gemini-4-neon-low';

    // 模拟进程启动后输出 init 事件
    setImmediate(() => {
      if (failWarm) {
        child.stderr.write('simulated warm crash\n');
        child.killed = true;
        child.emit('exit', 1, null);
        return;
      }
      child.stdout.write(
        JSON.stringify({
          event: 'init',
          conversation_id: `conv_${spawnCount}`,
          init: { model: activeModel },
        }) + '\n'
      );
    });

    let inputBuf = '';
    child.stdin.on('data', (chunk) => {
      inputBuf += chunk.toString('utf8');
      let nl;
      while ((nl = inputBuf.indexOf('\n')) !== -1) {
        const line = inputBuf.slice(0, nl).trim();
        inputBuf = inputBuf.slice(nl + 1);
        if (!line) continue;
        const msg = JSON.parse(line);
        receivedPayloads.push(msg);
        setTimeout(() => {
          child.stdout.write(
            JSON.stringify({
              event: 'result',
              result: {
                status: 'SUCCESS',
                conversation_id: `conv_${spawnCount}`,
                response: `热回第${receivedPayloads.length}条(${activeModel})`,
              },
            }) + '\n'
          );
        }, 15);
      }
    });

    child.stdin.on('end', () => {
      if (!child.killed) {
        child.killed = true;
        setImmediate(() => child.emit('exit', 0, null));
      }
    });

    return child;
  };

  return {
    spawnFn,
    getSpawnCount: () => spawnCount,
    spawnedArgs,
    receivedPayloads,
  };
}

test('ai-prompts 默认配置、模型解析与自定义参数合并', () => {
  const { prompts } = createProviderSandbox();
  const def = prompts.mergeAiConfig(null);
  assert.equal(def.enabled, false);
  assert.equal(def.provider, 'google');
  assert.equal(def.persona, 'natural');
  assert.equal(def.google.model, 'gemini-3.5-flash-lite');
  assert.equal(def.google.thinkingLevel, 'low');
  assert.equal(def.cli.model, 'gemini-4-hydrogen-low');
  assert.equal(def.cli.effort, 'low');
  assert.equal(def.cli.warmSession, true);

  // 旧配置 thinkingLevel='none' 自动平滑迁移为 'minimal'
  assert.equal(prompts.mergeAiConfig({ google: { thinkingLevel: 'none' } }).google.thinkingLevel, 'minimal');

  // 自定义模型、末尾斜杠清理及非法级别回退
  const custom = prompts.mergeAiConfig({
    enabled: true,
    provider: 'cli',
    persona: 'jack',
    google: { baseUrl: 'https://proxy.example.com///', thinkingLevel: 'invalid_lvl' },
    cli: {
      endpoint: 'http://127.0.0.1:18789///',
      model: '__custom__',
      customModel: 'gemini-4-carbon-low',
      effort: 'bad',
      warmSession: false,
    },
  });
  assert.equal(custom.google.baseUrl, 'https://proxy.example.com');
  assert.equal(custom.google.thinkingLevel, 'low');
  assert.equal(custom.cli.endpoint, 'http://127.0.0.1:18789');
  assert.equal(custom.cli.effort, 'low');
  assert.equal(custom.cli.warmSession, false);
  assert.equal(prompts.resolveActiveModel(custom), 'gemini-4-carbon-low');
});

test('ai-prompts 按人设、语种、场景与历史去重构建 Prompt，并正确清洗输出', () => {
  const { prompts } = createProviderSandbox();
  const jackCfg = prompts.mergeAiConfig({ persona: 'jack', customInstructions: '少用感叹号' });

  // 中文外部帖（上限 20 字符）
  const cnExternal = prompts.buildCombinedPrompt(
    { targetAuthorName: 'Ben', targetHandle: 'sunwkqq', targetText: '工科瑟瑟发抖', isOwnPost: false },
    jackCfg,
    { styleId: 'wild', recentReplies: ['别慌，先躺平'], avoidReply: '工科已经麻了' }
  );
  assert.match(cnExternal.system, /不超过 20 个可见字符/);
  assert.match(cnExternal.system, /Jack 风格/);
  assert.match(cnExternal.system, /少用感叹号/);
  assert.match(cnExternal.user, /别慌，先躺平/);
  assert.match(cnExternal.user, /工科已经麻了/);

  // 英文自家帖下回复别人评论（楼主视角，防反客为主）
  const ownCommentReply = prompts.buildCombinedPrompt(
    {
      myHandle: 'jackmudr',
      parentHandle: 'Jackmudr',
      parentText: 'Blender这次真被AI玩出了新花样，45个GPT-6.3 Astra智能体同时开工',
      targetAuthorName: '老枪',
      targetHandle: 'BaiZhongzh20198',
      targetText: '这个帅气啊\n45个我靠',
      isOwnPost: true,
      isReplyingCommentOnMyPost: true,
    },
    prompts.mergeAiConfig({ persona: 'natural' }),
    { styleId: 'auto' }
  );
  assert.match(ownCommentReply.system, /不超过 15 个可见字符/);
  assert.match(ownCommentReply.system, /原帖是你自己发的/);
  assert.match(ownCommentReply.system, /绝对禁止反客为主/);
  assert.match(ownCommentReply.user, /你发出的原帖正文/);
  assert.match(ownCommentReply.user, /45个GPT-6\.3 Astra/);
  assert.match(ownCommentReply.user, /对方在你的原帖下的评论/);

  // 英文自家帖（上限 45 字符）
  const enOwn = prompts.buildCombinedPrompt(
    { targetHandle: 'alice', targetText: 'Great point about shipping fast!', isOwnPost: true },
    prompts.mergeAiConfig({ persona: 'natural' }),
    { styleId: 'short' }
  );
  assert.match(enOwn.system, /不超过 45 个可见字符/);
  assert.match(enOwn.system, /通用自然风/);

  // 清洗思维链、代码块、前缀、外层引号与附带解释行
  assert.equal(
    prompts.cleanGeneratedReply('<think>内部思考</think>\n回复：「工科已经先躺了」\n解释：贴合原帖语气'),
    '工科已经先躺了'
  );
  assert.equal(prompts.cleanGeneratedReply('```text\n"Same here, coffee first"\n```'), 'Same here, coffee first');
});

test('ai-provider 权限预检与缺失 API Key 拦截', async () => {
  const { provider, fetchCalls } = createProviderSandbox({ grantedOrigins: [] });

  const noKey = await provider.generateReply({
    context: { targetText: '测试帖子' },
    overrideConfig: { provider: 'google', google: { apiKey: '' } },
  });
  assert.equal(noKey.ok, false);
  assert.equal(noKey.code, 'MISSING_API_KEY');
  assert.equal(fetchCalls.length, 0);

  const noPerm = await provider.generateReply({
    context: { targetText: '测试帖子' },
    overrideConfig: { provider: 'google', google: { apiKey: 'AIzaTestKey' } },
  });
  assert.equal(noPerm.ok, false);
  assert.equal(noPerm.code, 'PERMISSION_REQUIRED');
  assert.equal(noPerm.origin, 'https://generativelanguage.googleapis.com/*');
  assert.equal(fetchCalls.length, 0);
});

test('ai-provider 调用 Google Gemini API：支持 thinkingBudget、400 自动降级重试与 thought 过滤', async () => {
  let attempt = 0;
  const { provider, storage, fetchCalls } = createProviderSandbox({
    grantedOrigins: ['https://generativelanguage.googleapis.com/*'],
    fetchImpl: async (_url, init) => {
      attempt++;
      const body = JSON.parse(init.body);
      if (attempt === 1) {
        assert.deepEqual(body.generationConfig.thinkingConfig, { thinkingBudget: 256 });
        assert.equal(init.headers['x-goog-api-key'], 'AIzaFakeKey');
        return new Response(JSON.stringify({ error: { message: 'thinkingBudget is not supported by this proxy' } }), {
          status: 400,
          headers: { 'content-type': 'application/json' },
        });
      }
      // 第二次重试应剥离 thinkingConfig
      assert.equal(body.generationConfig.thinkingConfig, undefined);
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  { thought: true, text: '先思考一下' },
                  { text: '「这波确实顶不住」' },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    },
  });

  const res = await provider.generateReply({
    context: { targetText: '今天需求又改了三版' },
    overrideConfig: {
      provider: 'google',
      persona: 'jack',
      google: { apiKey: 'AIzaFakeKey', model: 'gemini-2.5-flash-lite', thinkingLevel: 'low' },
    },
  });

  assert.equal(res.ok, true);
  assert.equal(res.text, '这波确实顶不住');
  assert.equal(attempt, 2);
  assert.equal(fetchCalls.length, 2);
  assert.deepEqual([...storage.orbitx_ai_recent_replies], ['这波确实顶不住']);
  // 额外校验 Gemini 4 与 Gemini 3 模型映射为 thinkingLevel 枚举（vm 沙盒对象展开后再深比较）
  assert.deepEqual({ ...provider.buildGoogleThinkingConfig('gemini-4-hydrogen', 'low') }, { thinkingLevel: 'LOW' });
  assert.deepEqual({ ...provider.buildGoogleThinkingConfig('gemini-4-neon', 'xhigh') }, { thinkingLevel: 'XHIGH' });
  assert.deepEqual({ ...provider.buildGoogleThinkingConfig('gemini-4-carbon', 'none') }, { thinkingLevel: 'MINIMAL' });
  assert.deepEqual({ ...provider.buildGoogleThinkingConfig('gemini-3-flash-preview', 'low') }, { thinkingLevel: 'LOW' });
  assert.equal(provider.buildGoogleThinkingConfig('gemini-2.0-flash-lite', 'low'), null);
});

test('ai-provider 从 Google API 拉取并过滤排序最新 Gemini 4 模型列表', async () => {
  const { provider } = createProviderSandbox({
    grantedOrigins: ['https://generativelanguage.googleapis.com/*'],
    fetchImpl: async (url, init) => {
      assert.match(url, /\/v1beta\/models\?pageSize=200$/);
      assert.equal(init.headers['x-goog-api-key'], 'AIzaLiveKey');
      return new Response(
        JSON.stringify({
          models: [
            { name: 'models/text-embedding-004', supportedGenerationMethods: ['embedContent'] },
            { name: 'models/gemini-2.5-flash', displayName: 'Gemini 2.5 Flash', supportedGenerationMethods: ['generateContent'] },
            { name: 'models/gemini-4-carbon', displayName: 'Gemini 4 Carbon', supportedGenerationMethods: ['generateContent'] },
            { name: 'models/gemini-4-hydrogen', displayName: 'Gemini 4 Hydrogen', supportedGenerationMethods: ['generateContent'] },
            { name: 'models/gemini-4-neon', displayName: 'Gemini 4 Neon', supportedGenerationMethods: ['generateContent'] },
            { name: 'models/gemini-4-live', displayName: 'Gemini 4 Live', supportedGenerationMethods: ['generateContent'] },
            { name: 'models/gemini-3.5-flash-lite', displayName: 'Gemini 3.5 Flash-Lite', supportedGenerationMethods: ['generateContent'] },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    },
  });

  const res = await provider.googleModels({
    provider: 'google',
    google: { apiKey: 'AIzaLiveKey' },
  });
  assert.equal(res.ok, true);
  assert.deepEqual(
    Array.from(res.models, (m) => m.id),
    ['gemini-4-hydrogen', 'gemini-4-neon', 'gemini-4-carbon', 'gemini-3.5-flash-lite', 'gemini-2.5-flash']
  );
});

test('ai-provider 调用本地 CLI Bridge：携带 Token、处理 401 与离线报错', async () => {
  const { provider: pAuth } = createProviderSandbox({
    grantedOrigins: ['http://127.0.0.1:18789/*'],
    fetchImpl: async () =>
      new Response(JSON.stringify({ ok: false, error: 'Unauthorized' }), {
        status: 401,
        headers: { 'content-type': 'application/json' },
      }),
  });
  const unauthorized = await pAuth.cliStatus({
    provider: 'cli',
    cli: { endpoint: 'http://127.0.0.1:18789', token: 'wrong' },
  });
  assert.equal(unauthorized.ok, false);
  assert.equal(unauthorized.code, 'INVALID_TOKEN');

  const { provider: pOffline } = createProviderSandbox({
    grantedOrigins: ['http://127.0.0.1:18789/*'],
    fetchImpl: async () => {
      throw new TypeError('fetch failed');
    },
  });
  const offline = await pOffline.cliStatus({
    provider: 'cli',
    cli: { endpoint: 'http://127.0.0.1:18789', token: 'ok' },
  });
  assert.equal(offline.ok, false);
  assert.equal(offline.code, 'BRIDGE_OFFLINE');
});

test('orbitx-cli-bridge 模型解析、Token 鉴权与热会话队列复用/模型切换重建', async () => {
  const parsed = parseModelsOutput(`
Fetching models...
Available models:
  gemini-4-neon-low      Gemini 4 Neon (Low)
  gemini-4-carbon-low    Gemini 4 Carbon (Low)
  gemini-4-neon-low      Duplicate should be ignored
`);
  assert.deepEqual(parsed, [
    { id: 'gemini-4-neon-low', label: 'Gemini 4 Neon (Low)' },
    { id: 'gemini-4-carbon-low', label: 'Gemini 4 Carbon (Low)' },
  ]);

  const fake = createFakeAgySpawn();
  const mockExecFile = (_bin, args, _opts, cb) => {
    if (args[0] === 'models') {
      cb(null, 'gemini-4-neon-low  Gemini 4 Neon (Low)\nclaude-sonnet-5-5-low  Claude Sonnet 5.5 (Low)\n', '');
      return;
    }
    cb(null, '冷调用兜底回复', '');
  };

  const token = 'ox_unit_test_secret_token_12345';
  const { server, session } = createBridgeServer({
    port: 0,
    token,
    model: 'gemini-4-neon-low',
    effort: 'low',
    spawnFn: fake.spawnFn,
    execFileFn: mockExecFile,
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    // 1. 缺 Token、等长错 Token 及 Latin-1 高字节（UTF-8 占 2 字节）Token 均应安全返回 401
    const rNoAuth = await fetch(`${base}/health`);
    assert.equal(rNoAuth.status, 401);
    const rWrong = await fetch(`${base}/health`, { headers: { 'x-orbitx-token': 'x'.repeat(token.length) } });
    assert.equal(rWrong.status, 401);
    const rLatin1 = await fetch(`${base}/health`, { headers: { 'x-orbitx-token': '\u00e9'.repeat(token.length) } });
    assert.equal(rLatin1.status, 401);

    // 2. 合法 Token 访问 /health 与 /models
    const rHealth = await fetch(`${base}/health`, { headers: { 'x-orbitx-token': token } });
    assert.equal(rHealth.status, 200);
    const healthJson = await rHealth.json();
    assert.equal(healthJson.ok, true);
    assert.equal(healthJson.session.state, 'stopped');

    const rModels = await fetch(`${base}/models`, { headers: { 'x-orbitx-token': token } });
    const modelsJson = await rModels.json();
    assert.equal(modelsJson.ok, true);
    assert.equal(modelsJson.models.length, 2);

    // 3. 缺 prompt 返回 400
    const rBad = await fetch(`${base}/generate`, {
      method: 'POST',
      headers: { 'x-orbitx-token': token, 'content-type': 'application/json' },
      body: JSON.stringify({ prompt: '   ' }),
    });
    assert.equal(rBad.status, 400);

    // 4. 预热 + 并发两次 generate 应复用同一个热会话且串行按序完成
    const rWarm = await fetch(`${base}/warmup`, {
      method: 'POST',
      headers: { 'x-orbitx-token': token, 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'gemini-4-neon-low', effort: 'low' }),
    });
    assert.equal(rWarm.status, 200);
    assert.equal(fake.getSpawnCount(), 1);

    const [g1, g2] = await Promise.all([
      fetch(`${base}/generate`, {
        method: 'POST',
        headers: { 'x-orbitx-token': token, 'content-type': 'application/json' },
        body: JSON.stringify({ prompt: '第一条任务', model: 'gemini-4-neon-low', effort: 'low' }),
      }).then((r) => r.json()),
      fetch(`${base}/generate`, {
        method: 'POST',
        headers: { 'x-orbitx-token': token, 'content-type': 'application/json' },
        body: JSON.stringify({ prompt: '第二条任务', model: 'gemini-4-neon-low', effort: 'low' }),
      }).then((r) => r.json()),
    ]);

    assert.equal(g1.ok, true);
    assert.equal(g2.ok, true);
    assert.equal(g1.warm, true);
    assert.equal(g2.warm, true);
    assert.equal(g1.turns, 1);
    assert.equal(g2.turns, 2);
    assert.equal(fake.getSpawnCount(), 1);
    assert.deepEqual(fake.receivedPayloads[0], { event: 'user', message: { content: '第一条任务' } });
    assert.deepEqual(fake.receivedPayloads[1], { event: 'user', message: { content: '第二条任务' } });

    // 5. 切换模型自动重建热会话
    const g3 = await fetch(`${base}/generate`, {
      method: 'POST',
      headers: { 'x-orbitx-token': token, 'content-type': 'application/json' },
      body: JSON.stringify({ prompt: '切模型任务', model: 'gemini-4-carbon-low', effort: 'low' }),
    }).then((r) => r.json());
    assert.equal(g3.ok, true);
    assert.equal(g3.model, 'gemini-4-carbon-low');
    assert.equal(fake.getSpawnCount(), 2);
  } finally {
    await session.stop();
    await new Promise((resolve) => server.close(resolve));
  }
});

test('orbitx-cli-bridge 热会话连续崩溃时自动降级冷调用兜底', async () => {
  const fakeCrash = createFakeAgySpawn({ failWarm: true });
  let coldCalls = 0;
  const mockExecFile = (_bin, args, _opts, cb) => {
    coldCalls++;
    assert.ok(args.some((a) => a.startsWith('--print=')));
    cb(null, '冷调用兜底成功', '');
  };

  const token = 'ox_fallback_test_token_123456';
  const { server, session } = createBridgeServer({
    port: 0,
    token,
    spawnFn: fakeCrash.spawnFn,
    execFileFn: mockExecFile,
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  try {
    const res = await fetch(`http://127.0.0.1:${port}/generate`, {
      method: 'POST',
      headers: { 'x-orbitx-token': token, 'content-type': 'application/json' },
      body: JSON.stringify({ prompt: '兜底测试' }),
    }).then((r) => r.json());

    assert.equal(res.ok, true);
    assert.equal(res.warm, false);
    assert.equal(res.text, '冷调用兜底成功');
    assert.equal(fakeCrash.getSpawnCount(), 2);
    assert.equal(coldCalls, 1);
  } finally {
    await session.stop();
    await new Promise((resolve) => server.close(resolve));
  }
});

test('ai-reply 异步 paste 防双份文字写入，且同一回复框严格去重绝不渲染两份按钮', async () => {
  // 构建最小 DOM 节点树，模拟 X 回复弹窗 + Draft.js 异步 paste 行为
  class FakeNode {
    constructor(tag = 'div', attrs = {}) {
      this.tagName = tag.toUpperCase();
      this.nodeType = 1;
      this.attrs = { ...attrs };
      this.dataset = {};
      this.children = [];
      this.parentElement = null;
      this.className = '';
      this.style = {};
      this.hidden = false;
      this.disabled = false;
      this.textContent = '';
      this.innerText = '';
      this.listeners = new Map();
      this.classList = {
        add: (c) => { if (!this.className.split(/\s+/).includes(c)) this.className = `${this.className} ${c}`.trim(); },
        remove: (c) => { this.className = this.className.split(/\s+/).filter((x) => x && x !== c).join(' '); },
        toggle: (c, force) => { if (force) this.classList.add(c); else this.classList.remove(c); },
      };
    }
    setAttribute(k, v) {
      this.attrs[k] = String(v);
      if (k === 'class') this.className = String(v);
    }
    getAttribute(k) { return this.attrs[k] ?? null; }
    append(...nodes) {
      for (const n of nodes) {
        if (!n) continue;
        if (typeof n === 'string') { this.textContent += n; continue; }
        if (n.parentElement) n.remove();
        n.parentElement = this;
        this.children.push(n);
      }
    }
    before(node) {
      if (!this.parentElement) return;
      if (node.parentElement) node.remove();
      const idx = this.parentElement.children.indexOf(this);
      node.parentElement = this.parentElement;
      this.parentElement.children.splice(idx, 0, node);
    }
    remove() {
      if (!this.parentElement) return;
      const idx = this.parentElement.children.indexOf(this);
      if (idx >= 0) this.parentElement.children.splice(idx, 1);
      this.parentElement = null;
    }
    get nextElementSibling() {
      if (!this.parentElement) return null;
      const idx = this.parentElement.children.indexOf(this);
      return this.parentElement.children[idx + 1] || null;
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, []);
      this.listeners.get(type).push(fn);
    }
    dispatchEvent(evt) {
      for (const fn of this.listeners.get(evt.type) || []) fn(evt);
      return !evt.defaultPrevented;
    }
    focus() {}
    getBoundingClientRect() { return { left: 100, right: 200, top: 100, bottom: 134, width: 100, height: 34 }; }
    matches(sel) {
      return sel.split(',').some((part) => {
        const s = part.trim();
        if (s.startsWith('.')) return this.className.split(/\s+/).includes(s.slice(1));
        if (s.includes('[data-testid="tweetButton"]')) return this.attrs['data-testid'] === 'tweetButton';
        if (s.includes('[data-testid="tweetButtonInline"]')) return this.attrs['data-testid'] === 'tweetButtonInline';
        if (s.includes('[data-testid="tweetTextarea_0"]')) return this.attrs['data-testid'] === 'tweetTextarea_0';
        if (s.includes('[data-testid="tweetText"]')) return this.attrs['data-testid'] === 'tweetText';
        if (s.includes('[role="dialog"]')) return this.attrs.role === 'dialog';
        if (s.includes('[data-orbitx-ai-reply]')) return 'data-orbitx-ai-reply' in this.attrs;
        return false;
      });
    }
    closest(sel) {
      let cur = this;
      while (cur) {
        if (cur.matches(sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = (node) => {
        for (const c of node.children) {
          if (c.matches(sel)) out.push(c);
          walk(c);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  }

  const body = new FakeNode('body');
  const dialog = new FakeNode('div', { role: 'dialog' });
  const tweetText = new FakeNode('div', { 'data-testid': 'tweetText' });
  tweetText.innerText = '这个帅气啊 45个我靠';
  const editor = new FakeNode('div', { 'data-testid': 'tweetTextarea_0', contenteditable: 'true' });
  const toolbarRow = new FakeNode('div');
  toolbarRow._flexDir = 'row';
  const colWrap = new FakeNode('div');
  colWrap._flexDir = 'column';
  const submitBtn = new FakeNode('button', { 'data-testid': 'tweetButton' });
  // 模拟扩展重载或旧布局残留的 2 个孤儿 OrbitX 按钮，验证会被严格清理到只剩 1 个
  const stale1 = new FakeNode('div', { 'data-orbitx-ai-reply': '1', 'data-orbitx-ai-inst': 'old_inst_1' });
  const stale2 = new FakeNode('div', { 'data-orbitx-ai-reply': '1', 'data-orbitx-ai-inst': 'old_inst_2' });
  colWrap.append(stale1, submitBtn);
  toolbarRow.append(stale2, colWrap);
  dialog.append(tweetText, editor, toolbarRow);
  body.append(dialog);

  // 模拟 Draft.js 异步 paste：立刻 preventDefault()，25ms 后才把文本渲染进 DOM
  let pasteEvents = 0;
  let execInsertTextCalls = 0;
  editor.addEventListener('paste', (e) => {
    pasteEvents++;
    e.preventDefault();
    const pasted = e.clipboardData.getData('text/plain');
    setTimeout(() => {
      editor.innerText = pasted;
      editor.textContent = pasted;
    }, 25);
  });

  const rafQueue = [];
  let mutationCb = null;
  const docEl = new FakeNode('html');
  const doc = {
    documentElement: docEl,
    body,
    createElement: (tag) => new FakeNode(tag),
    createElementNS: (_ns, tag) => new FakeNode(tag),
    createTextNode: (t) => String(t),
    createRange: () => ({ selectNodeContents() {} }),
    querySelector: (s) => body.querySelector(s),
    querySelectorAll: (s) => body.querySelectorAll(s),
    addEventListener() {},
    execCommand(cmd, _ui, val) {
      if (cmd === 'insertText') {
        execInsertTextCalls++;
        editor.innerText += val;
        editor.textContent += val;
      }
      return true;
    },
  };

  class FakeDataTransfer {
    constructor() { this.map = new Map(); }
    setData(k, v) { this.map.set(k, v); }
    getData(k) { return this.map.get(k) || ''; }
  }
  class FakeClipboardEvent {
    constructor(type, init = {}) {
      this.type = type;
      this.clipboardData = init.clipboardData;
      this.defaultPrevented = false;
    }
    preventDefault() { this.defaultPrevented = true; }
  }

  const scope = {
    document: doc,
    location: { pathname: '/compose/post' },
    Node: { DOCUMENT_POSITION_PRECEDING: 2 },
    DataTransfer: FakeDataTransfer,
    ClipboardEvent: FakeClipboardEvent,
    InputEvent: FakeClipboardEvent,
    setTimeout,
    clearTimeout,
    requestAnimationFrame: (cb) => { const id = setTimeout(cb, 5); rafQueue.push(id); return id; },
    matchMedia: () => ({ matches: false }),
    getComputedStyle: (el) => ({
      backgroundColor: 'rgb(255, 255, 255)',
      display: 'flex',
      flexDirection: el._flexDir || 'row',
    }),
    MutationObserver: class {
      constructor(cb) { mutationCb = cb; }
      observe() {}
      disconnect() {}
    },
    chrome: {
      storage: {
        onChanged: { addListener() {} },
        local: {
          async get() {
            return {
              orbitx_enabled: true,
              orbitx_ai_config: { enabled: true, provider: 'google', persona: 'jack' },
            };
          },
        },
      },
      runtime: {
        async sendMessage(msg) {
          if (msg.cmd === 'AI_GENERATE_REPLY') {
            return { ok: true, text: '确实，跑起来画面挺震撼的', provider: 'google', elapsedMs: 1200 };
          }
          return { ok: true };
        },
      },
    },
  };
  scope.window = scope;
  scope.self = scope;
  scope.top = scope;
  scope.window.getSelection = () => ({ removeAllRanges() {}, addRange() {} });

  runInNewContext(promptsSource, scope);
  runInNewContext(replySource, scope);

  // 等待初始化 + rAF 扫描完成
  await new Promise((r) => setTimeout(r, 40));

  // 1. 验证清理了全部旧孤儿节点，弹窗中严格只有 1 份按钮，且插在横向行 toolbarRow 中 colWrap 的正左侧
  let widgets = dialog.querySelectorAll('[data-orbitx-ai-reply]');
  assert.equal(widgets.length, 1);
  assert.equal(widgets[0].parentElement, toolbarRow);
  assert.equal(widgets[0].nextElementSibling, colWrap);

  // 2. 模拟多次 DOM 变更触发重扫，仍然严格只有 1 份按钮
  mutationCb?.([{ addedNodes: [new FakeNode('span')] }]);
  await new Promise((r) => setTimeout(r, 30));
  widgets = dialog.querySelectorAll('[data-orbitx-ai-reply]');
  assert.equal(widgets.length, 1);

  // 3. 点击主 AI 按钮生成回复，验证异步 paste 只写一次、绝不额外触发 execCommand('insertText') 双写
  const mainBtn = widgets[0].querySelector('.ox-ai-main');
  mainBtn.dispatchEvent({ type: 'click', preventDefault() {}, stopPropagation() {} });
  await new Promise((r) => setTimeout(r, 150));

  assert.equal(pasteEvents, 1);
  assert.equal(execInsertTextCalls, 0);
  assert.equal(editor.innerText, '确实，跑起来画面挺震撼的');
});
