const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createAnalytics, dayKey } = require('../analytics');
const vm = require('node:vm');
const fs = require('node:fs');

const event = date => ({ pathname: `analytics/views/${date}/aabb-1234.json` });

test('московская полночь, переход месяца и года', () => {
  assert.equal(dayKey(Date.parse('2026-12-31T20:59:59Z')), '2026-12-31');
  assert.equal(dayKey(Date.parse('2026-12-31T21:00:00Z')), '2027-01-01');
});

test('пустая история: ровно 30 дней и нулевые значения', async () => {
  const analytics = createAnalytics({ persistent: () => false, now: () => Date.parse('2026-12-12T12:00:00Z') });
  const result = await analytics.summary();
  assert.equal(result.days.length, 30);
  assert.equal(result.days[0].date, '2026-11-13');
  assert.equal(result.days.at(-1).date, '2026-12-12');
  assert.equal(result.month, 0);
  assert.equal(result.week, 0);
  assert.equal(result.today, 0);
});

test('недельные и месячные границы включают сегодняшний день', async () => {
  let at = Date.parse('2026-11-12T12:00:00Z');
  const analytics = createAnalytics({ persistent: () => false, now: () => at });
  for (const [date, count] of [['2026-11-12', 9], ['2026-11-13', 4], ['2026-12-05', 3], ['2026-12-06', 2], ['2026-12-12', 1]]) {
    at = Date.parse(`${date}T12:00:00Z`);
    for (let i = 0; i < count; i++) await analytics.record();
  }
  const result = await analytics.summary();
  assert.equal(result.month, 10);
  assert.equal(result.week, 3);
  assert.equal(result.today, 1);
});

test('параллельные инстансы пишут разные события без данных посетителя', async () => {
  const writes = [];
  const options = { persistent: () => true, now: () => Date.parse('2026-12-12T12:00:00Z'), put: async (...args) => { writes.push(args); } };
  const a = createAnalytics(options), b = createAnalytics(options);
  await Promise.all(Array.from({ length: 60 }, (_, i) => (i % 2 ? a : b).record()));
  assert.equal(new Set(writes.map(args => args[0])).size, 60);
  assert.ok(writes.every(([name, body]) => name.startsWith('analytics/views/2026-12-12/') && body === '{}'));
});

test('хранилище: пагинация, оба месяца, фильтрация посторонних записей и перезапуск', async () => {
  const calls = [];
  const options = {
    persistent: () => true, now: () => Date.parse('2026-12-12T12:00:00Z'),
    list: async ({ prefix, cursor }) => {
      calls.push({ prefix, cursor });
      if (prefix.endsWith('11-')) return { blobs: [event('2026-11-12'), event('2026-11-13')], hasMore: false };
      return cursor ? { blobs: [event('2026-12-12'), { pathname: 'analytics/views/2026-12-12/other.txt' }], hasMore: false }
        : { blobs: [event('2026-12-06')], hasMore: true, cursor: 'next-page' };
    },
  };
  for (const instance of [createAnalytics(options), createAnalytics(options)]) {
    const result = await instance.summary();
    assert.equal(result.today, 1);
    assert.equal(result.week, 2);
    assert.equal(result.month, 3);
  }
  assert.equal(calls.length, 6);
  assert.ok(calls.some(c => c.cursor === 'next-page'));
});

test('кэш обновляется по запросу и при наступлении нового дня', async () => {
  let at = Date.parse('2026-12-12T20:59:50Z');
  let count = 0;
  const analytics = createAnalytics({ persistent: () => true, now: () => at, list: async () => { count++; return { blobs: [], hasMore: false }; } });
  await analytics.summary();
  const first = count;
  await analytics.summary();
  assert.equal(count, first);
  await analytics.summary(true);
  assert.ok(count > first);
  const second = count;
  at += 20e3;
  assert.equal((await analytics.summary()).days.at(-1).date, '2026-12-13');
  assert.ok(count > second);
});

test('ошибка хранилища не превращается в нулевую статистику', async () => {
  const analytics = createAnalytics({ persistent: () => true, put: async () => { throw new Error('offline'); }, list: async () => { throw new Error('offline'); } });
  await assert.rejects(analytics.record(), /offline/);
  await assert.rejects(analytics.summary(), /offline/);
  await assert.rejects(analytics.summary(), /offline/);
});

test('клиент считает открытие и смену страницы, пропускает повторы и скрытую вкладку', () => {
  const events = {}, calls = [];
  const document = { visibilityState: 'hidden', addEventListener: (name, fn) => { events[name] = fn; } };
  const location = { pathname: '/', hash: '#/' };
  vm.runInNewContext(fs.readFileSync(require.resolve('../public/analytics.js'), 'utf8'), {
    document, location, addEventListener: (name, fn) => { events[name] = fn; },
    fetch: (...args) => { calls.push(args); return Promise.resolve(); },
  });
  assert.equal(calls.length, 0);
  document.visibilityState = 'visible';
  events.visibilitychange();
  events.visibilitychange();
  assert.equal(calls.length, 1);
  location.hash = '#/p/test';
  events.hashchange();
  assert.equal(calls.length, 2);
  assert.equal(calls[0][0], '/api/analytics/view');
  assert.equal(calls[0][1].body, undefined);
});

test('блок админки: 7/30 дней, выбор столбца, ошибка, повторная загрузка и очистка', async () => {
  class Element {
    constructor() { this.children = []; this.attributes = {}; this.style = { setProperty() {} }; }
    setAttribute(name, value) { this.attributes[name] = value; }
    replaceChildren(...children) { this.children = children; }
    querySelectorAll() { return this.children; }
  }
  const nodes = new Map();
  const get = name => { if (!nodes.has(name)) nodes.set(name, new Element()); return nodes.get(name); };
  const root = get('#stats');
  root.querySelector = get;
  const periods = [7, 30].map(days => Object.assign(new Element(), { dataset: { days } }));
  get('#stats-period').children = periods;
  let fail = false;
  const data = await createAnalytics({ persistent: () => false }).summary();
  const window = {};
  vm.runInNewContext(fs.readFileSync(require.resolve('../public/admin-analytics.js'), 'utf8'), {
    document: { querySelector: () => root, createElement: () => new Element() }, window, Intl, Date,
    fetch: async () => ({ status: fail ? 503 : 200, ok: !fail, json: async () => data }),
  });
  await window.TemptAnalytics.load();
  assert.equal(get('#stats-today').textContent, '0');
  assert.equal(get('#stats-chart').children.length, 7);
  assert.equal(get('#stats-content').hidden, false);
  get('#stats-period').onclick({ target: { closest: () => periods[1] } });
  assert.equal(get('#stats-chart').children.length, 30);
  get('#stats-chart').children[0].onclick();
  assert.match(get('#stats-detail').textContent, /· 0/);
  fail = true;
  await window.TemptAnalytics.load(true);
  assert.equal(get('#stats-content').hidden, true);
  assert.match(get('#stats-status').textContent, /Не удалось/);
  fail = false;
  await window.TemptAnalytics.load(true);
  assert.equal(get('#stats-chart').children.length, 30);
  window.TemptAnalytics.clear();
  assert.equal(get('#stats-chart').children.length, 0);
  assert.equal(get('#stats-month').textContent, '—');
});
