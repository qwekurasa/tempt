const crypto = require('crypto');

const DAY = 864e5;
const PREFIX = 'analytics/views/';
// Все дни считаются по Москве, независимо от часового пояса инстанса Vercel.
const dayKey = at => new Date(at + 3 * 36e5).toISOString().slice(0, 10);

function createAnalytics({ put, list, persistent, now = Date.now }) {
  const memory = new Map();
  let cached = null;
  let pending = null;
  let revision = 0;

  async function record() {
    const date = dayKey(now());
    if (persistent()) {
      // Отдельная неизменяемая запись: одновременные инстансы не затирают счётчик.
      // Никаких IP, URL, cookies или идентификаторов посетителя в хранилище.
      await put(`${PREFIX}${date}/${crypto.randomUUID()}.json`, '{}', {
        access: 'public', addRandomSuffix: false, contentType: 'application/json',
      });
    } else {
      memory.set(date, (memory.get(date) || 0) + 1);
      for (const key of memory.keys()) if (key < dayKey(now() - 31 * DAY)) memory.delete(key);
    }
    cached = null;
    revision++;
  }

  async function read() {
    const at = now();
    const days = Array.from({ length: 30 }, (_, i) => ({ date: dayKey(at - (29 - i) * DAY), views: 0 }));
    const byDate = new Map(days.map(d => [d.date, d]));
    if (persistent()) {
      // Читаем только месяцы, попавшие в последние 30 дней; учитываем все страницы list().
      const months = [...new Set(days.map(d => d.date.slice(0, 7)))];
      await Promise.all(months.map(async month => {
        let cursor;
        do {
          const page = await list({ prefix: `${PREFIX}${month}-`, limit: 1000, ...(cursor ? { cursor } : {}) });
          for (const blob of page.blobs) {
            const date = blob.pathname.slice(PREFIX.length, PREFIX.length + 10);
            const day = byDate.get(date);
            if (day && /^analytics\/views\/\d{4}-\d{2}-\d{2}\/[\da-f-]+\.json$/.test(blob.pathname)) day.views++;
          }
          if (page.hasMore && !page.cursor) throw new Error('analytics: missing list cursor');
          cursor = page.hasMore ? page.cursor : undefined;
        } while (cursor);
      }));
    } else {
      for (const day of days) day.views = memory.get(day.date) || 0;
    }
    const sum = rows => rows.reduce((total, d) => total + d.views, 0);
    return { days, today: days.at(-1).views, week: sum(days.slice(-7)), month: sum(days), timezone: 'Europe/Moscow', updatedAt: new Date(at).toISOString() };
  }

  async function summary(fresh = false) {
    const date = dayKey(now());
    if (!fresh && cached && cached.date === date && now() - cached.at < 60e3) return cached.value;
    if (pending) return pending;
    const readingRevision = revision;
    pending = read().then(value => {
      if (revision === readingRevision) cached = { date, at: now(), value };
      return value;
    }).finally(() => { pending = null; });
    return pending;
  }

  return { record, summary };
}

module.exports = { createAnalytics, dayKey };
