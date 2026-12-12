(() => {
  const root = document.querySelector('#stats');
  const get = selector => root.querySelector(selector);
  const number = value => value.toLocaleString('ru-RU');
  const date = value => new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short', timeZone: 'Europe/Moscow' }).format(new Date(value + 'T12:00:00+03:00'));
  let data = null;
  let period = 7;
  let version = 0;

  function render() {
    if (!data) return;
    const days = data.days.slice(-period);
    const max = Math.max(1, ...days.map(d => d.views));
    const total = days.reduce((sum, d) => sum + d.views, 0);
    get('#stats-today').textContent = number(data.today);
    get('#stats-week').textContent = number(data.week);
    get('#stats-month').textContent = number(data.month);
    const chart = get('#stats-chart');
    chart.replaceChildren(...days.map(day => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'stats-bar';
      button.style.setProperty('--bar', `${day.views / max * 100}%`);
      button.setAttribute('aria-label', `${date(day.date)}: просмотры — ${number(day.views)}`);
      button.setAttribute('aria-pressed', 'false');
      button.title = `${date(day.date)} · ${number(day.views)}`;
      const select = () => {
        chart.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b === button)));
        get('#stats-detail').textContent = `${date(day.date)} · ${number(day.views)}`;
      };
      button.onmouseenter = select;
      button.onfocus = select;
      button.onclick = select;
      return button;
    }));
    get('#stats-detail').textContent = `За ${period} дней · ${number(total)}`;
    get('#stats-start').textContent = date(days[0].date);
    get('#stats-middle').textContent = date(days[Math.floor((days.length - 1) / 2)].date);
    get('#stats-end').textContent = date(days.at(-1).date);
    get('#stats-status').textContent = total ? '' : 'Просмотров за этот период пока нет. Новые появятся на графике.';
    get('#stats-status').hidden = !!total;
    get('#stats-content').hidden = false;
  }

  get('#stats-period').onclick = event => {
    const button = event.target.closest('[data-days]');
    if (!button) return;
    period = Number(button.dataset.days);
    get('#stats-period').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b === button)));
    render();
  };

  async function load(fresh = false) {
    const current = ++version;
    get('#stats-refresh').disabled = true;
    root.setAttribute('aria-busy', 'true');
    get('#stats-status').hidden = false;
    get('#stats-status').textContent = 'Загружаю статистику…';
    try {
      const response = await fetch('/api/analytics' + (fresh ? '?fresh' : ''), { cache: 'no-store' });
      if (current !== version) return;
      if (response.status === 401) { clear(); return; }
      if (!response.ok) throw new Error('load');
      const next = await response.json();
      if (current !== version) return;
      data = next;
      render();
    } catch {
      if (current === version) {
        get('#stats-status').textContent = 'Не удалось загрузить статистику. Нажмите «Обновить», чтобы попробовать ещё раз.';
        get('#stats-status').hidden = false;
        get('#stats-content').hidden = true;
        ['today', 'week', 'month'].forEach(key => { get('#stats-' + key).textContent = '—'; });
      }
    } finally {
      if (current === version) {
        root.setAttribute('aria-busy', 'false');
        get('#stats-refresh').disabled = false;
      }
    }
  }

  function clear() {
    version++;
    data = null;
    get('#stats-chart').replaceChildren();
    get('#stats-content').hidden = true;
    ['today', 'week', 'month'].forEach(key => { get('#stats-' + key).textContent = '—'; });
    root.setAttribute('aria-busy', 'false');
    get('#stats-refresh').disabled = false;
  }
  get('#stats-refresh').onclick = () => load(true);
  window.TemptAnalytics = { load, clear };
})();
