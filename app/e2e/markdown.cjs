// src/lib/markdown.ts in a real browser (it needs DOMPurify's DOM): what
// proposals and comments can format, and what they can't do. An XSS corpus
// (scripts, event handlers, javascript:/data:/vbscript: links in every
// spelling, raw HTML, SVG, iframes, styles), each rendered and put in the page:
// nothing runs, no handler or style attribute survives, no link or image goes
// anywhere but http(s), mailto or the app's #/ pages. Then the formatting
// itself: headings moved under the page's, links that open apart and name the
// site they go to (punycode for a lookalike), images only from GitHub and
// arrowair.com, tables, code, plain text with single line breaks as before
// (P-1's body), and pathological input in good time.
// node e2e/markdown.cjs
const { chromium } = require('playwright-core');
const fs = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');

const exe = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium'].find((p) => fs.existsSync(p));
let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++; };

const bundle = esbuild.buildSync({
  entryPoints: [path.join(__dirname, '../src/lib/markdown.ts')], bundle: true, format: 'iife', globalName: 'MD', platform: 'browser', write: false,
}).outputFiles[0].text;

const XSS = [
  '<script>window.__xss++</script>',
  '<img src=x onerror="window.__xss++">',
  '<svg onload="window.__xss++"></svg>',
  '<iframe src="javascript:window.__xss++"></iframe>',
  '<a href="javascript:window.__xss++">a</a>',
  '<details open ontoggle="window.__xss++">x</details>',
  '<style>body{display:none}</style>',
  '<div style="position:fixed;inset:0;background:red">cover</div>',
  '[click](javascript:window.__xss++)',
  '[click](JaVaScRiPt:window.__xss++)',
  '[click](javascript&colon;window.__xss++)',
  '[click](&#106;avascript:window.__xss++)',
  '[click](  javascript:window.__xss++)',
  '[click](<javascript:window.__xss++>)',
  '[click](java\tscript:window.__xss++)',
  '[click](vbscript:msgbox(1))',
  '[click](data:text/html;base64,PHNjcmlwdD53aW5kb3cuX194c3MrKzwvc2NyaXB0Pg==)',
  '[click](file:///etc/passwd)',
  '[click](//evil.example/x)',
  '<javascript:window.__xss++>',
  '![x](javascript:window.__xss++)',
  '![x](data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9IndpbmRvdy5fX3hzcysrIi8+)',
  '![x" onerror="window.__xss++](https://raw.githubusercontent.com/x.png)',
  '[x](https://example.com "title\\" onmouseover=\\"window.__xss++")',
  '[x](https://example.com" onmouseover="window.__xss++)',
  '```"><img src=x onerror=window.__xss++>\ncode\n```',
  '`<img src=x onerror=window.__xss++>`',
  '<!-- comment --><img src=x onerror=window.__xss++>',
  '[a]: javascript:window.__xss++\n\n[link][a]',
  '<a href="https://example.com" onclick="window.__xss++">x</a>',
  '<form action="https://evil.example"><input name=q><button>go</button></form>',
  '<math><mtext><table><mglyph><style><img src=x onerror=window.__xss++>',
  '<noscript><p title="</noscript><img src=x onerror=window.__xss++>">',
  '[![x](https://evil.example/i.png)](javascript:window.__xss++)',
  '| a |\n|---|\n| <img src=x onerror=window.__xss++> |',
];

