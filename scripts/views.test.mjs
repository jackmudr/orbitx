import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../src/bridge.js', import.meta.url), 'utf8');
const origin = 'https://x.com';
const bundleUrl = 'https://abs.twimg.com/responsive-web/client-web/main.test.js';
const viewerId = '1234567890123456789';
const otherId = '9876543210123456789';
const createdAt = Date.parse('2026-12-02T10:00:00Z');
const postsOp = 'UserOriginalsTimeline';
const repliesOp = 'UserRepliesTimeline';
const bundle = `{queryId:"current-posts",operationName:"${postsOp}"};{queryId:"current-replies",operationName:"${repliesOp}"}`;

function entry(id, count, isReply = false) {
  return {
    tweet_results: {
      result: {
        rest_id: id,
        views: { count: String(count), state: 'EnabledWithCount' },
        legacy: {
          user_id_str: viewerId,
          created_at: new Date(createdAt).toUTCString(),
          full_text: 'Text',
          ...(isReply ? { in_reply_to_status_id_str: '100', in_reply_to_user_id_str: otherId, in_reply_to_screen_name: 'other' } : {}),
        },
      },
    },
  };
}

function timeline(entries, cursor) {
  const instructions = [{ type: 'TimelineAddEntries', entries }];
  if (cursor) instructions[0].entries.push({ cursorType: 'Bottom', value: cursor });
  return Response.json({ data: { user: { result: { timeline: { timeline: { instructions } } } } } });
}

function createBridge(respond) {
  const calls = [];
  let onCommand;
  let receive;
  const storage = new Map([
    ['orbitx_gql_userrepliestimeline', 'stale-replies'],
    ['orbitx_relay_tpl_UserRepliesTimeline', '{"qid":"old-relay","variables":{"screenName":"old"}}'],
  ]);
  const window = {
    async fetch(input) {
      const url = new URL(input, origin);
      if (url.href === bundleUrl) return new Response(bundle);
      calls.push(url);
      return respond(url);
    },
    addEventListener(type, handler) { if (type === 'message') onCommand = handler; },
    postMessage(message) { if (message.evt === 'CMD_REPLY') receive(message); },
  };
  runInNewContext(source, {
    window,
    location: { origin },
    document: { scripts: [{ src: bundleUrl }], cookie: 'ct0=test', documentElement: { lang: 'en' } },
    localStorage: { getItem: (key) => storage.get(key), setItem: (key, value) => storage.set(key, value) },
    XMLHttpRequest: class MockXMLHttpRequest {},
    URL, URLSearchParams, Request, Headers,
  });
  return {
    calls,
    scan() {
      return new Promise((resolve) => {
        receive = resolve;
        onCommand({
          source: window,
          data: {
            channel: 'ORBITX_CMD', cmd: 'FETCH_RECENT_VIEWS', reqId: 'test',
            payload: { viewerId, screenName: 'viewer', sinceMs: createdAt - 1 },
          },
        });
      });
    },
  };
}

test('profile timeline requests return both types of views and paginate with the native cursor', async () => {
  const bridge = createBridge((url) => {
    const variables = JSON.parse(url.searchParams.get('variables'));
    if (url.pathname.endsWith(postsOp)) return timeline([entry('1', 55)]);
    if (!variables.cursor) return timeline([entry('2', 12, true)], 'next');
    return timeline([entry('2', 15, true), entry('3', 19, true)]);
  });

  const result = await bridge.scan();
  assert.equal(result.ok, true);
  assert.deepEqual(JSON.parse(JSON.stringify(result.items.map(({ id, type, views }) => [id, type, views]))), [
    ['1', 'post', 55], ['3', 'reply', 19], ['2', 'reply', 15],
  ]);
  assert.equal(result.comments.summary.outboundComments, 2);
  assert.equal(result.comments.people[0].outViews, 34);
  assert.equal(bridge.calls.length, 3);
  for (const url of bridge.calls) {
    assert.equal(url.origin, origin);
    assert.equal(JSON.parse(url.searchParams.get('features')).view_counts_everywhere_api_enabled, true);
    const variables = JSON.parse(url.searchParams.get('variables'));
    assert.equal(variables.userId, viewerId);
    assert.equal(variables.count, 20);
    assert.equal(variables.screenName, undefined);
  }
  const [, firstReplies, nextReplies] = bridge.calls;
  assert.equal(firstReplies.pathname, `/i/api/graphql/current-replies/${repliesOp}`);
  assert.equal(JSON.parse(firstReplies.searchParams.get('variables')).cursor, undefined);
  assert.equal(JSON.parse(nextReplies.searchParams.get('variables')).cursor, 'next');
});

test('a missing replies query is reported without retrying it against another host', async () => {
  const bridge = createBridge((url) => url.pathname.endsWith(postsOp)
    ? timeline([entry('1', 55)])
    : new Response(null, { status: 404 }));
  const result = await bridge.scan();
  assert.equal(result.ok, true);
  assert.match(result.warning, /HTTP 404/);
  assert.equal(bridge.calls.length, 2);
});

test('a rate limit stops the scan before any reply timeline requests', async () => {
  const bridge = createBridge(() => new Response(null, { status: 429 }));
  const result = await bridge.scan();
  assert.equal(result.ok, false);
  assert.match(result.error, /HTTP 429/);
  assert.equal(bridge.calls.length, 1);
});
