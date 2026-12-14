import { ref, watch, type Ref } from 'vue';

// The colour of someone's picture (Gavin, Dec 14: "take a color from the
// user's profile picture" for the first pane). Drawn small on a canvas, every
// pixel weighted by how colourful it is, so a grey background or a white shirt
// doesn't wash it out. GitHub's pictures allow this (they send CORS headers);
// a picture that doesn't gives no colour, and the pane stays as it was.
const cache = new Map<string, string | null>();

export function pictureColor(src: string): Promise<string | null> {
  if (cache.has(src)) return Promise.resolve(cache.get(src)!);
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      let out: string | null = null;
      try {
        const n = 32;
        const c = document.createElement('canvas');
        c.width = n; c.height = n;
        const g = c.getContext('2d', { willReadFrequently: true })!;
        g.drawImage(img, 0, 0, n, n);
        const px = g.getImageData(0, 0, n, n).data;
        let r = 0, gr = 0, b = 0, w = 0;
        for (let i = 0; i < px.length; i += 4) {
          const R = px[i]!, G = px[i + 1]!, B = px[i + 2]!, A = px[i + 3]! / 255;
          const max = Math.max(R, G, B), min = Math.min(R, G, B);
          const sat = max === 0 ? 0 : (max - min) / max;
          const light = (max + min) / 510;
          // Colourful and neither near black nor near white counts most.
          const wt = A * sat * sat * (1 - Math.abs(light - 0.5) * 1.6);
          if (wt <= 0) continue;
          r += R * wt; gr += G * wt; b += B * wt; w += wt;
        }
        if (w > 0.5) out = `rgb(${Math.round(r / w)} ${Math.round(gr / w)} ${Math.round(b / w)})`;
      } catch { out = null; /* a picture without CORS taints the canvas */ }
      cache.set(src, out);
      resolve(out);
    };
    img.onerror = () => { cache.set(src, null); resolve(null); };
    img.src = src;
  });
}

/** The colour of the picture at `src`, as it changes; null until known or if none. */
export function usePictureColor(src: Ref<string | null | undefined>): Ref<string | null> {
  const color = ref<string | null>(null);
  watch(src, (s) => {
    color.value = null;
    if (s) void pictureColor(s).then((c) => { if (src.value === s) color.value = c; });
  }, { immediate: true });
  return color;
}
