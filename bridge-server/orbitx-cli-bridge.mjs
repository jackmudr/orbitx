#!/usr/bin/env node
/**
 * OrbitX Local Antigravity CLI Bridge (Zero external dependencies)
 * 常驻本地热会话接稿桥接服务：
 * - 仅监听 127.0.0.1，通过随机 Token 鉴权防止网页越权调用
 * - 后台保活一个 `agy --input-format stream-json --output-format stream-json` 热会话
 * - 像常驻对话框一样实时等待接稿，有请求进来直接写入 stdin 并等待 result 事件返回
 * - 支持切换 model / effort 自动重建热会话、满轮自动刷新防上下文膨胀、异常自动降级冷调用兜底
 */
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn, execFile } from 'node:child_process';

const DEFAULT_PORT = Number(process.env.ORBITX_BRIDGE_PORT || 18789);
const DEFAULT_MODEL = process.env.ORBITX_CLI_MODEL || 'gemini-4-hydrogen-low';
const DEFAULT_EFFORT = process.env.ORBITX_CLI_EFFORT || 'low';
const MAX_TURNS_PER_SESSION = Number(process.env.ORBITX_MAX_TURNS || 24);
const DEFAULT_TIMEOUT_MS = 45000;
const MODELS_CACHE_TTL_MS = 10 * 60 * 1000;
const CONFIG_FILE = path.join(os.homedir(), '.orbitx-cli-bridge.json');

function parseCliArgs(argv) {
  const opts = {
    port: DEFAULT_PORT,
    model: DEFAULT_MODEL,
    effort: DEFAULT_EFFORT,
    token: process.env.ORBITX_BRIDGE_TOKEN || '',
    noAuth: false,
    noWarmup: false,
    agyBin: process.env.ORBITX_AGY_BIN || 'agy',
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--port' && argv[i + 1]) opts.port = Number(argv[++i]) || DEFAULT_PORT;
    else if (arg === '--model' && argv[i + 1]) opts.model = argv[++i];
    else if (arg === '--effort' && argv[i + 1]) opts.effort = argv[++i];
    else if (arg === '--token' && argv[i + 1]) opts.token = argv[++i];
    else if (arg === '--agy-bin' && argv[i + 1]) opts.agyBin = argv[++i];
    else if (arg === '--no-auth') opts.noAuth = true;
    else if (arg === '--no-warmup') opts.noWarmup = true;
  }
  return opts;
}

function loadOrCreateToken(explicitToken) {
  if (explicitToken) return explicitToken;
  try {
    if (fs.existsSync(CONFIG_FILE)) {
      const saved = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
      if (typeof saved?.token === 'string' && saved.token.length >= 16) return saved.token;
    }
  } catch {
    // 忽略损坏配置，重新生成
  }
  const token = 'ox_' + crypto.randomBytes(18).toString('hex');
  try {
    fs.writeFileSync(CONFIG_FILE, JSON.stringify({ token, createdAt: new Date().toISOString() }, null, 2), { mode: 0o600 });
  } catch {
    // 非致命错误，仍使用内存中的 Token
  }
  return token;
}

export function parseModelsOutput(rawText) {
  const models = [];
  const seen = new Set();
  for (const line of String(rawText || '').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || /^fetching\b/i.test(trimmed) || /^available\b/i.test(trimmed)) continue;
    const match = trimmed.match(/^([a-z0-9][a-z0-9._-]{2,})\s+(.+)$/i);
    if (!match) continue;
    const [, id, label] = match;
    if (seen.has(id)) continue;
    seen.add(id);
    models.push({ id, label: label.trim() });
  }
  return models;
}

export class WarmAgySession {
  constructor({ agyBin, model, effort, spawnFn = spawn, execFileFn = execFile }) {
    this.agyBin = agyBin || 'agy';
    this.model = model || DEFAULT_MODEL;
    this.effort = effort || DEFAULT_EFFORT;
    this.spawnFn = spawnFn;
    this.execFileFn = execFileFn;
    this.child = null;
    this.state = 'stopped'; // stopped | warming | ready | busy
    this.conversationId = null;
    this.turns = 0;
    this.startedAt = 0;
    this.lastUsedAt = 0;
    this.lastError = '';
    this.stdoutBuffer = '';
    this.stderrTail = '';
    this.initWaiters = [];
    this.currentTurn = null;
    this.queue = [];
    this.draining = false;
  }