(async () => {
  const b = await chromium.launch({ executablePath: exe });
  try {
    const p = await b.newPage();
    await p.setContent('<!doctype html><meta charset="utf-8"><div id="out"></div>');
    await p.addScriptTag({ content: bundle });
    await p.evaluate(() => { window.__xss = 0; window.alert = () => { window.__xss++; }; });
    const render = (text, shift = 1) => p.evaluate(([t, s]) => {
      const html = window.MD.renderMarkdown(t, s);
      const out = document.getElementById('out');
      out.innerHTML = html;
      return html;
    }, [text, shift]);
    // What a rendering left in the page.
    const audit = () => p.evaluate(() => {
      const out = document.getElementById('out');
      const bad = [];
      for (const el of out.querySelectorAll('*')) {
        const tag = el.tagName.toLowerCase();
        if (['script', 'style', 'iframe', 'object', 'embed', 'form', 'input', 'button', 'svg', 'math', 'details', 'noscript', 'textarea', 'select', 'link', 'meta', 'base'].includes(tag)) bad.push(`tag ${tag}`);
        for (const a of el.attributes) {
          if (/^on/i.test(a.name)) bad.push(`${tag} ${a.name}`);
          if (a.name === 'style') bad.push(`${tag} style`);
          if (['href', 'src', 'action', 'formaction', 'xlink:href'].includes(a.name) && !/^(https?:|mailto:|#\/)/i.test(a.value)) bad.push(`${tag} ${a.name}=${a.value.slice(0, 40)}`);
        }
        if (tag === 'img' && !/^https:\/\/(github\.com|(raw|user-images|avatars|private-user-images)\.githubusercontent\.com|(www\.)?arrowair\.com|app\.arrowair\.com|dao\.arrowair\.com\/uploads|supabase\.arrowair\.com\/storage\/v1\/object\/public)\//i.test(el.getAttribute('src') ?? '')) bad.push(`img from ${el.getAttribute('src')}`);
        if (tag === 'a' && /^https?:/i.test(el.getAttribute('href') ?? '') && (el.getAttribute('target') !== '_blank' || !/noopener/.test(el.getAttribute('rel') ?? ''))) bad.push('external link without target/rel');
      }
      return bad;
    });

    // The corpus, in proposals (shift 1) and comments (shift 2).
    for (const [i, x] of XSS.entries()) {
      for (const shift of [1, 2]) {
        await render(x, shift);
        await p.waitForTimeout(20);
        const bad = await audit();
        check(!bad.length, `xss ${i + 1} (shift ${shift}): ${JSON.stringify(x).slice(0, 70)}${bad.length ? ` -> ${bad.join('; ')}` : ''}`);
      }
    }
    // Everything at once, then a few clicks and hovers on whatever is there.
    await render(XSS.join('\n\n'));
    for (const a of await p.$$('#out a')) { await a.hover().catch(() => {}); }
    await p.waitForTimeout(300);
    check((await p.evaluate(() => window.__xss)) === 0, 'nothing in the corpus ran');
    check(!(await audit()).length, 'the corpus together leaves nothing dangerous in the page');

    // Raw HTML shows as text.
    let h = await render('Hello <b>there</b> & <i>you</i>');
    check(h.includes('&lt;b&gt;there&lt;/b&gt;') && !h.includes('<b>'), 'raw HTML shows as text');

    // Formatting.
    h = await render('# Title\n\n## Section\n\n**bold** _it_ ~~gone~~ `code`\n\n- one\n- two\n\n1. first\n2. second\n\n> quoted\n\n---');
    check(/<h2>Title<\/h2>/.test(h) && /<h3>Section<\/h3>/.test(h), 'in a proposal, # is an h2 and ## an h3 (under the page title)');
    check(/<strong>bold<\/strong>/.test(h) && /<em>it<\/em>/.test(h) && /<s>gone<\/s>|<del>gone<\/del>/.test(h) && /<code>code<\/code>/.test(h), 'bold, italic, strikethrough, inline code');
    check(/<ul>\s*<li>one<\/li>/.test(h) && /<ol>\s*<li>first<\/li>/.test(h) && /<blockquote>/.test(h) && /<hr>/.test(h), 'lists, a quote, a rule');
    h = await render('3. third\n4. fourth');
    check(/<ol start="3">/.test(h), 'a numbered list can start at 3');
    h = await render('# Title\n\n###### Small', 2);
    check(/<h3>Title<\/h3>/.test(h) && /<h6>Small<\/h6>/.test(h), 'in a comment, # is an h3, and nothing goes past h6');

    h = await render('| Item | Cost |\n|:---|---:|\n| Parts | $7,660 |');
    check(/<div class="md-table"><table>/.test(h) && /<th class="al-l">Item<\/th>/.test(h) && /<td class="al-r">\$7,660<\/td>/.test(h) && !/style=/.test(h), 'a table scrolls in its own box, alignment as a class, no style attribute');

    h = await render('```js\nconst a = "<b>";\n```');
    check(/<pre><code class="language-js">const a = (&quot;|")&lt;b&gt;(&quot;|");\n<\/code><\/pre>/.test(h) && !/<b>/.test(h), 'a fenced code block, escaped');

    // Links.
    h = await render('See [the draft](https://github.com/Arrow-air/dao-governance) and https://example.com/x and [the app](https://app.arrowair.com/#/dao/proposals) and [P-2](#/dao/proposals/P-2) and [mail](mailto:dao@arrowair.com).');
    const links = await p.$$eval('#out a', (as) => as.map((a) => ({ t: a.textContent, href: a.getAttribute('href'), target: a.getAttribute('target'), rel: a.getAttribute('rel'), next: a.nextSibling?.textContent ?? '' })));
    const L = (t) => links.find((l) => l.t === t) ?? {};
    check(L('the draft').target === '_blank' && L('the draft').rel === 'noopener noreferrer nofollow ugc' && L('the draft').next === ' (github.com)', 'an external link opens apart (noopener, noreferrer, nofollow, ugc) and names its site');
    check(L('https://example.com/x').href === 'https://example.com/x' && L('https://example.com/x').next !== ' (example.com)', 'a bare address becomes a link, without repeating its site');
    check(L('the app').target === '_blank' && !L('the app').next.startsWith(' ('), "Arrow's own site isn't named after the link");
    check(L('P-2').href === '#/dao/proposals/P-2' && L('P-2').target === null, "a link to one of the app's pages stays in the tab");
    check(L('mail').href === 'mailto:dao@arrowair.com', 'mailto links work');
    h = await render('[app.arrowair.com](https://arrowaіr.com/claim)');
    check(/\(xn--[a-z0-9-]+\.com\)/.test(h) && !/\(arrowaіr\.com\)/.test(h), 'a lookalike site is named in punycode, so it doesn\'t pass for arrowair.com');
    h = await render('README.md and AIP-009.md and www.example.com stay text');
    check(!/<a /.test(h), 'file names (README.md) and addresses without a scheme stay text');

    // Images.
    h = await render('![diagram](https://raw.githubusercontent.com/Arrow-air/x/main/d.png)');
    const img = await p.$eval('#out img', (i) => ({ src: i.getAttribute('src'), alt: i.getAttribute('alt'), rp: i.getAttribute('referrerpolicy'), loading: i.getAttribute('loading') })).catch(() => null);
    check(!!img && img.alt === 'diagram' && img.rp === 'no-referrer' && img.loading === 'lazy', "an image from GitHub shows (lazy, no referrer)");
    h = await render('![photo](https://tracker.example/pixel.png)');
    check(!(await p.$('#out img')) && /class="md-imglink"[^>]*>Image: photo<\/a><span class="md-host"> \(tracker\.example\)<\/span>/.test(h), 'an image from anywhere else is a link to it, so it can\'t log who reads the page');
    h = await render('![logo](http://raw.githubusercontent.com/x.png)');
    check(!(await p.$('#out img')), 'an image over plain http is a link too');
    // Arrow's hosts share the site with the app (their cookies go with an image): only the paths that serve files.
    for (const [src, shows] of [
      ['https://dao.arrowair.com/uploads/default/original/1X/a.png', true],
      ['https://supabase.arrowair.com/storage/v1/object/public/media/a.png', true],
      ['https://app.arrowair.com/arrow-icon.png', true],
      ['https://arrowair.com/img/quiver.jpg', true],
      ['https://github.com/user-attachments/assets/0a1b2c3d', true],
      ['https://ship.arrowair.com/api/proxy/api/projects', false],
      ['https://dao.arrowair.com/session/current.json', false],
      ['https://dao.arrowair.com/uploads/%2e%2e/admin/users.json', false],
      ['https://supabase.arrowair.com/auth/v1/logout', false],
      ['https://flights.arrowair.com/a.png', false],
      ['https://user:pass@raw.githubusercontent.com/a.png', false],
    ]) {
      await render(`![pic](${src})`);
      check(!!(await p.$('#out img')) === shows, `${shows ? 'shows' : 'a link, not loaded'}: ${src}`);
    }

    // P-1's body: plain text, single line breaks, reads as it did.
    h = await render('Where the node stands (8 December 2026)\nUniPod: the Director accepted.\nLicensing: we are dealing with the NCAA.\n\nBudget\nA. Node setup: $8,500\nB. First build parts: $7,660');
    check(/Where the node stands \(8 December 2026\)<br>\nUniPod: the Director accepted\.<br>/.test(h) && /Budget<br>\nA\. Node setup: \$8,500<br>/.test(h) && !/<ol|<h\d/.test(h), "plain text keeps its line breaks and no list or heading appears (P-1's body)");

    // Excerpts.
    const ex = await p.evaluate(() => window.MD.markdownExcerpt('## Why\n\nSnapshot **refuses** the [space](https://x.y): see `rules`.', 80));
    check(ex === 'Why Snapshot refuses the space: see rules.', `an excerpt drops the formatting (${ex})`);

    // Pathological input renders in good time.
    for (const [what, text] of [
      ['50,000 asterisks', '*'.repeat(50000)],
      ['10,000 nested quotes', '>'.repeat(10000) + ' x'],
      ['10,000 open brackets', '['.repeat(10000) + 'x'],
      ['5,000 nested lists', Array.from({ length: 5000 }, (_, i) => `${' '.repeat(Math.min(i, 200) * 2)}- x`).join('\n')],
      ['a 200 KB proposal', ('## Part\n\nSome **text** with [a link](https://example.com) and `code`.\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n').repeat(2000)],
    ]) {
      const ms = await p.evaluate((t) => { const s = performance.now(); window.MD.renderMarkdown(t, 1); return performance.now() - s; }, text);
      check(ms < 1500, `${what}: ${Math.round(ms)} ms`);
    }
  } finally {
    await b.close();
  }
  console.log(failed ? `\n${failed} FAILED` : '\nall ok');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
