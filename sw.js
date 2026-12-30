const CACHE_NAME = 'alibaba-hanzii-gemini-v2.0.0';
const DICT_CACHE_NAME = 'alibaba-hanzii-dict-v2.0.0';

const SHELL_ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './assets/icon.svg',
  './src/styles.css',
  './src/app.js',
  './src/core/vocab_schema.js',
  './src/core/srs_engine.js',
  './src/core/gemini_guard.js',
  './src/services/cloud_sync.js',
  './src/services/gemini_client.js',
  './src/services/speech_engine.js',
  './src/services/writing_board.js',
  './src/services/dict_engine.js',
  './src/services/word_studio_engine.js',
  './src/services/homework_ai.js',
  './src/services/reminder_streak.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_ASSETS)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k !== CACHE_NAME && k !== DICT_CACHE_NAME)
          .map((k) => caches.delete(k))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Never cache version.json or live Google APIs
  if (
    url.pathname.endsWith('/version.json') ||
    url.hostname.includes('googleapis.com') ||
    url.hostname.includes('script.google.com')
  ) {
    event.respondWith(fetch(req));
    return;
  }

  // Dictionary shards & index: cache-first for instant offline lookups after first visit
  if (url.origin === self.location.origin && url.pathname.includes('/data/dict/')) {
    event.respondWith(
      caches.open(DICT_CACHE_NAME).then((cache) =>
        cache.match(req).then((cached) => {
          if (cached) return cached;
          return fetch(req).then((resp) => {
            if (resp && resp.status === 200) {
              cache.put(req, resp.clone()).catch(() => {});
            }
            return resp;
          });
        })
      )
    );
    return;
  }

  // App shell: network-first with cache fallback so UI updates arrive immediately
  event.respondWith(
    fetch(req)
      .then((resp) => {
        if (resp && resp.status === 200 && url.origin === self.location.origin) {
          const clone = resp.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, clone)).catch(() => {});
        }
        return resp;
      })
      .catch(() => caches.match(req))
  );
});