  getStatus() {
    return {
      state: this.state,
      model: this.model,
      effort: this.effort,
      conversationId: this.conversationId,
      turns: this.turns,
      maxTurns: MAX_TURNS_PER_SESSION,
      queueLength: this.queue.length,
      startedAt: this.startedAt,
      lastUsedAt: this.lastUsedAt,
      lastError: this.lastError,
    };
  }

  async ensureStarted({ model, effort, forceRestart = false } = {}) {
    const targetModel = model || this.model;
    const targetEffort = effort || this.effort;
    const configChanged = targetModel !== this.model || targetEffort !== this.effort;
    const turnsExceeded = this.turns >= MAX_TURNS_PER_SESSION && !this.currentTurn;

    if (!forceRestart && !configChanged && !turnsExceeded && this.child && !this.child.killed) {
      if (this.state === 'ready' || this.state === 'busy') return;
      if (this.state === 'warming') {
        await this.waitForInit(25000);
        return;
      }
    }

    this.model = targetModel;
    this.effort = targetEffort;
    await this.stop();
    this.spawnProcess();
    await this.waitForInit(25000);
  }

  spawnProcess() {
    this.state = 'warming';
    this.conversationId = null;
    this.turns = 0;
    this.stdoutBuffer = '';
    this.stderrTail = '';
    this.lastError = '';
    this.startedAt = Date.now();

    const args = [
      '--input-format', 'stream-json',
      '--output-format', 'stream-json',
      '--disable-slash-commands',
    ];
    if (this.model) args.push('--model', this.model);
    if (this.effort) args.push('--effort', this.effort);
    args.push('--print=');

    const child = this.spawnFn(this.agyBin, args, {
      shell: false,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });
    this.child = child;

    child.stdout.on('data', (chunk) => this.handleStdout(chunk, child));
    child.stderr.on('data', (chunk) => {
      const text = chunk.toString('utf8');
      this.stderrTail = (this.stderrTail + text).slice(-1200);
    });
    child.on('error', (err) => {
      if (this.child !== child) return;
      this.lastError = err.message || String(err);
      this.failPending(new Error(`Failed to start agy CLI: ${this.lastError}`));
      this.state = 'stopped';
      this.child = null;
    });
    child.on('exit', (code, signal) => {
      if (this.child !== child) return;
      const reason = this.lastError || this.stderrTail.trim() || `agy exited (code=${code}, signal=${signal || 'none'})`;
      this.lastError = code === 0 ? '' : reason;
      this.failPending(new Error(reason));
      this.state = 'stopped';
      this.child = null;
    });
  }

