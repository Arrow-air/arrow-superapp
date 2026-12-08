// The discussion under proposals against a real Supabase (a local stack, as
// for e2e/governance-local.cjs; never the shared one): the migration's
// functions, privileges and limits by the API, then the page.
//
// API: anyone reads comments, nobody writes the table directly, and nobody
// reads the private copies (edits, deleted originals); a signed-in account
// that isn't a member can't comment; empty, too long, an unknown proposal, a
// reply under another proposal's comment or a deleted one are refused; a retry
// with the same key (even three at once) posts once; text is kept as written
// less blank lines at the start and trailing whitespace; only the author edits
// (the earlier text kept privately, the comment marked edited); the author
// deletes (words and author gone, the original kept privately, replies stay);
// a lead removes anyone's, only saying why; 20 comments in ten minutes, then a
// pause; the count (sa_proposal_tally) never moves; a deleted proposal takes
// its discussion with it.
// Page: a member signs up, comments in Markdown and sees it formatted; another
// member's reply (by the API) shows on the next load; a lead's removal shows
// in its place; HTML in a comment stays text.
//   SUPA=http://127.0.0.1:56321 ANON=sb_publishable_... DB=postgresql://... SITE=http://localhost:4318 node e2e/discussion-local.cjs
const { chromium } = require('playwright-core');
const { fixedPrices } = require('./price-mocks.cjs');
const { createClient } = require('@supabase/supabase-js');
const { spawn, execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { SUPA, ANON, DB } = process.env;
const SITE = process.env.SITE ?? 'http://localhost:4318';
if (!SUPA || !ANON || !DB) { console.error('Set SUPA, ANON and DB'); process.exit(2); }
if (!/^https?:\/\/(127\.0\.0\.1|localhost)[:/]/.test(SUPA) || !/@(127\.0\.0\.1|localhost):/.test(DB)) { console.error('Local stacks only'); process.exit(2); }
const exe = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium'].find((p) => fs.existsSync(p));
const sql = (q) => execFileSync('psql', [DB, '-X', '-A', '-t', '-v', 'ON_ERROR_STOP=1', '-c', q], { encoding: 'utf8' }).trim();
let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++; };
const client = () => createClient(SUPA, ANON, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
const stamp = Date.now();
const emails = [];
async function account(tag, join = true) {
  const c = client();
  const email = `disc-${tag}-${stamp}@example.test`; emails.push(email);
  const { data, error } = await c.auth.signUp({ email, password: 'disc-test-password-1' });
  if (error) throw new Error(`sign-up: ${error.message}`);
  if (join) { const { error: je } = await c.rpc('sa_join'); if (je) throw new Error(`sa_join: ${je.message}`); }
  return { c, id: data.user.id, email };
}
// A proposal straight into the table: comments don't need the chains read.
const P1 = `DT-${stamp}-1`;
const P2 = `DT-${stamp}-2`;
const proposal = (id, title) => sql(`insert into public.sa_proposals (id, title, body, kind, choices, starts_at, ends_at, l1_block, op_block, snapshot_at, quorum, rules)
  values ('${id}', '${title}', '## Local\n\nA **local** test proposal.', 'governance', '["For","Against","Abstain"]', now() - interval '1 hour', now() + interval '7 days', 1, 1, now(), 2000000, public.sa_governance_rules())`);
const msg = (r) => r.error?.message ?? '';

(async () => {
  proposal(P1, 'Local discussion test');
  proposal(P2, 'Another local proposal');
  const anon = client();
  const A = await account('a');
  const B = await account('b');
  const L = await account('lead');
  sql(`update public.sa_members set role = 'lead' where user_id = '${L.id}'`);
  const N = await account('nonmember', false);
  let out = null;
  let srv = null;
  let br = null;
  try {
    // Who may write.
    let r = await anon.rpc('sa_proposal_comment', { p_id: P1, p_body: 'hi' });
    check(!!r.error && !r.data, `anon can't comment (${msg(r).slice(0, 60)})`);
    r = await N.c.rpc('sa_proposal_comment', { p_id: P1, p_body: 'hi' });
    check(msg(r) === 'Join the workspace first', 'signed in but not a member: "Join the workspace first"');
    r = await A.c.rpc('sa_proposal_comment', { p_id: P1, p_body: '   \n\t ' });
    check(msg(r) === 'Say something first', 'nothing but whitespace: "Say something first"');
    r = await A.c.rpc('sa_proposal_comment', { p_id: P1, p_body: 'x'.repeat(10001) });
    check(msg(r) === 'Keep a comment under 10,000 characters', '10,001 characters: refused');
    r = await A.c.rpc('sa_proposal_comment', { p_id: 'P-nope', p_body: 'hi' });
    check(msg(r) === 'No such proposal', 'an unknown proposal: "No such proposal"');

    // A comment, kept as written.
    const text = '\n\n    indented code first\n\n**Bold** and a [link](https://example.com).   \n\n';
    r = await A.c.rpc('sa_proposal_comment', { p_id: P1, p_body: text, p_key: 'k-a1' });
    const a1 = r.data;
    check(/^pc[0-9a-f]{32}$/.test(a1 ?? ''), `a member comments: ${a1}`);
    const row = JSON.parse(sql(`select row_to_json(x) from public.sa_proposal_comments x where id = '${a1}'`));
    check(row.body === '    indented code first\n\n**Bold** and a [link](https://example.com).' && row.author_id === A.id && row.parent_id === null && !row.deleted_at,
      'kept as written: blank lines at the start and whitespace at the end go, the indent stays (Markdown)');
    r = await A.c.rpc('sa_proposal_comment', { p_id: P1, p_body: 'x'.repeat(10000), p_key: 'k-a-long' });
    check(!r.error, 'exactly 10,000 characters: fine');
    r = await A.c.rpc('sa_proposal_comment', { p_id: P1, p_body: text, p_key: 'k-a1' });
    check(r.data === a1 && sql(`select count(*) from public.sa_proposal_comments where author_id = '${A.id}' and client_key = 'k-a1'`) === '1', 'the same key again: the same comment, not a second');
    const many = await Promise.all([1, 2, 3].map(() => B.c.rpc('sa_proposal_comment', { p_id: P1, p_body: 'Three at once', p_key: 'k-b-race' })));
    check(many.every((x) => !x.error && x.data === many[0].data) && sql(`select count(*) from public.sa_proposal_comments where author_id = '${B.id}' and client_key = 'k-b-race'`) === '1',
      'three sends with one key at once: one comment, the same id to all three');

    // Replies.
    r = await B.c.rpc('sa_proposal_comment', { p_id: P1, p_body: 'A reply', p_parent: a1 });
    const b1 = r.data;
    check(!!b1 && sql(`select parent_id from public.sa_proposal_comments where id = '${b1}'`) === a1, 'a reply sits under the comment it answers');
    r = await B.c.rpc('sa_proposal_comment', { p_id: P2, p_body: 'Wrong place', p_parent: a1 });
    check(/isn't on/.test(msg(r)), `a reply under another proposal's comment: refused (${msg(r)})`);

    // Reading and writing the tables directly.
    r = await anon.from('sa_proposal_comments').select('id,proposal_id,parent_id,author_id,body,created_at,edited_at,deleted_at,removed,remove_reason').eq('proposal_id', P1);
    check(!r.error && r.data.length >= 3, `anyone reads comments, signed in or not (${r.data?.length ?? r.error?.message})`);
    for (const [who, c] of [['anon', anon], ['a member', A.c], ['a lead', L.c]]) {
      const ins = await c.from('sa_proposal_comments').insert({ id: `pcx${who.length}`, proposal_id: P1, body: 'direct', author_id: A.id });
      const upd = await c.from('sa_proposal_comments').update({ body: 'changed' }).eq('id', a1).select();
      const del = await c.from('sa_proposal_comments').delete().eq('id', a1).select();
      check(!!ins.error && (!!upd.error || !upd.data?.length) && (!!del.error || !del.data?.length), `${who} can't insert, update or delete comments directly`);
    }
    check(sql(`select body like '    indented code first%' from public.sa_proposal_comments where id = '${a1}'`) === 't', 'and the comment is untouched');
    for (const t of ['sa_proposal_comment_edits', 'sa_proposal_deleted_comments']) {
      const x = await L.c.from(t).select('*');
      check(!!x.error || !x.data?.length, `${t} isn't readable through the API, even by a lead`);
    }

    // Editing: the author only; the earlier text kept, privately.
    r = await B.c.rpc('sa_proposal_comment_edit', { p_comment: a1, p_body: 'Hijacked' });
    check(msg(r) === 'You can only edit your own comments', "someone else's comment: can't edit");
    r = await L.c.rpc('sa_proposal_comment_edit', { p_comment: a1, p_body: 'Hijacked' });
    check(msg(r) === 'You can only edit your own comments', 'not even a lead');
    r = await A.c.rpc('sa_proposal_comment_edit', { p_comment: a1, p_body: 'Edited **once**' });
    const ed = JSON.parse(sql(`select json_build_object('body', body, 'edited', edited_at is not null, 'kept', (select count(*) from public.sa_proposal_comment_edits e where e.comment_id = c.id), 'old', (select body from public.sa_proposal_comment_edits e where e.comment_id = c.id order by id limit 1)) from public.sa_proposal_comments c where id = '${a1}'`));
    check(!r.error && ed.body === 'Edited **once**' && ed.edited && ed.kept === 1 && ed.old.startsWith('    indented code first'), 'the author edits: marked edited, the earlier text kept privately');
    await A.c.rpc('sa_proposal_comment_edit', { p_comment: a1, p_body: 'Edited **once**  \n' });
    check(sql(`select count(*) from public.sa_proposal_comment_edits where comment_id = '${a1}'`) === '1', 'saving the same text again keeps no new version');
    r = await A.c.rpc('sa_proposal_comment_edit', { p_comment: a1, p_body: ' ' });
    check(msg(r) === 'Say something first', 'an edit to nothing: refused');

    // Deleting: the author; a lead, saying why.
    r = await B.c.rpc('sa_proposal_comment_delete', { p_comment: a1 });
    check(msg(r) === 'You can only delete your own comments', "a member can't delete someone else's comment");
    r = await A.c.rpc('sa_proposal_comment_delete', { p_comment: a1 });
    const gone = JSON.parse(sql(`select row_to_json(x) from public.sa_proposal_comments x where id = '${a1}'`));
    const kept = JSON.parse(sql(`select row_to_json(x) from public.sa_proposal_deleted_comments x where id = '${a1}'`));
    check(!r.error && gone.deleted_at && gone.body === '' && gone.author_id === null && gone.removed === false && gone.client_key === null,
      'the author deletes: the words and the author go, the place stays');
    check(kept.body === 'Edited **once**' && kept.author_id === A.id && kept.deleted_by === A.id, 'the original is kept privately');
    check(sql(`select count(*) from public.sa_proposal_comments where id = '${b1}' and deleted_at is null`) === '1', 'the reply under it stays');
    r = await B.c.rpc('sa_proposal_comment', { p_id: P1, p_body: 'Too late', p_parent: a1 });
    check(/isn't on/.test(msg(r)), 'no new reply under a deleted comment');
    r = await A.c.rpc('sa_proposal_comment_edit', { p_comment: a1, p_body: 'Back' });
    check(msg(r) === 'No such comment', 'a deleted comment can\'t be edited');
    r = await L.c.rpc('sa_proposal_comment_delete', { p_comment: b1 });
    check(msg(r) === "Say why you're removing it", "a lead removing someone else's comment must say why");
    r = await L.c.rpc('sa_proposal_comment_delete', { p_comment: b1, p_reason: 'x'.repeat(201) });
    check(msg(r) === 'Keep the reason under 200 characters', 'and briefly');
    r = await L.c.rpc('sa_proposal_comment_delete', { p_comment: b1, p_reason: 'Off topic' });
    const rm = JSON.parse(sql(`select row_to_json(x) from public.sa_proposal_comments x where id = '${b1}'`));
    check(!r.error && rm.removed === true && rm.remove_reason === 'Off topic' && rm.body === '' && rm.author_id === null, 'a lead removes it: "Removed by a lead: Off topic"');
    check(sql(`select reason || '|' || (deleted_by = '${L.id}') from public.sa_proposal_deleted_comments where id = '${b1}'`) === 'Off topic|true', 'and the original is kept, with who removed it and why');

    // Spam: 20 comments in ten minutes, then a pause.
    const S = await account('spam');
    let ok = 0;
    for (let i = 0; i < 20; i++) { const x = await S.c.rpc('sa_proposal_comment', { p_id: P2, p_body: `Comment ${i}` }); if (!x.error) ok++; }
    r = await S.c.rpc('sa_proposal_comment', { p_id: P2, p_body: 'One more' });
    check(ok === 20 && /20 comments in ten minutes/.test(msg(r)), `20 comments in ten minutes, then a pause (${msg(r)})`);
    sql(`update public.sa_proposal_comments set created_at = created_at - interval '11 minutes' where author_id = '${S.id}'`);
    r = await S.c.rpc('sa_proposal_comment', { p_id: P2, p_body: 'Later' });
    check(!r.error, 'ten minutes on, fine again');

    // The vote is untouched.
    r = await anon.rpc('sa_proposal_tally', { p_id: P1 });
    check(!r.error && r.data.outcome === 'active' && Number(r.data.total) === 0, 'the count (sa_proposal_tally) is as it was');

    // The page.
    out = fs.mkdtempSync(path.join(os.tmpdir(), 'superapp-disc-'));
    execFileSync('npx', ['vite', 'build', '--outDir', out, '--emptyOutDir'], { stdio: 'ignore', env: { ...process.env, VITE_SUPABASE_URL: SUPA, VITE_SUPABASE_PUBLISHABLE_KEY: ANON } });
    srv = spawn(path.join('node_modules', '.bin', 'serve'), ['-s', out, '-l', `tcp://0.0.0.0:${new URL(SITE).port}`, '--no-clipboard'], { stdio: 'ignore' });
    await new Promise((res) => setTimeout(res, 1500));
    br = await chromium.launch({ executablePath: exe });
    fixedPrices(br);
    const ctx = await br.newContext({ viewport: { width: 1280, height: 900 } });
    const p = await ctx.newPage();
    const errors = [];
    p.on('pageerror', (e) => errors.push(String(e)));
    await p.addInitScript(() => { window.__xss = 0; window.alert = () => { window.__xss++; }; });
    await p.goto(`${SITE}/#/dao/proposals/${P1}`);
    await p.locator('[data-discussion]').waitFor({ timeout: 15000 });
    await p.waitForTimeout(800);
    check((await p.locator('[data-proposal-body] h3', { hasText: 'Local' }).count()) === 1 && (await p.locator('[data-proposal-body] strong', { hasText: 'local' }).count()) === 1, 'signed out: the body in Markdown');
    check((await p.locator('[data-discussion] [data-comment-gone]').count()) === 0 && (await p.locator(`[data-comment-id="${a1}"]`).count()) === 0
      && (await p.locator('[data-discussion] [data-comment-id]', { hasText: 'Three at once' }).count()) === 1 && (await p.locator('[data-discussion-sign-in]').count()) === 1,
    'signed out: the discussion reads; a deleted comment with nothing standing under it is gone; Sign in to join');
    check((await p.locator('[data-discussion] [data-md-more]').innerText()) === 'Read the whole comment', 'a 10,000-character comment opens folded');
    // Sign up in the page.
    const email = `disc-ui-${stamp}@example.test`; emails.push(email);
    await p.locator('[data-discussion-sign-in]').click();
    await p.getByRole('button', { name: 'Use email and password instead' }).click();
    await p.getByRole('button', { name: 'Create an account' }).click();
    await p.getByLabel('Email').fill(email);
    await p.getByLabel('Password').fill('disc-ui-password-1');
    await p.getByRole('button', { name: 'Create account' }).click();
    await p.waitForFunction(() => /disc-ui/.test(document.querySelector('.account')?.textContent ?? ''), null, { timeout: 15000 }).catch(() => {});
    if (await p.locator('.scrim .close').count()) await p.locator('.scrim .close').first().click();
    await p.locator('form.compose [data-md-input]').waitFor({ timeout: 10000 });
    await p.locator('form.compose [data-md-input]').fill('First from the page: **bold**, `code`, and\n- a list\n\n<img src=x onerror=alert(1)>');
    await p.locator('[data-comment-send]').click();
    await p.waitForTimeout(1200);
    const uid = sql(`select id from auth.users where email = '${email}'`);
    const mine = p.locator('[data-discussion] [data-comment-id]').last();
    check(sql(`select count(*) from public.sa_proposal_comments where author_id = '${uid}' and proposal_id = '${P1}'`) === '1'
      && (await mine.locator('strong', { hasText: 'bold' }).count()) === 1 && (await mine.locator('li').count()) === 1 && (await mine.innerText()).includes('<img src=x onerror=alert(1)>'),
    'the page posts through sa_proposal_comment, and shows it formatted, the HTML as text');
    const cid = await mine.getAttribute('data-comment-id');
    // Another member replies by the API; it shows on the next load.
    await B.c.rpc('sa_proposal_comment', { p_id: P1, p_body: 'Welcome. _Italic_ reply.', p_parent: cid });
    await p.reload();
    await p.locator('[data-discussion]').waitFor();
    await p.waitForTimeout(1200);
    const theirs = p.locator(`[data-comment-id="${cid}"] .pc-kids [data-comment-id]`);
    check((await theirs.count()) === 1 && (await theirs.locator('em', { hasText: 'Italic' }).count()) === 1, "another member's reply shows under it");
    // Edit in the page.
    await p.locator(`[data-comment-id="${cid}"] > .pc-acts [data-comment-edit]`).click();
    await p.locator(`[data-comment-id="${cid}"] [data-md-input]`).fill('First from the page, edited.');
    await p.locator(`[data-comment-id="${cid}"] [data-comment-save]`).click();
    await p.waitForTimeout(1200);
    check(sql(`select body || '|' || (edited_at is not null) from public.sa_proposal_comments where id = '${cid}'`) === 'First from the page, edited.|true'
      && (await p.locator(`[data-comment-id="${cid}"] > .pc-head [data-edited]`).count()) === 1, 'edited in the page: saved, marked edited');
    check((await p.locator(`[data-comment-id="${cid}"] .pc-kids [data-comment-edit]`).count()) === 0 && (await p.locator(`[data-comment-id="${cid}"] .pc-kids [data-comment-delete]`).count()) === 0,
      "no Edit or Delete on someone else's reply for a member");
    // A lead's removal shows in its place after the next load.
    await L.c.rpc('sa_proposal_comment_delete', { p_comment: cid, p_reason: 'Testing removal' });
    await p.reload();
    await p.locator('[data-discussion]').waitFor();
    await p.waitForTimeout(1200);
    check((await p.locator(`[data-comment-id="${cid}"] > .pc-head [data-comment-gone]`).innerText()) === 'Removed by a lead: Testing removal' && (await theirs.count()) === 1,
      'a lead\'s removal shows in its place; the reply under it stays');
    check((await p.evaluate(() => window.__xss)) === 0 && !errors.length, `nothing ran, no page errors${errors.length ? `: ${errors.join(' | ')}` : ''}`);

    // A deleted proposal takes its discussion with it.
    sql(`delete from public.sa_proposals where id in ('${P1}', '${P2}')`);
    check(sql(`select (select count(*) from public.sa_proposal_comments where proposal_id in ('${P1}','${P2}')) + (select count(*) from public.sa_proposal_comment_edits where proposal_id in ('${P1}','${P2}')) + (select count(*) from public.sa_proposal_deleted_comments where proposal_id in ('${P1}','${P2}'))`) === '0',
      'deleting a proposal deletes its comments and their private copies');
  } finally {
    sql(`delete from public.sa_proposals where id in ('${P1}', '${P2}')`);
    for (const e of emails) sql(`delete from auth.users where email = '${e}'`);
    if (br) await br.close();
    if (srv) srv.kill();
    if (out) fs.rmSync(out, { recursive: true, force: true });
  }
  console.log(failed ? `\n${failed} FAILED` : '\nall ok');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
