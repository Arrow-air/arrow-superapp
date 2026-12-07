// The wallet link against a real Supabase: GoTrue's Sign in with Ethereum
// checks each signature, the migrations do the rest. Needs a local stack with
// every migration in supabase/migrations, Ethereum sign-in on and the
// before-user-created hook pointed at sa_hook_before_user_created (README,
// "ARROW and wallets"). Never run it against the shared Supabase: it makes
// and deletes accounts.
//   SUPA=http://127.0.0.1:56321 ANON=sb_publishable_... SERVICE=sb_secret_... DB=postgresql://... SITE=http://localhost:4318 node e2e/wallet-local.cjs
const { createClient } = require('@supabase/supabase-js');
const { generatePrivateKey, privateKeyToAccount } = require('viem/accounts');
const { createSiweMessage } = require('viem/siwe');
const { execFileSync } = require('node:child_process');

const { SUPA, ANON, SERVICE, DB } = process.env;
const SITE = process.env.SITE ?? 'http://localhost:4318';
if (!SUPA || !ANON || !SERVICE || !DB) { console.error('Set SUPA, ANON, SERVICE and DB'); process.exit(2); }
if (!/^https?:\/\/(127\.0\.0\.1|localhost)[:/]/.test(SUPA)) { console.error('Local stacks only'); process.exit(2); }

