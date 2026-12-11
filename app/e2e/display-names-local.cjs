// Display names from proof only (20261211000000_sa_join_proven_names.sql), against a real Supabase
// (a local stack, as for e2e/wallet-local.cjs; never the shared one): accounts sign up through
// GoTrue and join through the API, then one signs in on the page.
//
// API: an email sign-up whose user metadata copies a lead's GitHub record (the Dec 4 impostor)
// joins under its email's local part, and rewriting its metadata later changes nothing; an email
// address named after the lead, or after a core member, gets a suffix; a registry name saved with
// sa_save_profile replaces the email default at the next sign-in, suffixed when it's the lead's;
// an existing member's own name is kept; the lead keeps theirs; the helpers aren't callable.
// The migration run again over members who joined under the old rules renames only those who
// hold a core or lead name, and is idempotent.
// Page: the impostor signs in with email and password and the account bar shows the email name.
//   SUPA=http://127.0.0.1:56321 ANON=sb_publishable_... DB=postgresql://... SITE=http://localhost:4318 node e2e/display-names-local.cjs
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
const sqlFile = (f) => execFileSync('psql', [DB, '-X', '-A', '-t', '-q', '-v', 'ON_ERROR_STOP=1', '-f', f], { encoding: 'utf8' }).trim();
const MIGRATION = path.join(__dirname, '..', 'supabase', 'migrations', '20261211000000_sa_join_proven_names.sql');
let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++; };
const client = () => createClient(SUPA, ANON, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
const stamp = Date.now();
const tag = `zn${stamp.toString(36)}`;           // keeps this run's names apart from any other run's
const LEAD = `Lead ${tag}`;                      // the lead's display name
const LEAD_GH = `${tag}-lead`;                   // the lead's GitHub login, as an impostor would copy it
const CORE = `${tag}core`;
const PASSWORD = 'names-test-password-1';
const emails = [];
async function account(local, data) {
  const c = client();
  const email = `${local}@example.test`; emails.push(email);
  const { data: d, error } = await c.auth.signUp({ email, password: PASSWORD, options: data ? { data } : undefined });
  if (error) throw new Error(`sign-up ${email}: ${error.message}`);
  return { c, id: d.user.id, email };
}
const join = async (a) => { const r = await a.c.rpc('sa_join'); if (r.error) throw new Error(`sa_join: ${r.error.message}`); return r.data; };
const nameOf = (id) => sql(`select display_name from public.sa_members where user_id = '${id}'`);

(async () => {
  let out = null;
  let srv = null;
  let br = null;
  try {
    // The core team: a lead whose GitHub record names them, and a core member.
    const L = await account(`${tag}-l`);
    sql(`insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
      values ('${stamp}', '${L.id}', '${JSON.stringify({ sub: String(stamp), user_name: LEAD_GH, full_name: LEAD })}', 'github', now(), now(), now())`);
    await join(L);
    sql(`update public.sa_members set role = 'lead', display_name = '${LEAD}' where user_id = '${L.id}'`);
    const C = await account(`${tag}-c`);
    await join(C);
    sql(`update public.sa_members set role = 'core', display_name = '${CORE}' where user_id = '${C.id}'`);

    // The Dec 4 impostor: an email sign-up whose metadata copies the lead's GitHub record.
    const I = await account(`${tag}-imp`, { user_name: LEAD_GH, preferred_username: LEAD_GH, full_name: LEAD, name: LEAD, avatar_url: 'https://example.invalid/lead.png' });
    check(sql(`select raw_user_meta_data->>'full_name' from auth.users where id = '${I.id}'`) === LEAD, 'GoTrue stored the impostor\'s metadata as sent');
    let m = await join(I);
    check(m.display_name === `${tag}-imp` && m.github === null && m.avatar_url === null && m.role === 'member',
      `the impostor joins as "${m.display_name}": its email's local part, no login, avatar or name from metadata`);
    const upd = await I.c.auth.updateUser({ data: { full_name: LEAD, user_name: LEAD_GH } });
    check(!upd.error, 'it rewrites its metadata through the API');
    m = await join(I);
    check(m.display_name === `${tag}-imp` && m.github === null, 'and joining again changes nothing');

    // Email addresses named after the core team.
    const E1 = await account(`lead.${tag}`);
    m = await join(E1);
    check(m.display_name === `lead.${tag}-2`, `an address named after the lead joins as "${m.display_name}"`);
    const E2 = await account(CORE);
    m = await join(E2);
    check(m.display_name === `${CORE}-2`, `an address named after the core member joins as "${m.display_name}"`);

    // A registry name, saved on the person's own profile, replaces the email default.
    const R1 = await account(`${tag}-r1`);
    m = await join(R1);
    check(m.display_name === `${tag}-r1`, 'a newcomer joins under the email default');
    let r = await R1.c.rpc('sa_save_profile', { p_profile: { display_name: `Rosa ${tag}` } });
    check(!r.error, `they write their name in the registry${r.error ? `: ${r.error.message}` : ''}`);
    m = await join(R1);
    check(m.display_name === `Rosa ${tag}`, `the next sign-in names them "${m.display_name}"`);
    r = await R1.c.rpc('sa_save_profile', { p_profile: { display_name: LEAD } });
    m = await join(R1);
    check(m.display_name === `Rosa ${tag}`, 'changing the registry name to the lead\'s later doesn\'t follow');
    const R2 = await account(`${tag}-r2`);
    await join(R2);
    await R2.c.rpc('sa_save_profile', { p_profile: { display_name: LEAD.toLowerCase() } });
    m = await join(R2);
    check(m.display_name === `${LEAD.toLowerCase()}-2`, `a registry name that is the lead's gets a suffix: "${m.display_name}"`);

    // The core team keeps its names.
    check((await join(L)).display_name === LEAD && (await join(C)).display_name === CORE, 'the lead and the core member keep their names');

    // The helpers.
    for (const [fn, args] of [['sa_name_reserved', { uid: L.id, p_name: LEAD }], ['sa_member_name', { uid: L.id, p_name: LEAD }], ['sa_proven_name', { uid: L.id }], ['sa_is_email_default', { uid: L.id, p_name: LEAD }]]) {
      r = await I.c.rpc(fn, args);
      check(!!r.error && r.data == null, `${fn} isn't callable by a member (${(r.error?.message ?? '').slice(0, 50)})`);
    }

    // Members from before, named by the old rules, then the migration again.
    const O1 = await account(`${tag}-o1`);
    await join(O1);
    sql(`update public.sa_members set display_name = '${LEAD}' where user_id = '${O1.id}'`);
    const O2 = await account(`${tag}-o2`);
    await join(O2);
    sql(`update public.sa_members set display_name = 'Own Name ${tag}' where user_id = '${O2.id}'`);
    const others = sql(`select coalesce(string_agg(user_id || '=' || display_name, ',' order by user_id), '') from public.sa_members where user_id not in ('${O1.id}', '${O2.id}')`);
    sqlFile(MIGRATION);
    check(nameOf(O1.id) === `${tag}-o1`, `the migration renames an old member holding the lead's name to "${nameOf(O1.id)}"`);
    check(nameOf(O2.id) === `Own Name ${tag}`, 'and leaves a member with a name of their own alone');
    check(sql(`select coalesce(string_agg(user_id || '=' || display_name, ',' order by user_id), '') from public.sa_members where user_id not in ('${O1.id}', '${O2.id}')`) === others,
      'and nobody else');
    sqlFile(MIGRATION);
    check(nameOf(O1.id) === `${tag}-o1` && nameOf(O2.id) === `Own Name ${tag}`, 'running it twice changes nothing more');

    // The page: the impostor signs in and the account bar shows the email name.
    out = fs.mkdtempSync(path.join(os.tmpdir(), 'superapp-names-'));
    execFileSync('npx', ['vite', 'build', '--outDir', out, '--emptyOutDir'], { stdio: 'ignore', env: { ...process.env, VITE_SUPABASE_URL: SUPA, VITE_SUPABASE_PUBLISHABLE_KEY: ANON } });
    srv = spawn(path.join('node_modules', '.bin', 'serve'), ['-s', out, '-l', `tcp://0.0.0.0:${new URL(SITE).port}`, '--no-clipboard'], { stdio: 'ignore' });
    await new Promise((res) => setTimeout(res, 1500));
    br = await chromium.launch({ executablePath: exe });
    fixedPrices(br);
    const ctx = await br.newContext({ viewport: { width: 1280, height: 900 } });
    const p = await ctx.newPage();
    const errors = [];
    p.on('pageerror', (e) => errors.push(String(e)));
    await p.goto(`${SITE}/#/`);
    await p.getByRole('button', { name: 'Sign in', exact: true }).first().click();
    await p.getByRole('button', { name: 'Use email and password instead' }).click();
    await p.getByLabel('Email').fill(I.email);
    await p.getByLabel('Password').fill(PASSWORD);
    await p.locator('.dlg button.primary').click();
    await p.waitForFunction((n) => (document.querySelector('.account')?.textContent ?? '').includes(n), `${tag}-imp`, { timeout: 15000 }).catch(() => {});
    const bar = (await p.locator('.account').first().textContent()) ?? '';
    check(bar.includes(`${tag}-imp`) && !bar.includes(LEAD), `the page's account bar shows "${tag}-imp", not the lead's name`);
    check(!errors.length, `no page errors${errors.length ? `: ${errors.join(' | ')}` : ''}`);
  } finally {
    for (const e of emails) sql(`delete from auth.users where email = '${e.toLowerCase()}'`);
    if (br) await br.close();
    if (srv) srv.kill();
    if (out) fs.rmSync(out, { recursive: true, force: true });
  }
  console.log(failed ? `\n${failed} FAILED` : '\nall ok');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
