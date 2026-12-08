// Markdown for what people write in the app: proposals and the discussion
// under them (Thomas, Dec 7 2026: "Can we add markdown formatting to the DAO
// governance proposals?"). People write text; the page shows it formatted.
//
// Safe by construction, then checked:
// - markdown-it with raw HTML off: anything in <angle brackets> shows as text.
// - Links only to http(s), mailto and the app's own #/ pages; anything else
//   (javascript:, data:, relative paths) stays text.
// - A link whose words aren't its address shows the site it goes to, unless
//   it's Arrow's own (arrowair.com): a comment can't dress up a lookalike site
//   as app.arrowair.com. Hosts show as the browser sees them (punycode).
// - External links open in a new tab, noopener, noreferrer, nofollow, ugc.
// - Images load only from GitHub and Arrow's own files; any other image is a
//   link to it, so a picture in a comment can't log who reads the proposal.
//   Arrow's hosts share the site with the app, so the browser sends their
//   cookies with an image: only the paths that just serve files qualify.
// - Headings move down, under the page's own headings.
// - No style attributes: table alignment becomes a class.
// - DOMPurify over the result, with only the tags and attributes above.
// Plain text written before (P-1's body) reads as it did: a single line break
// stays a line break.
import MarkdownIt, { type Renderer, type Token } from 'markdown-it';
import DOMPurify from 'dompurify';

/**
 * Where an image may load from: GitHub (where Arrow's repositories keep theirs) and Arrow's own
 * files: the website, the app's static files, forum uploads and Supabase's public storage.
 */