let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++; };
const client = () => createClient(SUPA, ANON, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
const admin = createClient(SUPA, SERVICE, { auth: { persistSession: false, autoRefreshToken: false } });
const sql = (q) => execFileSync('psql', [DB, '-X', '-A', '-t', '-v', 'ON_ERROR_STOP=1', '-c', q], { encoding: 'utf8' }).trim();
const host = new URL(SITE).host;
const nonce = () => Math.random().toString(36).slice(2, 12) + Math.random().toString(36).slice(2, 8);

function message(account, statement, issuedAt = new Date()) {
  return createSiweMessage({ domain: host, address: account.address, statement, uri: `${SITE}/`, version: '1', chainId: 1, nonce: nonce(), issuedAt });
}
async function signedIn(account, statement, issuedAt) {
  const msg = message(account, statement, issuedAt);
  const signature = await account.signMessage({ message: msg });
  const c = client();
  const { data, error } = await c.auth.signInWithWeb3({ chain: 'ethereum', message: msg, signature });
  return { c, msg, signature, user: data?.user ?? null, error };
}
async function member(tag) {
  const c = client();
  const email = `wallet-${tag}-${Date.now()}@example.test`;
  const { data, error } = await c.auth.signUp({ email, password: 'wallet-test-password-1' });
  if (error) throw new Error(`sign-up: ${error.message}`);
  const { error: je } = await c.rpc('sa_join');
  if (je) throw new Error(`sa_join: ${je.message}`);
  return { c, id: data.user.id, email };
}
const linkStatement = (code) => `Link this wallet's ARROW to my Arrow account. Code ${code}`;
async function link(owner, account) {
  const { data: code, error: se } = await owner.c.rpc('sa_wallet_link_start');
  if (se) throw new Error(`start: ${se.message}`);
  const s = await signedIn(account, linkStatement(code));
  if (s.error) return { code, ...s };
  const fin = await s.c.rpc('sa_wallet_link_finish', { p_code: code, p_message: s.msg, p_signature: s.signature });
  return { code, ...s, fin };
}

(async () => {
  const a = await member('a');
  const b = await member('b');
  const wallet = privateKeyToAccount(generatePrivateKey());
  const addr = wallet.address.toLowerCase();

  // A wallet nobody linked can't make an account.
  const stranger = await signedIn(privateKeyToAccount(generatePrivateKey()), 'Sign in to Arrow');
  check(!!stranger.error && /No Arrow account has this wallet/.test(stranger.error.message), `an unlinked wallet's sign-in is refused (${stranger.error?.message})`);
  const before = Number(sql(`select count(*) from auth.users`));

  // Link: code, signature through GoTrue, finish as the wallet.
  const l = await link(a, wallet);
  check(!l.error, `GoTrue accepts the signed link message${l.error ? `: ${l.error.message}` : ''}`);
  check(!l.fin?.error && l.fin?.data?.address === addr && l.fin?.data?.user_id === a.id, `finish links the wallet to account A${l.fin?.error ? `: ${l.fin.error.message}` : ''}`);
  const tempId = l.user?.id;
  check(!!tempId && tempId !== a.id, 'GoTrue signed the throwaway client in as a separate wallet account');
  check(sql(`select count(*) from auth.users where id = '${tempId}'`) === '0', 'that throwaway account is gone');
  check(sql(`select count(*) from public.user_profiles where id = '${tempId}'`) === '0', 'so is the flights profile its creation made');
  check(Number(sql(`select count(*) from auth.users`)) === before, 'no account left over');
  check(sql(`select user_id from auth.identities where provider = 'web3' and lower(provider_id) = 'web3:ethereum:${addr}'`) === a.id, "the wallet's identity now belongs to A");
  check(sql(`select raw_app_meta_data->'providers' ? 'web3' from auth.users where id = '${a.id}'`) === 't', "A's providers list web3");
  const row = sql(`select user_id || '|' || (unlinked_at is null) || '|' || (position('${l.code}' in message) > 0) || '|' || signature from public.sa_wallet_links where address = '${addr}'`);
  check(row === `${a.id}|true|true|${l.signature.toLowerCase()}`, 'the link is open, with the signed message and signature as evidence');
  const st = sql(`select coalesce(identity_data->>'statement', identity_data #>> '{custom_claims,statement}') from auth.identities where lower(provider_id) = 'web3:ethereum:${addr}'`);
  check(st.includes(l.code), `GoTrue kept the verified statement on the identity (${st.slice(0, 40)}...)`);

  // Anyone can read who holds which wallet; nobody can write it or the codes.
  const anon = client();
  const { data: pub } = await anon.from('sa_wallet_links_public').select('address,user_id,signature').eq('address', addr);
  check(pub?.length === 1 && pub[0].user_id === a.id, 'the link is public');
  // The signature is the same credential GoTrue accepts for sign-in, so it is
  // withheld while the message is still fresh; only who-holds-what is public now.
  check(pub?.[0]?.signature == null, 'a fresh link withholds its signature (nothing to replay)');
  const base = await anon.from('sa_wallet_links').select('signature').eq('address', addr);
  check(!!base.error || (base.data?.length ?? 0) === 0, 'the base sa_wallet_links table is not anon-readable');
  sql(`update public.sa_wallet_links set linked_at = now() - interval '20 minutes' where address = '${addr}'`);
  const { data: aged } = await anon.from('sa_wallet_links_public').select('signature').eq('address', addr);
  check(aged?.[0]?.signature === l.signature.toLowerCase(), 'past the replay window the signature is public and checkable');
  sql(`update public.sa_wallet_links set linked_at = now() where address = '${addr}'`);
  const { error: ins } = await anon.from('sa_wallet_links').insert({ address: '0x' + '1'.repeat(40), user_id: a.id, message: 'x', signature: '0x' + 'a'.repeat(130) });
  check(!!ins, 'nobody inserts a link through the API');
  const { data: codes } = await a.c.from('sa_wallet_link_codes').select('*');
  check(!codes || codes.length === 0, 'codes are not readable');
  const { error: anonStart } = await anon.rpc('sa_wallet_link_start');
  check(!!anonStart, 'signed out, no code');

  // From now on Sign in with Ethereum opens A.
  const again = await signedIn(wallet, 'Sign in to Arrow');
  check(!again.error && again.user?.id === a.id, `the wallet signs in as A${again.error ? `: ${again.error.message}` : ''}`);
  const { data: joined, error: je } = await again.c.rpc('sa_join');
  check(!je && joined?.user_id === a.id, 'and A joins the workspace as before');

  // A code works once, within 10 minutes, for the message that carries it.
  const w2 = privateKeyToAccount(generatePrivateKey());
  const { data: code2 } = await a.c.rpc('sa_wallet_link_start');
  const s2 = await signedIn(w2, linkStatement(code2));
  const reuse = await s2.c.rpc('sa_wallet_link_finish', { p_code: l.code, p_message: s2.msg, p_signature: s2.signature });
  check(!!reuse.error && /expired/.test(reuse.error.message), 'a used code is refused');
  const other = await b.c.rpc('sa_wallet_link_start');
  const wrong = await s2.c.rpc('sa_wallet_link_finish', { p_code: other.data, p_message: s2.msg, p_signature: s2.signature });
  check(!!wrong.error && /different message/.test(wrong.error.message), `another account's code is refused for this signature (${wrong.error?.message})`);
  const forged = await s2.c.rpc('sa_wallet_link_finish', { p_code: code2, p_message: s2.msg.replace("my Arrow account", "someone's account"), p_signature: s2.signature });
  check(!!forged.error && /isn't the message/.test(forged.error.message), 'evidence that differs from the signed statement is refused');
  const fin2 = await s2.c.rpc('sa_wallet_link_finish', { p_code: code2, p_message: s2.msg, p_signature: s2.signature });
  check(!fin2.error && fin2.data?.user_id === a.id, 'a second wallet links to the same account');
  const old = privateKeyToAccount(generatePrivateKey());
  const { data: code3 } = await a.c.rpc('sa_wallet_link_start');
  const stale = await signedIn(old, linkStatement(code3), new Date(Date.now() - 11 * 60 * 1000));
  check(!!stale.error, `a message signed 11 minutes ago is refused by GoTrue (${stale.error?.message})`);
  sql(`update public.sa_wallet_link_codes set created_at = now() - interval '11 minutes' where code = '${code3}'`);
  const late = await signedIn(old, linkStatement(code3));
  check(!!late.error, 'an expired code makes no wallet account either (the hook)');

  // A wallet moves between accounts by its own signature.
  const mv = await link(b, wallet);
  check(!mv.error && !mv.fin?.error && mv.fin?.data?.user_id === b.id, `the wallet moves to B by signing B's code${mv.fin?.error ? `: ${mv.fin.error.message}` : ''}`);
  check(mv.user?.id === a.id, '(its signature opened A, the account that held it)');
  check(sql(`select count(*) from auth.users where id = '${a.id}'`) === '1', 'A stays: only a throwaway account is deleted');
  check(sql(`select string_agg(user_id::text || ':' || (unlinked_at is null), ',' order by id) from public.sa_wallet_links where address = '${addr}'`) === `${a.id}:false,${b.id}:true`, "A's link closed, B's open: history kept");
  const asB = await signedIn(wallet, 'Sign in to Arrow');
  check(asB.user?.id === b.id, 'the wallet now signs in as B');

  // Unlinking: the link closes and the wallet stops opening the account.
  const { error: ue } = await b.c.rpc('sa_wallet_unlink', { p_address: wallet.address });
  check(!ue, `B unlinks it${ue ? `: ${ue.message}` : ''}`);
  check(sql(`select count(*) from public.sa_wallet_links where address = '${addr}' and unlinked_at is null`) === '0', 'no open link');
  check(sql(`select count(*) from auth.identities where lower(provider_id) = 'web3:ethereum:${addr}'`) === '0', 'no wallet identity');
  const gone = await signedIn(wallet, 'Sign in to Arrow');
  check(!!gone.error, 'and the wallet no longer signs in');
  const { error: ue2 } = await a.c.rpc('sa_wallet_unlink', { p_address: w2.address });
  check(!ue2, 'A unlinks its second wallet');
  const notMine = await a.c.rpc('sa_wallet_unlink', { p_address: wallet.address });
  check(!!notMine.error, "no one unlinks a wallet that isn't theirs");

  // Without the hook a wallet account can exist; it can't join, and it can remove itself.
  const lone = privateKeyToAccount(generatePrivateKey());
  sql(`alter function public.sa_hook_before_user_created(jsonb) rename to sa_hook_before_user_created_off`);
  sql(`create function public.sa_hook_before_user_created(event jsonb) returns jsonb language sql as $$ select '{}'::jsonb $$; grant execute on function public.sa_hook_before_user_created(jsonb) to supabase_auth_admin`);
  try {
    const s = await signedIn(lone, 'Sign in to Arrow');
    check(!s.error && !!s.user, 'with the hook off, GoTrue makes the wallet an account');
    const j = await s.c.rpc('sa_join');
    check(!!j.error && j.error.hint === 'wallet_not_linked', 'sa_join refuses it (hint wallet_not_linked)');
    const d = await s.c.rpc('sa_wallet_discard');
    check(!d.error && sql(`select count(*) from auth.users where id = '${s.user.id}'`) === '0', 'sa_wallet_discard removes it');
    const dm = await a.c.rpc('sa_wallet_discard');
    check(!!dm.error, 'a member account is never discarded');
  } finally {
    sql(`drop function public.sa_hook_before_user_created(jsonb); alter function public.sa_hook_before_user_created_off(jsonb) rename to sa_hook_before_user_created`);
  }

  // Email sign-up still works with the hook on.
  const c = await member('c');
  check(!!c.id, 'email sign-ups pass the hook');

  for (const u of [a.id, b.id, c.id]) await admin.auth.admin.deleteUser(u);
  console.log(failed ? `\n${failed} failed` : '\nall passed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
