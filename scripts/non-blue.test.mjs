import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const storeSource = readFileSync(new URL('../src/store.js', import.meta.url), 'utf8');
const bridgeSource = readFileSync(new URL('../src/bridge.js', import.meta.url), 'utf8');
const uiSource = readFileSync(new URL('../src/ui.js', import.meta.url), 'utf8');
const dayMs = 24 * 60 * 60 * 1000;
const localTime = (day, hour = 11, minute = 0) => new Date(2026, 11, day, hour, minute).getTime();
const user = (id, blue, fields = {}) => ({ id, blue, name: id, screen_name: id, followedBy: true, ...fields });

function setup(initial = {}) {
  let now = localTime(5);
  const window = {};
  const storage = { ...initial };
  const locks = new Map();
  const chrome = { storage: { local: {
    async get(key) { return { [key]: structuredClone(storage[key]) }; },
    async set(update) { Object.assign(storage, structuredClone(update)); },
  } } };
  const navigator = { locks: { request(key, write) {
    const result = (locks.get(key) || Promise.resolve()).then(write);
    locks.set(key, result.catch(() => {}));
    return result;
  } } };
  class ScanDate extends Date {
    static now() { return now; }
  }
  runInNewContext(storeSource, { window, chrome, navigator, Date: ScanDate });
  const Store = window.__orbitxStore;
  const store = new Store('jack');
  function scan(timestamp, users, options = {}) {
    now = timestamp;
    return store.commitScan(users, { endReached: true, partial: false, ...options });
  }
  return { Store, store, scan };
}

function recordFor(store, id) {
  return store.data.blueHistory[id];
}

function groupFor(store, id) {
  return store.getNonBlueGroup(store.data.nonBlue.find((item) => item.id === id));
}

test('absent badge fields are unknown while native true and false are preserved', () => {
  const window = {};
  const script = bridgeSource.replace('new OrbitXNetworkEngine();', 'window.mapUser = mapGraphqlUser;');
  runInNewContext(script, { window });
  for (const value of [true, false, null, undefined]) {
    const raw = { rest_id: '123', ...(value !== undefined ? { is_blue_verified: value } : {}) };
    assert.equal(window.mapUser(raw).blue, value ?? null);
  }
});

test('the next local day confirms duration from the first observation, and 7 elapsed days require another scan', async () => {
  const { store, scan } = setup();
  const entry = user('a', false);
  await scan(localTime(5, 23, 45), [entry]);
  assert.equal(groupFor(store, 'a'), 'watching');
  assert.equal(store.getNonBlueDuration('a'), null);
  await scan(localTime(5, 23, 55), [entry]);
  assert.equal(store.getNonBlueDuration('a'), null);
  await scan(localTime(6, 0, 5), [entry]);
  assert.equal(store.getNonBlueDuration('a'), 20 * 60 * 1000);
  assert.equal(recordFor(store, 'a').firstNoBlueAt, localTime(5, 23, 45));
  assert.equal(groupFor(store, 'a'), 'watching');
  await scan(localTime(12, 23, 44), [entry]);
  assert.equal(groupFor(store, 'a'), 'watching');
  await scan(localTime(12, 23, 45), [entry]);
  assert.equal(store.getNonBlueDuration('a'), 7 * dayMs);
  assert.equal(groupFor(store, 'a'), 'stable');
});

