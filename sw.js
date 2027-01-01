const APP_VERSION = 'v8.3.0';
const CACHE_NAME = 'hancidian-v8.3.0';
const DICT_INDEX_CACHE = 'hancidian-dict-index-v8.3.0';
const CONTENT_CACHE = 'hancidian-content-v8.3.0';
const VOCAB_IMAGE_CACHE = 'hancidian-vocab-images-v8.2';
const ETYMOLOGY_CACHE = 'hancidian-etymology-v8.3';
const DICT_SHARDS_CACHE = 'alibaba-hanzii-shards-v2';
const PRESERVED_CACHES = new Set([
  CACHE_NAME,
  DICT_INDEX_CACHE,
  CONTENT_CACHE,
  VOCAB_IMAGE_CACHE,
  ETYMOLOGY_CACHE,
  DICT_SHARDS_CACHE,
  'hancidian-tts-v7',
  'alibaba-hanzii-dict-v2.0.0',
]);

const SHELL_ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './assets/icon.svg',
  './assets/bg_tet_2027_dark.svg',
  './assets/bg_tet_2027_light.svg',
  './src/styles.css',
  './src/styles_v3.css',
  './src/styles_v4_hancidian.css',
  './src/styles_v6_tet2027.css',
  './src/styles_v7.css',
  './src/styles_v8.css',
  './src/app.js',
  './src/core/runtime_config.js',
  './src/core/vocab_schema.js',
  './src/core/srs_engine.js',
  './src/core/gemini_guard.js',
  './src/core/v3_contracts.js',
  './src/core/van_phong_tu_nhien.js',
  './src/core/hsk_curriculum_matrix.js',
  './src/services/cloud_sync.js',
  './src/services/gemini_client.js',
  './src/services/speech_engine.js',
  './src/services/auto_translate_engine.js',
  './src/services/writing_board.js',
  './src/services/dict_engine.js',
  './src/services/sense_example_engine.js',
  './src/services/grammar_realism_engine.js',
  './src/services/etymology_engine.js',
  './src/services/display_prefs.js',
  './src/services/word_studio_engine.js',
  './src/services/procedural_exercise_engine.js',
  './src/services/hsk3_exam_engine.js',
  './src/services/hsk_audio_engine.js',
  './src/services/hsk_exam_translator.js',
  './src/services/pronunciation_dsp.js',
  './src/services/traffic_guard.js',
  './src/services/web_image_loader.js',
  './src/services/homework_ai.js',
  './src/services/reminder_streak.js',
  './src/ui/display_toolbar.js',
  './src/ui/visual_card_ui.js',
  './src/ui/syn_ant_ui.js',
  './src/ui/word_practice_v3_ui.js',
  './src/ui/hsk_exam_studio_ui.js',
  './src/ui/study_topics_1600_ui.js',
  './src/ui/notebook_studio_ui.js',
  './src/ui/pronunciation_studio_ui.js',
  './src/ui/gmail_sync_modal.js',
  './src/ui/vanphong_badge_ui.js',
  './src/ui/v8_lexicon_browser_ui.js',
  './src/ui/history_etymology_ui.js',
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
          .filter((k) => !PRESERVED_CACHES.has(k))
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

  // Cloudflare R2 ancient script fonts & SVG rubbing packs (/api/script-font/, /api/etymology/svg-pack/): immutable cache-first
  if (
    url.pathname.includes('/api/script-font/') ||
    url.pathname.includes('/api/etymology/svg-pack/')
  ) {
    event.respondWith(
      caches.open(ETYMOLOGY_CACHE).then((cache) =>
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

  // Cloudflare R2 100% WebP vocabulary images (/api/vocab-image): cache-first for instant repeat & offline display
  if (
    url.pathname.includes('/api/vocab-image') &&
    !url.pathname.includes('/api/vocab-image/stats')
  ) {
    event.respondWith(
      caches.open(VOCAB_IMAGE_CACHE).then((cache) =>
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

  // Never cache version.json, live Cloudflare Worker APIs, Google APIs, or external image search APIs
  if (
    url.pathname.endsWith('/version.json') ||
    url.pathname.includes('/api/notebook/vault') ||
    url.pathname.includes('/api/traffic/') ||
    url.pathname.includes('/api/tts') ||
    url.pathname.includes('/api/translate') ||
    url.pathname.includes('/api/image-search') ||
    url.pathname.includes('/api/image-proxy') ||
    url.hostname.includes('workers.dev') ||
    url.hostname.includes('googleapis.com') ||
    url.hostname.includes('script.google.com') ||
    url.hostname.includes('wikipedia.org') ||
    url.hostname.includes('wikimedia.org') ||
    url.hostname.includes('wikidata.org') ||
    url.hostname.includes('openverse.org')
  ) {
    event.respondWith(fetch(req));
    return;
  }

  // Dictionary meta.json: network-first so new index/version metadata arrives immediately
  if (url.origin === self.location.origin && url.pathname.endsWith('/data/dict/meta.json')) {
    event.respondWith(
      fetch(req)
        .then((resp) => {
          if (resp && resp.status === 200) {
            const clone = resp.clone();
            caches.open(DICT_INDEX_CACHE).then((c) => c.put(req, clone)).catch(() => {});
          }
          return resp;
        })
        .catch(() => caches.match(req))
    );
    return;
  }

  // Dictionary shards (32 immutable files): cache-first in preserved shards cache
  if (url.origin === self.location.origin && url.pathname.includes('/data/dict/shards/')) {
    event.respondWith(
      caches.open(DICT_SHARDS_CACHE).then((cache) =>
        cache.match(req).then((cached) => {
          if (cached) return cached;
          return caches.match(req).then((legacyCached) => {
            if (legacyCached) return legacyCached;
            return fetch(req).then((resp) => {
              if (resp && resp.status === 200) {
                cache.put(req, resp.clone()).catch(() => {});
              }
              return resp;
            });
          });
        })
      )
    );
    return;
  }

  // Dictionary indices, v8 mega lexicon JSONs, s2t_map & hsk3_levels: versioned index cache-first
  if (
    url.origin === self.location.origin &&
    (url.pathname.includes('/data/dict/') || url.pathname.includes('/data/dict_v8/'))
  ) {
    event.respondWith(
      caches.open(DICT_INDEX_CACHE).then((cache) =>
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

  // Study Topics (1,600), HSK 3.0 Exam Corpora (Listening + Reading/Writing) & HSK Audio MP3s: lazy versioned content cache-first
  if (
    url.origin === self.location.origin &&
    (url.pathname.includes('/data/study/') ||
      url.pathname.includes('/data/exams/') ||
      url.pathname.includes('/assets/audio/'))
  ) {
    event.respondWith(
      caches.open(CONTENT_CACHE).then((cache) =>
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
