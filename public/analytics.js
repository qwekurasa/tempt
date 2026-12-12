// Открытия страниц, без cookies и идентификаторов посетителя.
(() => {
  let lastRoute;
  function track() {
    if (document.visibilityState !== 'visible' || document.prerendering) return;
    const route = location.pathname + location.hash;
    if (route === lastRoute) return;
    lastRoute = route;
    fetch('/api/analytics/view', { method: 'POST', credentials: 'same-origin', keepalive: true }).catch(() => {});
  }
  addEventListener('hashchange', track);
  document.addEventListener('visibilitychange', track);
  document.addEventListener('prerenderingchange', track);
  track();
})();