test('legacy rows and missing observations remain protected without resetting the recorded dates', async () => {
  const legacy = user('a', false);
  const { store, scan } = setup({ orbitx_acct_jack: { nonBlue: [legacy], lastScanAt: localTime(1) } });
  await store.load();
  assert.equal(groupFor(store, 'a'), 'unknown');
  assert.equal(store.getNonBlueDuration('a'), null);

  await scan(localTime(5), [legacy]);
  await scan(localTime(6), [user('a', null)]);
  assert.equal(groupFor(store, 'a'), 'unknown');
  assert.equal(store.getNonBlueDuration('a'), null);
  await scan(localTime(8), [legacy], { partial: true });
  assert.equal(recordFor(store, 'a').lastNoBlueAt, localTime(5));
  await scan(localTime(12), [legacy]);
  assert.equal(groupFor(store, 'a'), 'stable');
  await scan(localTime(13), [user('b', true)], { endReached: false });
  assert.equal(groupFor(store, 'a'), 'unknown');
  assert.equal(store.getNonBlueDuration('a'), 7 * dayMs);
  await scan(localTime(14), [user('b', true)]);
  assert.ok(!store.data.nonBlue.some((item) => item.id === 'a'));
  assert.equal(store.getNonBlueDuration('a'), 7 * dayMs);
});

test('profile differences keep the same account ID, and badge recovery ends the observation', async () => {
  const { store, scan } = setup();
  await scan(localTime(4), [user('a', true, {
    name: 'Previous name', screen_name: 'first', avatar: 'https://pbs.twimg.com/profile_images/1/photo_normal.jpg',
  })]);
  await scan(localTime(5), [user('a', false, {
    name: 'New name', screen_name: 'next', avatar: 'https://pbs.twimg.com/profile_images/1/photo_200x200.jpg?v=1',
  })]);
  const loss = recordFor(store, 'a');
  assert.equal(loss.lostBlue, true);
  assert.deepEqual(Array.from(loss.changes), ['name', 'handle']);
  await scan(localTime(6), [user('a', true)]);
  assert.equal(store.data.nonBlue.length, 0);
  assert.equal(store.getNonBlueDuration('a'), null);
  await scan(localTime(12), [user('a', false)]);
  assert.equal(recordFor(store, 'a').firstNoBlueAt, localTime(12));
  assert.equal(groupFor(store, 'a'), 'watching');
});

test('an account update from another tab cannot overwrite a committed observation', async () => {
  const { Store, store, scan } = setup();
  const otherTab = new Store('jack');
  await otherTab.load();
  await Promise.all([
    scan(localTime(5), [user('a', false)]),
    otherTab.saveViewsSnapshot({ items: [] }),
  ]);
  await store.load();
  assert.equal(recordFor(store, 'a').firstNoBlueAt, localTime(5));
  assert.ok(store.data.viewsSnapshot);
  const anotherAccount = new Store('other');
  await anotherAccount.load();
  assert.equal(recordFor(anotherAccount, 'a'), undefined);
});

test('duration sorting uses follow order for ties and bulk selection excludes protected rows', async () => {
  const { Store, store, scan } = setup();
  const window = { __orbitxStore: Store };
  window.top = window;
  const script = uiSource.replace('new OrbitXWorkspace().mount();', 'window.Workspace = OrbitXWorkspace;');
  runInNewContext(script, { window, URLSearchParams, location: { search: '' } });
  const panel = Object.create(window.Workspace.prototype);
  panel.store = store;
  panel.render = () => {};
  panel.state = {
    tab: 'nonBlue', nonBlueGroup: 'stable', nonBlueSort: 'longestNoBlue',
    selected: new Set(), visibleList: [],
  };

  const [a, b, c, watching] = [
    user('a', false, { followOrder: 1 }),
    user('b', false, { followOrder: 3 }),
    user('c', false, { followOrder: 2 }),
    user('d', false, { followOrder: 4 }),
  ];
  await scan(localTime(3), [a]);
  await scan(localTime(4), [a, b, c]);
  await scan(localTime(12), [a, b, c, watching]);

  const visibleIds = () => Array.from(panel.computeVisibleList(), (item) => item.id);
  assert.deepEqual(visibleIds(), ['a', 'b', 'c']);
  panel.state.nonBlueSort = 'shortestNoBlue';
  assert.deepEqual(visibleIds(), ['b', 'c', 'a']);
  panel.state.visibleList = [a, b, c, watching, user('e', null)];
  panel.toggleSelectAll(true);
  assert.deepEqual([...panel.state.selected], ['a', 'b', 'c']);
});
