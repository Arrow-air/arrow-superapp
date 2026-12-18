// The complete Caribou PT1.5 releases Shared CAD accepts. A Git revision uses one of them: its seven
// native sections are records in that release (details.json, details-2026-12-17.json) and its three
// airframe sections are its STEP imports. While project-caribou moves to the 17 Dec baseline (Julius's
// STEP), revisions of either release open, review and rebuild; drop the 16 Dec one once nothing needs it.
// Every value is pinned: a document picks its release by its own import, never by a URL or a name.
import dec16 from './details.json' with { type: 'json' };
import dec17 from './details-2026-12-17.json' with { type: 'json' };

export type DetailKey = keyof typeof dec16;
export interface Detail {
  label: string; src: string; records: string; bytes: number; idx: string; count: number;
  preview: string; meshBytes: number; inflated: number; markers: number;
  start: number; length: number; crc: number; compressed: string;
}
export interface Release {
  /** SHA-256 and length of the complete aircraft (sa-cad-pt15-assemblies-v1). */
  hash: string;
  bytes: number;
  /** Bodies in the complete aircraft. */
  parts: number;
  details: Record<DetailKey, Detail>;
  /** The three airframe sections' STEP objects (sa-cad-pt15-public-v1) and Git sources. */
  airframe: Record<'frame' | 'mounts-and-guides' | 'landing-gear', { hash: string; bytes: number; src: string }>;
  /** The editable airframe of exactly these three sources (sa-cad-pt15-public-v1). */
  airframeCache: { hash: string; bytes: number; parts: number };
}

export const releases: Release[] = [
  {
    // project-caribou #83 (Fusion v42 revision 2, 15–16 Dec)
    hash: 'd6b85169ed3b3230012ad8705862fff5f37db8cb23ec5bb912ff138e3a4e5819',
    bytes: 98855958,
    parts: 22742,
    details: dec16,
    airframe: {
      frame: { hash: 'c5a1d0c437955ef766d64c6729257f6b61f31ecc9c8479a875f72e888a6e7286', bytes: 8373427,
        src: 'ae69890358226f229e6f0bad74a54d03234dde5981e9649f73dc29093701f11c' },
      'mounts-and-guides': { hash: '4210048d5d627e3bb41d364104cca5e2dc3ee51c03c923b5c5055fdf1bfe8106', bytes: 2883878,
        src: '0b6a72255ca5b104e1a5ddeeeed010aee750ec95b1f8c29267d7ace3610c3bd3' },
      'landing-gear': { hash: '83b2e96486040ffd8e614f7e18fb79b7eedbb3fd4af8d57b7194c065bbc40d2f', bytes: 2796169,
        src: '8ad0e7f832d3c2632974f7d7cd8238835d851a85f0ad886bf9170fd53d9fac2a' },
    },
    airframeCache: { hash: '81606ebb482f8c429a0f91a6a33cca0429c46189def4071bcdfa0206973bbed8', bytes: 8489854, parts: 173 },
  },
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
  },
];

export const releaseByHash = (hash: string) => releases.find(r => r.hash === hash);

/** Every accepted object of a section: STEP digests for the airframe, records for the native ones. */
export function sectionObjects(key: string): { hash: string; bytes: number }[] {
  const out = new Map<string, number>();
  for (const r of releases) {
    const a = (r.airframe as Record<string, { hash: string; bytes: number }>)[key];
    const d = (r.details as Record<string, Detail>)[key];
    if (a) out.set(a.hash, a.bytes);
    if (d) out.set(d.records, d.bytes);
  }
  return [...out].map(([hash, bytes]) => ({ hash, bytes }));
}

/** The release holding this native section's record, and its entry there. A record both releases
 * share (an unchanged section, the same compressed bytes in each) is read from the older one, which
 * is in storage before the newer one is uploaded. */
export function detailRelease(key: string, records: string): { release: Release; detail: Detail } | undefined {
  for (const release of releases) {
    const detail = (release.details as Record<string, Detail>)[key];
    if (detail?.records === records) return { release, detail };
  }
  return undefined;
}
