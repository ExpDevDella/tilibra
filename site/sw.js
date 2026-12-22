// O GitHub Pages não deixa configurar cabeçalhos. Este service worker acrescenta os dois que
// liberam o uso de vários núcleos do processador, o que deixa a transcrição bem mais rápida.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  const { request } = e;
  if (new URL(request.url).origin !== self.location.origin) return;
  if (request.cache === 'only-if-cached' && request.mode !== 'same-origin') return;
  e.respondWith((async () => {
    // Sempre confere se há versão nova: página de uma versão com app.js de outra dá defeito.
    const r = await fetch(request, { cache: 'no-cache' });
    if (r.type === 'opaqueredirect' || !r.status) return r;
    const h = new Headers(r.headers);
    h.set('Cross-Origin-Opener-Policy', 'same-origin');
    h.set('Cross-Origin-Embedder-Policy', 'credentialless');
    return new Response([204, 304].includes(r.status) ? null : r.body, { status: r.status, statusText: r.statusText, headers: h });
  })());
});
