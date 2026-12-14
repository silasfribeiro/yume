// Service worker: deixa o app abrir sem internet e instalar na tela de início.
// Busca sempre a versão mais nova; sem conexão, usa a cópia guardada.
const CACHE = 'yume-v23';
const ARQUIVOS = ['./', 'index.html', 'style.css', 'config.js', 'app.js', 'db.js', 'localdb.js', 'drive.js', 'backup.js', 'ui.js',
  'pg-inicio.js', 'pg-produtos.js', 'pg-movimentar.js', 'pg-vendas.js', 'pg-caixa.js', 'pg-box.js', 'pg-eventos.js', 'pg-config.js',
  'relatorio.js', 'combos.js', 'pg-combos.js', 'pg-despesas.js', 'pg-produzir.js', 'planejamento.js', 'pg-cadastros.js', 'pg-lixeira.js', 'pg-encomendas.js', 'resumo.js', 'qr.js', 'guia.js', 'pg-etiquetas.js', 'lib/qrcode.js', 'lib/jsQR.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', e => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ARQUIVOS)).catch(() => {}));
});
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(
    fetch(e.request, { cache: 'no-cache' }).then(r => {
      const copia = r.clone();
      caches.open(CACHE).then(c => c.put(e.request, copia));
      return r;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('index.html')))
  );
});
