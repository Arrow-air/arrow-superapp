export interface ModelCache { section: string; cache: string; bytes: number; bodies: number }
export interface ModelCacheList { solidcraft: string; image: string; engine: string; caches: Record<string, ModelCache> }
export const MAX_CACHE_BYTES: number;
export const CACHE_SECTIONS: string[];
export function cacheProblems(list: unknown, pin?: { version: string; web: { digest: string } }): string[];
export function cacheFor(list: { caches: Record<string, ModelCache> }, section: string, source: string): ModelCache | undefined;
export function bridgeLine(list: ModelCacheList): string;