  waitForInit(timeoutMs) {
    if (this.state === 'ready' || this.state === 'busy') return Promise.resolve();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.initWaiters = this.initWaiters.filter((w) => w.timer !== timer);
        reject(new Error(`Warm session init timeout (${timeoutMs}ms)`));
      }, timeoutMs);
      this.initWaiters.push({ resolve, reject, timer });
    });
  }

  resolveInitWaiters() {
    const waiters = this.initWaiters.splice(0);
    for (const w of waiters) {
      clearTimeout(w.timer);
      w.resolve();
    }
  }

  failPending(err) {
    const waiters = this.initWaiters.splice(0);
    for (const w of waiters) {
      clearTimeout(w.timer);
      w.reject(err);
    }
    if (this.currentTurn) {
      const turn = this.currentTurn;
      this.currentTurn = null;
      clearTimeout(turn.timer);
      turn.reject(err);
    }
  }

  handleStdout(chunk, ownerChild) {
    if (this.child !== ownerChild) return;
    this.stdoutBuffer += chunk.toString('utf8');
    let newlineIdx;
    while ((newlineIdx = this.stdoutBuffer.indexOf('\n')) !== -1) {
      const line = this.stdoutBuffer.slice(0, newlineIdx).trim();
      this.stdoutBuffer = this.stdoutBuffer.slice(newlineIdx + 1);
      if (!line) continue;

      let evt;
      try {
        evt = JSON.parse(line);
      } catch {
        continue;
      }

      if (evt.event === 'init') {
        this.conversationId = evt.conversation_id || null;
        if (evt.init?.model) this.model = evt.init.model;
        this.state = this.currentTurn ? 'busy' : 'ready';
        this.resolveInitWaiters();
      } else if (evt.event === 'result' && this.currentTurn) {
        const turn = this.currentTurn;
        this.currentTurn = null;
        clearTimeout(turn.timer);
        this.turns++;
        this.lastUsedAt = Date.now();
        this.state = 'ready';

        const res = evt.result || {};
        if (res.status === 'SUCCESS') {
          turn.resolve({
            text: String(res.response || '').trim(),
            usage: res.usage || null,
            conversationId: res.conversation_id || this.conversationId,
            turns: this.turns,
          });
        } else {
          const errMsg = res.error || `agy returned status=${res.status || 'UNKNOWN'}`;
          this.lastError = errMsg;
          turn.reject(new Error(errMsg));
        }
      }
    }
  }

  async stop() {
    const child = this.child;
    this.child = null;
    this.state = 'stopped';
    this.conversationId = null;
    this.turns = 0;
    this.failPending(new Error('Warm session restarted'));
    if (!child || child.killed) return;
    try {
      child.stdin?.end();
    } catch {}
    await new Promise((resolve) => {
      const killTimer = setTimeout(() => {
        try {
          child.kill('SIGKILL');
        } catch {}
        resolve();
      }, 1500);
      child.once('exit', () => {
        clearTimeout(killTimer);
        resolve();
      });
    });
  }

  enqueue({ prompt, model, effort, timeoutMs = DEFAULT_TIMEOUT_MS, warmSession = true }) {
    return new Promise((resolve, reject) => {
      this.queue.push({ prompt, model, effort, timeoutMs, warmSession, resolve, reject });
      this.drainQueue();
    });
  }

  async drainQueue() {
    if (this.draining) return;
    this.draining = true;
    while (this.queue.length > 0) {
      const job = this.queue.shift();
      try {
        const result = await this.executeJob(job);
        job.resolve(result);
      } catch (err) {
        job.reject(err);
      }
    }
    this.draining = false;
  }

  async executeJob({ prompt, model, effort, timeoutMs, warmSession }) {
    const targetModel = model || this.model;
    const targetEffort = effort || this.effort;
    const startedAt = Date.now();

    if (!warmSession) {
      const text = await this.runColdOnce({ prompt, model: targetModel, effort: targetEffort, timeoutMs });
      return {
        text,
        elapsedMs: Date.now() - startedAt,
        warm: false,
        turns: 1,
        model: targetModel,
        effort: targetEffort,
      };
    }

    // 热会话模式：最多尝试一次自动重建恢复
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        await this.ensureStarted({ model: targetModel, effort: targetEffort, forceRestart: attempt > 0 });
        const turnResult = await this.sendTurn(prompt, timeoutMs);
        // 达到轮次上限时在后台异步预热一个新会话，让下一轮无感秒回
        if (this.turns >= MAX_TURNS_PER_SESSION && this.queue.length === 0) {
          setTimeout(() => {
            if (!this.currentTurn && this.queue.length === 0) {
              this.ensureStarted({ model: this.model, effort: this.effort, forceRestart: true }).catch(() => {});
            }
          }, 200);
        }
        return {
          text: turnResult.text,
          elapsedMs: Date.now() - startedAt,
          warm: attempt === 0 && turnResult.turns >= 1,
          turns: turnResult.turns,
          model: this.model,
          effort: this.effort,
        };
      } catch (err) {
        this.lastError = err.message || String(err);
        await this.stop();
        if (attempt === 1) {
          // 热会话二次失败时降级单次冷调用兜底
          const fallbackText = await this.runColdOnce({ prompt, model: targetModel, effort: targetEffort, timeoutMs });
          return {
            text: fallbackText,
            elapsedMs: Date.now() - startedAt,
            warm: false,
            turns: 1,
            model: targetModel,
            effort: targetEffort,
          };
        }
      }
    }
    throw new Error('Unexpected bridge execution state');
  }

  sendTurn(prompt, timeoutMs) {
    if (!this.child || !this.child.stdin || this.child.killed) {
      return Promise.reject(new Error('Warm agy process is not running'));
    }
    this.state = 'busy';
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.currentTurn?.timer === timer) {
          this.currentTurn = null;
          reject(new Error(`agy generation timed out after ${timeoutMs}ms`));
        }
      }, timeoutMs);

      this.currentTurn = { resolve, reject, timer };
      const payload = JSON.stringify({ event: 'user', message: { content: String(prompt) } }) + '\n';
      this.child.stdin.write(payload, 'utf8', (writeErr) => {
        if (writeErr && this.currentTurn?.timer === timer) {
          this.currentTurn = null;
          clearTimeout(timer);
          reject(writeErr);
        }
      });
    });
  }

  runColdOnce({ prompt, model, effort, timeoutMs }) {
    return new Promise((resolve, reject) => {
      const args = ['--disable-slash-commands', '--output-format', 'text'];
      if (model) args.push('--model', model);
      if (effort) args.push('--effort', effort);
      const sec = Math.max(10, Math.ceil(timeoutMs / 1000));
      args.push('--print-timeout', `${sec}s`, `--print=${String(prompt)}`);

      this.execFileFn(
        this.agyBin,
        args,
        { timeout: timeoutMs + 5000, maxBuffer: 2 * 1024 * 1024, windowsHide: true },
        (err, stdout, stderr) => {
          if (err) {
            reject(new Error(stderr?.trim() || err.message || 'agy execution failed'));
            return;
          }
          resolve(String(stdout || '').trim());
        }
      );
    });
  }
}

