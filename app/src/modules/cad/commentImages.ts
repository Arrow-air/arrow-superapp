// Images attached to a comment or review on the review page: PNG, JPEG or WebP, up to 5 MB each
// before anything is decoded, at most COMMENT_IMAGE_LIMIT per post. The browser decodes the file
// with its own image decoder (applying a photo's orientation), scales it to fit 1600 pixels and
// saves a new PNG under 2 MiB. That drops what the file carried besides pixels (EXIF, places,
// camera details). The server decodes and re-encodes it again before storing it
// (scripts/cad/review-images.mjs).
import { COMMENT_IMAGE_LIMIT } from '../../../scripts/cad/review-pictures.mjs';

export { COMMENT_IMAGE_LIMIT };
export const MAX_FILE = 5 * 1024 * 1024;
const MAX_SIDE = 1600;
const MAX_PNG = 2 * 1024 * 1024;
const TYPES: Record<string, (b: Uint8Array) => boolean> = {
  'image/png': b => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47,
  'image/jpeg': b => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  'image/webp': b => String.fromCharCode(...b.subarray(0, 4)) === 'RIFF' && String.fromCharCode(...b.subarray(8, 12)) === 'WEBP',
};

export interface Attachment { id: string; name: string; blob: Blob; url: string; width: number; height: number }

/** A picked or pasted file as an attachment, or an Error that says what to do. */
export async function prepareImage(file: File): Promise<Attachment> {
  const name = file.name || 'Pasted image';
  if (file.size > MAX_FILE) throw Error(name + ' is over 5 MB. Use a smaller image.');
  const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  const kind = Object.entries(TYPES).find(([, matches]) => head.length >= 12 && matches(head))?.[0];
  if (!kind) throw Error(name + ' isn’t a PNG, JPEG or WebP image.');
  let bitmap: ImageBitmap;
  try { bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch { throw Error(name + ' could not be read as an image.'); }
  try {
    let scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    for (let attempt = 0; attempt < 6; attempt++) {
      const width = Math.max(1, Math.round(bitmap.width * scale)), height = Math.max(1, Math.round(bitmap.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const g = canvas.getContext('2d');
      if (!g) throw Error('This browser can’t prepare images.');
      g.drawImage(bitmap, 0, 0, width, height);
      const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
      if (!blob) throw Error('This browser can’t prepare images.');
      if (blob.size <= MAX_PNG) {
        return { id: Math.random().toString(36).slice(2), name, blob, url: URL.createObjectURL(blob), width, height };
      }
      scale *= 0.75;
    }
    throw Error(name + ' is too detailed to attach. Crop it or use a smaller image.');
  } finally {
    bitmap.close();
  }
}

/** The image files in a paste or drop, if any. */
export function imageFiles(data: DataTransfer | null) {
  return [...(data?.files ?? [])].filter(f => /^image\//.test(f.type));
}

/**
 * A GitHub comment as Markdown for the app (lib/markdown.ts renders it without HTML). GitHub's own
 * image tags, which its web editor writes for a pasted picture (<img … src="https://…">), become
 * Markdown images, which the renderer shows only from GitHub and Arrow's hosts (any other is a
 * link); the <sub> around Arrow's footer goes. Everything else stays text.
 */
export function githubText(body: string) {
  return body
    .replace(/<img\b[^>]*?\bsrc="(https:\/\/[^"\s<>]{1,500})"[^>]*>/gi, (tag: string, src: string) => {
      const alt = /\balt="([^"<>]{0,120})"/i.exec(tag)?.[1] || 'image';
      return '![' + alt.replace(/[[\]\\]/g, ' ') + '](' + src.replace(/[()]/g, c => encodeURIComponent(c)) + ')';
    })
    .replace(/<\/?sub>/gi, '');
}
