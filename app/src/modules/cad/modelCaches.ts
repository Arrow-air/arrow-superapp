// Native sections open from their model cache when there is one (decision d-2ee9b,
// scripts/cad/model-caches.mjs). The app names the section's source hash, never a URL; the editor
// checks its own build and the cache's bytes, and says 'No model cache.' (or, an older editor,
// anything else) when it can't, before anything changes. Then the section opens as it always has,
// from the file this app makes.
import list from '../../../scripts/cad/model-caches.json' with { type: 'json' };
import { cacheFor, type ModelCacheList } from '../../../scripts/cad/model-caches.mjs';
import type { Request } from './editorEngine';

async function sha256(text: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}

/** The source hash to name when this exact section text has a cache, else ''. */
export async function cachedSource(section: string, text: string, caches: ModelCacheList = list): Promise<string> {
  if (!globalThis.crypto?.subtle || !Object.keys(caches.caches).length) return '';
  const source = await sha256(text);
  return cacheFor(caches, section, source) ? source : '';
}

/** Open a native section: from its cache if the editor can, otherwise from `file()` as before. */
export async function openNative(request: Request, section: string, text: string, file: () => Promise<Blob>,
  onLoading?: (text: string) => void, caches: ModelCacheList = list) {
  const cached = await cachedSource(section, text, caches);
  if (cached) {
    try { return await request('native', { section, cached }, onLoading); }
    catch { /* No usable cache in this editor: the plain file below. */ }
  }
  return request('native', { section, file: await file() }, onLoading);
}
