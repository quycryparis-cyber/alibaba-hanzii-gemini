/**
 * Tier 1 (0-Token) — HanCidian v7.0.0 Runtime Configuration & Endpoint Resolver
 * Pure ES Module · 0 external dependencies · Browser & Node.js compatible.
 *
 * Centralizes the live Cloudflare Edge Worker URL (`hancidian-edge.quycryparis.workers.dev`),
 * R2-backed Neural TTS endpoint (`/api/tts`), multi-source Web Image resolver (`/api/image-search`,
 * `/api/image-proxy`), batched Translator (`/api/translate`), and Cache API constants.
 */

export const APP_VERSION_TARGET = 'v7.0.0';

export const DEFAULT_CLOUDFLARE_WORKER_URL = 'https://hancidian-edge.quycryparis.workers.dev';

export const DEFAULT_CLOUD_BRIDGE_URL =
  'https://script.google.com/macros/s/AKfycby8-lUc3ACveAuTkNnhv1ONQob58cN-wDY9bv067m-Ud7Y-LqhFKGRcdOjsq1nfM1W0PA/exec';

export const TTS_CACHE_STORAGE_NAME = 'hancidian-tts-v7';
export const TTS_MAX_ACTIVE_BLOB_URLS = 40;

export const CUSTOM_NOTEBOOKS_STORAGE_KEY = 'hancidian_custom_notebooks_v7';
export const PENDING_SYNC_QUEUE_STORAGE_KEY = 'hancidian_pending_sync_v7';
export const USER_SYNC_KEY_STORAGE_KEY = 'hancidian_sync_key_v7';

function normalizeBaseUrl(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return '';
  if (!/^https?:\/\//i.test(s)) return '';
  return s.replace(/\/+$/, '');
}

/**
 * Pure resolver for the effective Cloudflare Worker base URL.
 * Priority: explicit override -> configured user URL -> built-in default Worker URL
 * (disabled only when explicit `disableDefault: true` is passed for isolated offline tests).
 */
export function resolveEffectiveWorkerUrl(opts = {}) {
  const explicit = normalizeBaseUrl(opts?.workerUrl ?? opts?.ttsProxyUrl);
  if (explicit) {
    return explicit.replace(/\/api\/(?:tts|translate|image-search|image-proxy|vocab-image|notebook\/vault|traffic\/.*)$/i, '');
  }
  if (opts?.disableDefault) return '';
  return DEFAULT_CLOUDFLARE_WORKER_URL;
}

/**
 * Pure resolver for `/api/tts` endpoint (handles both base worker URLs and full `/api/tts` URLs).
 */
export function resolveEffectiveTtsProxyUrl(rawProxyUrl = '', opts = {}) {
  const clean = normalizeBaseUrl(rawProxyUrl);
  if (clean) {
    if (/\/api\/tts(?:\?|$)/i.test(clean)) return clean;
    const base = clean.replace(/\/api\/(?:translate|image-search|image-proxy|vocab-image|notebook\/vault|traffic\/.*)$/i, '');
    return `${base}/api/tts`;
  }
  if (opts?.disableDefault) return '';
  return `${DEFAULT_CLOUDFLARE_WORKER_URL}/api/tts`;
}

export function resolveEffectiveTranslateUrl(rawWorkerUrl = '', opts = {}) {
  const base = resolveEffectiveWorkerUrl({ workerUrl: rawWorkerUrl, disableDefault: opts?.disableDefault });
  return base ? `${base}/api/translate` : '';
}

export function resolveEffectiveImageSearchUrl(rawWorkerUrl = '', opts = {}) {
  const base = resolveEffectiveWorkerUrl({ workerUrl: rawWorkerUrl, disableDefault: opts?.disableDefault });
  return base ? `${base}/api/image-search` : '';
}

export function resolveEffectiveImageProxyUrl(rawWorkerUrl = '', opts = {}) {
  const base = resolveEffectiveWorkerUrl({ workerUrl: rawWorkerUrl, disableDefault: opts?.disableDefault });
  return base ? `${base}/api/image-proxy` : '';
}

/**
 * Pure resolver for Cloudflare R2 Secret-Path Compressed User Notebook Vault (`/api/notebook/vault`).
 */
export function resolveEffectiveNotebookVaultUrl(rawWorkerUrl = '', opts = {}) {
  const base = resolveEffectiveWorkerUrl({ workerUrl: rawWorkerUrl, disableDefault: opts?.disableDefault });
  return base ? `${base}/api/notebook/vault` : '';
}

/**
 * Pure resolver for Cloudflare R2 100% WebP vocabulary image endpoint (`/api/vocab-image`).
 * Serves crisp 320x200 `image/webp` for all 78,333 words (base 72k + 5,808 idioms + 2,034 colloquial 2027).
 */
export function resolveEffectiveVocabImageUrl(word, workerUrl = '', simplified = '') {
  const w = String(word ?? '').trim();
  if (!w) return '';
  const opts =
    workerUrl && typeof workerUrl === 'object'
      ? workerUrl
      : { workerUrl: String(workerUrl ?? '') };
  const base = resolveEffectiveWorkerUrl(opts);
  if (!base) return '';
  const simp = String(simplified ?? '').trim();
  const extra = simp && simp !== w ? `&s=${encodeURIComponent(simp)}` : '';
  return `${base}/api/vocab-image?w=${encodeURIComponent(w)}${extra}`;
}
