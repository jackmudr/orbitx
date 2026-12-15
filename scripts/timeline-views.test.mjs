import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../src/bridge.js', import.meta.url), 'utf8');
const origin = 'https://x.com';

test('the bridge collects real view counts from native feeds and replays early responses without new requests', async () => {
  const events = [];
  const network = [];
  let onMessage;
  const payload = {
    data: {
      timeline: [
        { rest_id: '101', views: { count: '2100', state: 'EnabledWithCount' } },
        { rest_id: '102', views: { state: 'Enabled' } },
        { rest_id: '103', views: { count: '0' } },
        { tweet: { rest_id: '104' }, ext_views: { count: '12' } },
        { rest_id: '105', legacy: { view_count: '51' } },
        { rest_id: '106', views: { count: '-1' } },
      ],
    },
  };
  const listeners = new WeakMap();
  class XHR {
    open(_method, url) { listeners.set(this, { url }); }
    addEventListener(type, callback) { listeners.get(this)[type] = callback; }
    send() {
      const { url, load } = listeners.get(this);
      network.push(url);
      this.responseType = 'json';
      this.status = 200;
      this.response = { data: { tweet: { rest_id: '107', views: { count: '7' } } } };
      load?.();
    }
  }
  const window = {
    async fetch(url) {
      network.push(url);
      return Response.json(payload);
    },
    addEventListener(type, callback) { if (type === 'message') onMessage = callback; },
    postMessage(message) {
      if (message.evt === 'TIMELINE_VIEWS') events.push(new Map(message.entries));
    },
    __INITIAL_STATE__: { entities: { tweets: { entities: { '108': { id_str: '108', view_count: '43' } } } } },
  };
  runInNewContext(source, {
    window, XMLHttpRequest: XHR, URL, Request, Headers, location: { origin },
  });
  const sent = `${origin}/i/api/graphql/hash/HomeLatestTimeline?variables=example`;
  const response = await window.fetch(sent);
  assert.deepEqual(await response.json(), payload);
  const detail = `${origin}/i/api/graphql/hash/TweetDetail`;
  const xhr = new XHR();
  xhr.open('GET', detail);
  xhr.send();
  await new Promise((resolve) => setImmediate(resolve));

  const captured = events.find((event) => event.has('101'));
  assert.equal(captured.get('101'), 2100);
  assert.equal(captured.has('102'), false);
  assert.equal(captured.get('103'), 0);
  assert.equal(captured.get('104'), 12);
  assert.equal(captured.get('105'), 51);
  assert.equal(captured.has('106'), false);
  assert.ok(events.some((event) => event.get('107') === 7));

  onMessage({ source: window, data: { channel: 'ORBITX_CMD', cmd: 'GET_TIMELINE_VIEWS' } });
  const replay = events.at(-1);
  assert.equal(replay.get('101'), 2100);
  assert.equal(replay.get('107'), 7);
  assert.equal(replay.get('108'), 43);
  assert.deepEqual(network, [sent, detail]);
});
