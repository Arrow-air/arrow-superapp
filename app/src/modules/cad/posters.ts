// Still pictures of published Caribou revisions, shown while the 3D view loads.
// A picture is used only when every section in the view hashes to exactly the
// source texts it was made from (the same SHA-256 values QuickMesh pins), so it
// can never show a different model. Make one with scripts/cad/poster.mjs, which
// renders the published display meshes with the real viewer (CompareScene).
export interface Poster {
  sources: Record<string, string>;
  bodies: number;
  url: string;
  digest: string;
}

export const posters: Poster[] = [
  // project-caribou 5aae00fa: frame and mounts
  {
    sources: {
      frame: 'ae69890358226f229e6f0bad74a54d03234dde5981e9649f73dc29093701f11c',
      'mounts-and-guides': '0b6a72255ca5b104e1a5ddeeeed010aee750ec95b1f8c29267d7ace3610c3bd3',
    },
    bodies: 83,
    url: new URL('./posters/caribou-pt15-83.webp', import.meta.url).href,
    digest: '23b665835522e7c3fa18bf74c6782eb7c3d414c4d90796a8d103ab52ed1edfbd',
  },
  // project-caribou #79 (ff2956b2): frame, mounts and landing gear
  {
    sources: {
      frame: 'ae69890358226f229e6f0bad74a54d03234dde5981e9649f73dc29093701f11c',
      'mounts-and-guides': '0b6a72255ca5b104e1a5ddeeeed010aee750ec95b1f8c29267d7ace3610c3bd3',
      'landing-gear': '8ad0e7f832d3c2632974f7d7cd8238835d851a85f0ad886bf9170fd53d9fac2a',
    },
    bodies: 173,
    url: new URL('./posters/caribou-pt15-173.webp', import.meta.url).href,
    digest: '49432fb9cce11b2242af53618b22f2a2822b3f1b8574bf914fdd38c8c2a6921a',
  },
  // The 17 Dec baseline (Julius's STEP): frame, mounts and landing gear
  {
    sources: {
      frame: '5b083ee98c8ce611654362e0e0aa6a57a41ed7d2e4447237169533fa83337fe1',
      'mounts-and-guides': 'c29d8e9afc9c06c0cf510c22be10888caefe7ebd35da98b18fb932a6c6a77ddd',
      'landing-gear': '43edd06edc78bec12030cbbdb43ffa22197f572e46baa1ebd74ea287f7bf8bc9',
    },
    bodies: 126,
    url: new URL('./posters/caribou-pt15-126.webp', import.meta.url).href,
    digest: '2c058163b6a1bfe63225d7495c64719c521865a7496e9876e56cf45f6c11309e',
  },
];

async function hash(text: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}

// The URL of the picture for exactly these sections and texts, or '' if there is none.
export async function posterFor(items: { key: string; text: string }[], list = posters) {
  if (!items.length || !globalThis.crypto?.subtle) return '';
  const hashes = new Map<string, string>();
  for (const item of items) hashes.set(item.key, await hash(item.text));
  const match = list.find(poster => {
    const keys = Object.keys(poster.sources);
    return keys.length === hashes.size && keys.every(key => hashes.get(key) === poster.sources[key]);
  });
  return match?.url || '';
}