const IMAGE_SOURCES: { host: RegExp; path?: RegExp }[] = [
  { host: /^github\.com$/ },
  { host: /^(raw|user-images|avatars|private-user-images)\.githubusercontent\.com$/ },
  { host: /^(www\.)?arrowair\.com$/ },
  { host: /^app\.arrowair\.com$/ },
  { host: /^dao\.arrowair\.com$/, path: /^\/uploads\// },
  { host: /^supabase\.arrowair\.com$/, path: /^\/storage\/v1\/object\/public\// },
];
const ARROW_HOST = /^(.+\.)?arrowair\.com$/;
const SAFE_URL = /^(?:https?:|mailto:|#\/)/i;
const REL = 'noopener noreferrer nofollow ugc';

const hostOf = (href: string) => { try { return new URL(href).hostname.toLowerCase(); } catch { return ''; } };
export function imageAllowed(src: string) {
  let u: URL;
  try { u = new URL(src); } catch { return false; }
  if (u.protocol !== 'https:' || u.username || u.password) return false;
  const host = u.hostname.toLowerCase();
  return IMAGE_SOURCES.some((s) => s.host.test(host) && (!s.path || s.path.test(u.pathname)));
}

const md = new MarkdownIt('default', { html: false, linkify: true, breaks: true, typographer: false, maxNesting: 40 });
// Only addresses with a scheme become links on their own: "README.md" stays a file name.
md.linkify.set({ fuzzyLink: false, fuzzyEmail: false, fuzzyIP: false });
// markdown-it hands this the normalized address (percent-encoded, punycode).
md.validateLink = (url: string) => SAFE_URL.test(url.trim());

type Rule = (tokens: Token[], idx: number, options: never, env: { shift?: number }, self: Renderer) => string;
const esc = md.utils.escapeHtml;
/** An attribute as text (markdown-it types them string or number). */
const attr = (t: Token | undefined, k: string) => String(t?.attrGet(k) ?? '');
const rules = md.renderer.rules as unknown as Record<string, Rule>;
const heading: Rule = (tokens, idx, options, env, self) => {
  const t = tokens[idx];
  t.tag = `h${Math.min(6, Number(t.tag.slice(1)) + (env.shift ?? 1))}`;
  return self.renderToken(tokens, idx, options);
};
rules.heading_open = heading;
rules.heading_close = heading;
rules.link_open = (tokens, idx, options, _env, self) => {
  const t = tokens[idx];
  const href = attr(t, 'href');
  if (!href.startsWith('#/')) {
    t.attrSet('target', '_blank');
    t.attrSet('rel', REL);
  }
  t.attrSet('title', href.startsWith('mailto:') ? href.slice(7) : href);
  return self.renderToken(tokens, idx, options);
};
// After a link whose words aren't its address, the site it goes to (not for Arrow's own).
rules.link_close = (tokens, idx, options, _env, self) => {
  let depth = 0;
  let open: Token | undefined;
  for (let i = idx - 1; i >= 0; i--) {
    if (tokens[i].type === 'link_close') depth++;
    else if (tokens[i].type === 'link_open') { if (depth === 0) { open = tokens[i]; break; } depth--; }
  }
  const out = self.renderToken(tokens, idx, options);
  const href = attr(open, 'href');
  if (!open || open.info === 'auto' || !/^https?:/i.test(href)) return out;
  const host = hostOf(href);
  if (!host || ARROW_HOST.test(host)) return out;
  return `${out}<span class="md-host"> (${esc(host)})</span>`;
};
rules.image = (tokens, idx, options, env, self) => {
  const t = tokens[idx];
  const src = attr(t, 'src');
  const alt = self.renderInlineAsText(t.children ?? [], options, env);
  if (imageAllowed(src)) {
    return `<img src="${esc(src)}" alt="${esc(alt)}" loading="lazy" decoding="async" referrerpolicy="no-referrer">`;
  }
  if (!/^https?:/i.test(src)) return esc(alt ? `[image: ${alt}]` : '[image]');
  const host = hostOf(src);
  return `<a href="${esc(src)}" target="_blank" rel="${REL}" title="${esc(src)}" class="md-imglink">Image: ${esc(alt || host)}</a><span class="md-host"> (${esc(host)})</span>`;
};
// Wide tables scroll inside the column instead of widening the page.
rules.table_open = () => '<div class="md-table"><table>\n';
rules.table_close = () => '</table></div>\n';
const align: Rule = (tokens, idx, options, _env, self) => {
  const t = tokens[idx];
  const m = /text-align:\s*(left|center|right)/.exec(attr(t, 'style'));
  if (t.attrs) t.attrs = t.attrs.filter(([k]) => k !== 'style');
  if (m) t.attrSet('class', `al-${m[1][0]}`);
  return self.renderToken(tokens, idx, options);
};
rules.th_open = align;
rules.td_open = align;

const TAGS = ['p', 'br', 'strong', 'em', 'del', 's', 'code', 'pre', 'blockquote', 'ul', 'ol', 'li', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr',
  'a', 'img', 'span', 'div', 'table', 'thead', 'tbody', 'tr', 'th', 'td'];
const ATTRS = ['href', 'title', 'target', 'rel', 'src', 'alt', 'loading', 'decoding', 'referrerpolicy', 'class', 'start'];
let hooked = false;
function purify(html: string) {
  if (!hooked) {
    hooked = true;
    // Belt and braces: an external link always opens apart, and an image loads only from the hosts above.
    DOMPurify.addHook('afterSanitizeAttributes', (node) => {
      const el = node as Element;
      if (el.tagName === 'A') {
        const href = el.getAttribute('href') ?? '';
        if (!SAFE_URL.test(href)) el.removeAttribute('href');
        else if (!href.startsWith('#/')) { el.setAttribute('target', '_blank'); el.setAttribute('rel', REL); }
      } else if (el.tagName === 'IMG') {
        if (!imageAllowed(el.getAttribute('src') ?? '')) el.removeAttribute('src');
        el.setAttribute('referrerpolicy', 'no-referrer');
      }
    });
  }
  return DOMPurify.sanitize(html, {
    ALLOWED_TAGS: TAGS, ALLOWED_ATTR: ATTRS, ALLOW_DATA_ATTR: false, ALLOW_ARIA_ATTR: false, ALLOWED_URI_REGEXP: SAFE_URL,
    // Values that aren't addresses, so not held to SAFE_URL (DOMPurify tests every other attribute's value against it).
    ADD_URI_SAFE_ATTR: ['target', 'rel', 'loading', 'decoding', 'referrerpolicy', 'start'],
  });
}

const cache = new Map<string, string>();
/**
 * Text as safe HTML. shift moves headings down: 1 for a proposal (its # is an
 * h2 under the page's title), 2 for a comment.
 */
export function renderMarkdown(text: string, shift = 1): string {
  if (!text) return '';
  const key = `${shift}\u0000${text}`;
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  const html = purify(md.render(text, { shift }));
  if (cache.size >= 300) cache.delete(cache.keys().next().value!);
  cache.set(key, html);
  return html;
}

/** What the text says without its formatting, for a short line elsewhere. */
export function markdownExcerpt(text: string, max = 160): string {
  const plain = text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+[.)])\s+/gm, '')
    .replace(/[*_~`|]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return plain.length > max ? `${plain.slice(0, max - 1).trimEnd()}…` : plain;
}