export function createBridgeServer(options = {}) {
  const port = options.port ?? DEFAULT_PORT;
  const agyBin = options.agyBin || 'agy';
  const spawnFn = options.spawnFn || spawn;
  const execFileFn = options.execFileFn || execFile;
  const requireAuth = !options.noAuth;
  const token = requireAuth ? loadOrCreateToken(options.token || '') : '';
  const session = new WarmAgySession({
    agyBin,
    model: options.model || DEFAULT_MODEL,
    effort: options.effort || DEFAULT_EFFORT,
    spawnFn,
    execFileFn,
  });

  let modelsCache = { at: 0, list: [] };

  function fetchAgyModels(force = false) {
    if (!force && modelsCache.list.length > 0 && Date.now() - modelsCache.at < MODELS_CACHE_TTL_MS) {
      return Promise.resolve(modelsCache.list);
    }
    return new Promise((resolve, reject) => {
      execFileFn(agyBin, ['models'], { timeout: 15000, maxBuffer: 1024 * 1024, windowsHide: true }, (err, stdout, stderr) => {
        if (err) {
          reject(new Error(stderr?.trim() || err.message || 'Failed to list agy models'));
          return;
        }
        const parsed = parseModelsOutput(stdout);
        modelsCache = { at: Date.now(), list: parsed };
        resolve(parsed);
      });
    });
  }

  function sendJson(res, status, data) {
    const body = JSON.stringify(data);
    res.writeHead(status, {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    });
    res.end(body);
  }

  function readJsonBody(req, maxBytes = 256 * 1024) {
    return new Promise((resolve, reject) => {
      let total = 0;
      const chunks = [];
      req.on('data', (c) => {
        total += c.length;
        if (total > maxBytes) {
          reject(new Error('Payload too large'));
          req.destroy();
          return;
        }
        chunks.push(c);
      });
      req.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8').trim();
        if (!raw) return resolve({});
        try {
          resolve(JSON.parse(raw));
        } catch {
          reject(new Error('Invalid JSON body'));
        }
      });
      req.on('error', reject);
    });
  }

  function isAuthorized(req) {
    if (!requireAuth) return true;
    const providedBuf = Buffer.from(String(req.headers['x-orbitx-token'] || ''), 'utf8');
    const expectedBuf = Buffer.from(token, 'utf8');
    if (providedBuf.length === 0 || providedBuf.length !== expectedBuf.length) return false;
    return crypto.timingSafeEqual(providedBuf, expectedBuf);
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || '/', `http://127.0.0.1:${port}`);
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    if (!isAuthorized(req)) {
      sendJson(res, 401, { ok: false, error: 'Unauthorized: invalid or missing X-OrbitX-Token' });
      return;
    }

    try {
      if (req.method === 'GET' && url.pathname === '/health') {
        sendJson(res, 200, {
          ok: true,
          service: 'orbitx-cli-bridge',
          version: '1.0.0',
          session: session.getStatus(),
        });
        return;
      }

      if (req.method === 'GET' && url.pathname === '/models') {
        const refresh = url.searchParams.get('refresh') === '1';
        const models = await fetchAgyModels(refresh);
        sendJson(res, 200, { ok: true, models });
        return;
      }

      if (req.method === 'POST' && url.pathname === '/warmup') {
        const body = await readJsonBody(req);
        await session.ensureStarted({
          model: body.model || session.model,
          effort: body.effort || session.effort,
          forceRestart: Boolean(body.forceRestart),
        });
        sendJson(res, 200, { ok: true, session: session.getStatus() });
        return;
      }

      if (req.method === 'POST' && url.pathname === '/session/reset') {
        const body = await readJsonBody(req);
        await session.ensureStarted({
          model: body.model || session.model,
          effort: body.effort || session.effort,
          forceRestart: true,
        });
        sendJson(res, 200, { ok: true, session: session.getStatus() });
        return;
      }

      if (req.method === 'POST' && url.pathname === '/generate') {
        const body = await readJsonBody(req);
        const prompt = String(body.prompt || '').trim();
        if (!prompt) {
          sendJson(res, 400, { ok: false, error: 'Missing prompt' });
          return;
        }
        const timeoutMs = Math.min(90000, Math.max(8000, Number(body.timeoutMs) || DEFAULT_TIMEOUT_MS));
        const result = await session.enqueue({
          prompt,
          model: body.model || session.model,
          effort: body.effort || session.effort,
          timeoutMs,
          warmSession: body.warmSession !== false,
        });
        sendJson(res, 200, { ok: true, ...result });
        return;
      }

      sendJson(res, 404, { ok: false, error: 'Not found' });
    } catch (err) {
      sendJson(res, 500, { ok: false, error: err?.message || String(err) });
    }
  });

  return { server, session, token, port };
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isDirectRun) {
  const opts = parseCliArgs(process.argv.slice(2));
  const { server, session, token, port } = createBridgeServer(opts);

  server.listen(port, '127.0.0.1', () => {
    console.log('');
    console.log('======================================================');
    console.log('  OrbitX Antigravity CLI Local Bridge (Warm Session)');
    console.log('======================================================');
    console.log(`  Endpoint : http://127.0.0.1:${port}`);
    console.log(`  Token    : ${opts.noAuth ? '(auth disabled)' : token}`);
    console.log(`  Model    : ${opts.model}  |  Effort: ${opts.effort}`);
    console.log(`  Saved to : ${CONFIG_FILE}`);
    console.log('======================================================');
    console.log('');

    if (!opts.noWarmup) {
      console.log('[Bridge] Pre-warming persistent agy session...');
      session
        .ensureStarted({ model: opts.model, effort: opts.effort })
        .then(() => {
          console.log(`[Bridge] Warm session READY (model=${session.model}, effort=${session.effort}, conv=${session.conversationId})`);
        })
        .catch((err) => {
          console.error('[Bridge] Warmup warning (will retry on first request):', err.message);
        });
    }
  });

  const shutdown = async () => {
    console.log('\n[Bridge] Shutting down...');
    await session.stop();
    server.close(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
