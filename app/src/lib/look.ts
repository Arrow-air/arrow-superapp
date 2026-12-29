// How someone looks around Arrow (Gavin, Dec 29): a colour of their own, and an
// icon or a photo on it. The colour is theirs in the app too: their dashboard
// wears it. Kept in this browser per account as well as on the profile, so the
// frame can show it without loading the registry.
import { reactive } from 'vue';
import { LOOK_ICONS } from './lookIcons';

export interface Look {
  /** #rrggbb, always light enough for dark ink. '' until they pick. */
  color: string;
  kind: 'icon' | 'photo';
  /** An id in LOOK_ICONS. */
  icon: string;
  /** A small square picture as a data URL. */
  photo: string;
  /** The photo in their colour, rather than its own with a ring of it. */
  wash: boolean;
}
export const blankLook = (): Look => ({ color: '', kind: 'icon', icon: '', photo: '', wash: false });
export const lookDone = (l: Look | null | undefined): l is Look => !!l && !!l.color && (l.kind === 'photo' ? !!l.photo : !!lookIcon(l.icon));
export function lookProblem(l: Look): string {
  const pic = l.kind === 'photo' ? !!l.photo : !!lookIcon(l.icon);
  if (l.color && pic) return '';
  return !l.color && !pic ? 'Pick a color and an icon. You can change them later.' : !l.color ? 'Pick a color. You can change it later.' : 'Pick an icon, or upload a photo. You can change it later.';
}

// Colours ------------------------------------------------------------------------
/** OKLCH to #rrggbb, clipped to what a screen shows. */
function hex(l: number, c: number, h: number): string {
  const a = c * Math.cos((h * Math.PI) / 180), b = c * Math.sin((h * Math.PI) / 180);
  const L = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3, M = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3, S = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const rgb = [4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S, -1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S, -0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S];
  return `#${rgb.map((v) => { const x = Math.min(1, Math.max(0, v)); return Math.round(255 * (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055)).toString(16).padStart(2, '0'); }).join('')}`;
}
export const LOOK_COLORS: { id: string; label: string; color: string }[] = ([
  ['red', 'Red', 0.7, 0.16, 22], ['orange', 'Orange', 0.75, 0.15, 52], ['gold', 'Gold', 0.82, 0.14, 86], ['lime', 'Lime', 0.8, 0.15, 125], ['green', 'Green', 0.73, 0.13, 155],
  ['teal', 'Teal', 0.75, 0.1, 190], ['sky', 'Sky', 0.75, 0.11, 232], ['blue', 'Blue', 0.68, 0.14, 268], ['violet', 'Violet', 0.69, 0.14, 300], ['pink', 'Pink', 0.73, 0.14, 348],
] as const).map(([id, label, l, c, h]) => ({ id, label, color: hex(l, c, h) }));
/** A colour out of a photo (rgb(r g b)), at the palette's strength; null for one with next to none. */
export function lookColor(rgb: string | null): string | null {
  const v = rgb?.match(/\d+/g)?.map(Number);
  if (!v || v.length < 3) return null;
  const [r, g, b] = v.map((x) => { const y = x / 255; return y <= 0.04045 ? y / 12.92 : ((y + 0.055) / 1.055) ** 2.4; }) as [number, number, number];
  const L = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), M = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), S = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const a = 1.9779984951 * L - 2.428592205 * M + 0.4505937099 * S, bb = 0.0259040371 * L + 0.7827717662 * M - 0.808675766 * S;
  const c = Math.hypot(a, bb);
  return c < 0.03 ? null : hex(0.74, Math.min(0.14, Math.max(0.09, c)), (Math.atan2(bb, a) * 180) / Math.PI);
}

// Photos -------------------------------------------------------------------------
const SIZE = 256;
/** A picture cut to a small square (from a little above the middle, where faces are). Rejects what the browser can't open. */
export function squarePhoto(src: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const s = Math.min(img.naturalWidth, img.naturalHeight);
        if (!s) throw new Error('empty');
        const c = document.createElement('canvas');
        c.width = c.height = SIZE;
        const g = c.getContext('2d')!;
        // A see-through picture sits on white, not on black.
        g.fillStyle = '#fff';
        g.fillRect(0, 0, SIZE, SIZE);
        g.imageSmoothingQuality = 'high';
        g.drawImage(img, (img.naturalWidth - s) / 2, (img.naturalHeight - s) * 0.35, s, s, 0, 0, SIZE, SIZE);
        resolve(c.toDataURL('image/jpeg', 0.86));
      } catch (e) { reject(e as Error); }
    };
    img.onerror = () => reject(new Error('unreadable'));
    img.src = src;
  });
}

// Kept in this browser -------------------------------------------------------------
const KEY = 'superapp:looks.v1';
const kept = reactive<Record<string, Look>>((() => { try { return JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {}; } catch { return {}; } })());
const store = () => { try { localStorage.setItem(KEY, JSON.stringify(kept)); } catch { /* storage unavailable */ } };
export const lookFor = (who: string | null | undefined): Look | null => { const l = who ? kept[who] : null; return lookDone(l) ? l : null; };
export function keepLook(who: string | null | undefined, l: Look) { if (who && lookDone(l)) { kept[who] = { ...l }; store(); } }
export function forgetLook(who: string) { delete kept[who]; store(); }
export const lookIcon = (id: string) => LOOK_ICONS.find((i) => i.id === id);
