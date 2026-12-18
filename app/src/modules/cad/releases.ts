// The complete Caribou PT1.5 releases Shared CAD accepts, oldest first. A Git revision uses one of
// them: its native sections are records in that release (details-*.json) and its three airframe
// sections are its STEP imports. The 17 Dec baseline (Julius's STEP) has ten sections. On 18 Dec
// section 10, Longshot (the Longshot test battery pack), was taken out at Julius's request (decision
// d-2f6ca): the 18 Dec release is the 17 Dec one without it, every other member byte for byte the
// same. Until project-caribou has moved, revisions of either open, review and rebuild; drop the
// 17 Dec one once nothing needs it (it stays in storage for older revisions).
// Every value is pinned: a document picks its release by its own import, never by a URL or a name.
import dec17 from './details-2026-12-17.json' with { type: 'json' };
import dec18 from './details-2026-12-18.json' with { type: 'json' };
import overview17 from './overview-2026-12-17.json' with { type: 'json' };
import overview18 from './overview-2026-12-18.json' with { type: 'json' };
import type { OverviewPin } from './OverviewMesh.ts';

/** A native section of any listed release. A release has some of them (18 Dec: no Longshot). */
export type DetailKey = keyof typeof dec17 | keyof typeof dec18;
export interface Detail {
  label: string; src: string; records: string; bytes: number; idx: string; count: number;
  start: number; length: number; crc: number; compressed: string;
}
export interface Release {
  /** SHA-256 and length of the complete aircraft (sa-cad-pt15-assemblies-v1). */
  hash: string;
  bytes: number;
  /** Bodies in the complete aircraft. */
  parts: number;
  /** Its native sections, in file order. */
  details: Partial<Record<DetailKey, Detail>>;
  /** The three airframe sections' STEP objects (sa-cad-pt15-public-v1) and Git sources. */
  airframe: Record<'frame' | 'mounts-and-guides' | 'landing-gear', { hash: string; bytes: number; src: string }>;
  /** The editable airframe of exactly these three sources (sa-cad-pt15-public-v1). */
  airframeCache: { hash: string; bytes: number; parts: number };
  /** Each section's overview layer (OverviewMesh.ts) in public/cad/pt15, by its exact source. */
  overview: Record<string, OverviewPin>;
}

export const releases: Release[] = [
  {
    // Julius's PT1.5 STEP of 17 Dec 2026 (build site state): the last import from Fusion. All six CBC
    // systems have its updated heatsink plate and heatsink (Julius, 18 Dec).
    hash: '7ff1754f8b2b0ff3c3cb8053e908b7ba4cf0998a199d453a1357c1287bc69c1d',
    bytes: 90562187,
    parts: 22678,
    details: dec17,
    airframe: {
      frame: { hash: '0f66c4162ffb75825a98ced725011976f0fee678287e9e15fbf3417a78bedb00', bytes: 12867367,
        src: '5b083ee98c8ce611654362e0e0aa6a57a41ed7d2e4447237169533fa83337fe1' },
      'mounts-and-guides': { hash: 'd5417e9ae958ee76a9bd387714f9011a82ac7bf2187b4d8424e0228a4099e7b1', bytes: 1449435,
        src: 'c29d8e9afc9c06c0cf510c22be10888caefe7ebd35da98b18fb932a6c6a77ddd' },
      'landing-gear': { hash: '71e0ce469625b860b422f488417d26b9875fea5c656154a890229025a3c54575', bytes: 7844412,
        src: '43edd06edc78bec12030cbbdb43ffa22197f572e46baa1ebd74ea287f7bf8bc9' },
    },
    airframeCache: { hash: '170429d1f8744f9c8f1b77fab3201a5c2e60aeee2f8f9e554453ec052070e9b5', bytes: 3931567, parts: 126 },
    overview: overview17,
  },
  {
    // The 17 Dec release without section 10, Longshot (Julius, 18 Dec): nine sections, each the same
    // as in the 17 Dec release; its records sit at new offsets (details-2026-12-18.json).
    hash: '59a6169727c10d079522c4421594e391924417a31eb39ac24a03e47ac6deaffa',
    bytes: 83484715,
    parts: 21822,
    details: dec18,
    airframe: {
      frame: { hash: '0f66c4162ffb75825a98ced725011976f0fee678287e9e15fbf3417a78bedb00', bytes: 12867367,
        src: '5b083ee98c8ce611654362e0e0aa6a57a41ed7d2e4447237169533fa83337fe1' },
      'mounts-and-guides': { hash: 'd5417e9ae958ee76a9bd387714f9011a82ac7bf2187b4d8424e0228a4099e7b1', bytes: 1449435,
        src: 'c29d8e9afc9c06c0cf510c22be10888caefe7ebd35da98b18fb932a6c6a77ddd' },
      'landing-gear': { hash: '71e0ce469625b860b422f488417d26b9875fea5c656154a890229025a3c54575', bytes: 7844412,
        src: '43edd06edc78bec12030cbbdb43ffa22197f572e46baa1ebd74ea287f7bf8bc9' },
    },
    airframeCache: { hash: '170429d1f8744f9c8f1b77fab3201a5c2e60aeee2f8f9e554453ec052070e9b5', bytes: 3931567, parts: 126 },
    overview: overview18,
  },
];

const AIRFRAME = ['frame', 'mounts-and-guides', 'landing-gear'] as const;
/** A release's sections: the three airframe ones, then its native ones, as the file places them. */
export const releaseSections = (r: Release): string[] => [...AIRFRAME, ...Object.keys(r.details)];
/** Every native section some listed release has, each once, in file order (Longshot last). */
export const nativeKeys = [...new Set(releases.flatMap(r => Object.keys(r.details)))] as DetailKey[];
/** A native section's entry in the newest release that has it: its label and published layer. */
export const anyDetail = (key: DetailKey): Detail | undefined =>
  releases.map(r => r.details[key]).filter(d => d !== undefined).at(-1);

export const releaseByHash = (hash: string) => releases.find(r => r.hash === hash);

/** Every accepted object of a section: STEP digests for the airframe, records for the native ones. */
export function sectionObjects(key: string): { hash: string; bytes: number }[] {
  const out = new Map<string, number>();
  for (const r of releases) {
    const a = (r.airframe as Record<string, { hash: string; bytes: number }>)[key];
    const d = (r.details as Record<string, Detail | undefined>)[key];
    if (a) out.set(a.hash, a.bytes);
    if (d) out.set(d.records, d.bytes);
  }
  return [...out].map(([hash, bytes]) => ({ hash, bytes }));
}

/** The release holding this native section's record, and its entry there. A record two releases
 * share (an unchanged section, the same compressed bytes in each) is read from the older one, which
 * is in storage before the newer one is uploaded. */
export function detailRelease(key: string, records: string): { release: Release; detail: Detail } | undefined {
  for (const release of releases) {
    const detail = (release.details as Record<string, Detail | undefined>)[key];
    if (detail?.records === records) return { release, detail };
  }
  return undefined;
}
