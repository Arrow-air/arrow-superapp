// GitHub mode for mcp.mjs (SA_CAD_GITHUB=1): shared SolidCraft designs kept in each project's GitHub
// repository. The GitHub work is github.mjs (githubCad({token}).call(action, args)); this file only
// defines the four MCP tools, checks arguments before anything leaves the machine, and shapes replies.
// Caribou sections reference immutable geometry by hash; cad_propose checks them against the base
// section here too (lib.mjs sectionRefs/sameGeometry), before github.mjs repeats the checks.
import { GITHUB_PROJECTS, HASHED_PROJECTS, SaCadError, applyEdits, checkDocument, githubProject, sameGeometry, sectionRefs, sha256, text } from './lib.mjs';

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SHA_RE = /^[0-9a-f]{40}$/;
const bad = (msg) => new SaCadError('invalid_argument', msg);
const contract = (msg) => new SaCadError('contract', `github.mjs reply breaks the contract: ${msg}`);

function slug(v) {
  if (typeof v !== 'string' || v.length > 80 || !SLUG_RE.test(v)) {
    throw bad('name must be a design slug from cad_list: lowercase kebab-case without extension, like arm-bracket');
  }
  return v;
}
function sha(v, field) {
  if (typeof v !== 'string' || !SHA_RE.test(v)) throw bad(`${field} must be a full commit sha (40 lowercase hex characters)`);
  return v;
}
function prNumber(v) {
  if (!Number.isSafeInteger(v) || v < 1) throw bad('number must be a pull request number (a positive integer)');
  return v;
}
// Editable SolidCraft document: the serialized JSON text, never the ZIP package.
function editable(doc) {
  if (typeof doc === 'string' && (doc.startsWith('PK\u0003\u0004') || doc.startsWith('UEsDB'))) {
    throw bad('document looks like a ZIP archive; send the editable SolidCraft JSON text');
  }
  checkDocument(doc);
  return doc;
}
const info = (doc) => ({ bytes: Buffer.byteLength(doc, 'utf8'), sha256: sha256(doc) });
const readDoc = (r) => {
  if (!r || typeof r !== 'object' || typeof r.document !== 'string') throw contract('read must return {document: string, sha, path}');
  return r;
};

const obj = (properties, required) => ({ type: 'object', properties, required, additionalProperties: false });
const READ = { readOnlyHint: true, openWorldHint: true };
const WRITE = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true };
const PROJECT = { type: 'string', enum: GITHUB_PROJECTS };
const NAME = { type: 'string', pattern: '^[a-z0-9]+(-[a-z0-9]+)*$', maxLength: 80, description: 'design slug from cad_list (lowercase kebab-case, no extension)' };
const SHA = (what) => ({ type: 'string', pattern: '^[0-9a-f]{40}$', description: `${what} (40 lowercase hex characters)` });

export const GITHUB_TOOLS = [
  {
    name: 'cad_list', title: 'List designs',
    description: "Lists the editable SolidCraft designs in a project's GitHub repository at the tip of its default branch (base_sha), and its open pull requests. Read-only.",
    inputSchema: obj({ project: PROJECT }, ['project']), annotations: READ,
    run: (c, a) => c.call('list', { project: githubProject(a.project) }),
  },
  {
    name: 'cad_read', title: 'Read design',
    description: 'Returns the exact SolidCraft document text (serialized JSON) of a design at a commit, normally base_sha from cad_list. The second content block is the document itself. To change it, use cad_propose with edits (exact old_text -> new_text) so every other byte stays identical.',
    inputSchema: obj({ project: PROJECT, name: NAME, sha: SHA('commit, normally base_sha from cad_list') }, ['project', 'name', 'sha']),
    annotations: READ,
    run: async (c, a) => {
      const args = { project: githubProject(a.project), name: slug(a.name), sha: sha(a.sha, 'sha') };
      const r = readDoc(await c.call('read', args));
      return { raw: r.document, summary: { project: args.project, name: args.name, sha: r.sha ?? args.sha, path: r.path ?? null, ...info(r.document) } };
    },
  },
  {
    name: 'cad_review', title: 'Review pull request',
    description: "Shows one pull request on a design: title, url, base and head commits, then the document before (at base_sha; absent when the pull request adds a new design) and after (at head_sha) as separate content blocks, in the order given by the summary's blocks. Read-only: it does not approve, comment or merge.",
    inputSchema: obj({ project: PROJECT, number: { type: 'integer', minimum: 1, description: 'pull request number from cad_list' } }, ['project', 'number']),
    annotations: READ,
    run: async (c, a) => {
      const r = await c.call('review', { project: githubProject(a.project), number: prNumber(a.number) });
      if (!r || typeof r !== 'object' || typeof r.after !== 'string' || !(r.before === null || typeof r.before === 'string')) {
        throw contract('review must return {before: string|null, after: string, ...}');
      }
      const { before, after, ...meta } = r;
      return {
        raw: before === null ? [after] : [before, after],
        summary: {
          ...meta,
          before: before === null ? null : info(before),
          after: info(after),
          changed: before !== after,
          blocks: before === null ? ['after'] : ['before', 'after'],
        },
      };
    },
  },
  {
    name: 'cad_propose', title: 'Propose change (GitHub pull request)',
    description: 'External and public: opens a real pull request on the project repository with a new version of one design. Forks the repository into the token\'s account if needed, pushes a new branch with one commit, and opens the pull request upstream. Call it only after the user has explicitly approved this exact change. It never merges; maintainers review and merge on GitHub. base_sha is the commit you read (from cad_list). Give exactly one of edits (preferred: exact old_text -> new_text replacements on the document at base_sha, applied in order, each old_text unique; every other byte is kept) or document (the complete editable SolidCraft JSON text, not a ZIP). Caribou: only existing sections change; every import feature keeps its step_blob / records_blob reference (blobs/<sha256>.step or .records) with step "" and records null, so geometry is never added, dropped or swapped here; design links and file paths are refused. Needs SA_CAD_GITHUB_TOKEN.',
    inputSchema: obj({
      project: PROJECT, name: NAME, base_sha: SHA('commit you read and edited (base_sha from cad_list)'),
      title: { type: 'string', maxLength: 160, description: 'single-line pull request title' },
      body: { type: 'string', maxLength: 20000, description: 'Markdown: what changed, why, how it was checked' },
      edits: {
        type: 'array', minItems: 1,
        description: 'exact replacements on the document at base_sha, applied in order',
        items: obj({ old_text: { type: 'string', description: 'text copied exactly from the document, unique' }, new_text: { type: 'string' } }, ['old_text', 'new_text']),
      },
      document: { type: 'string', description: 'complete SolidCraft document text (JSON object, 8 MiB max); omit when using edits' },
    }, ['project', 'name', 'base_sha', 'title']),
    annotations: WRITE,
    run: async (c, a) => {
      const args = { project: githubProject(a.project), name: slug(a.name), base_sha: sha(a.base_sha, 'base_sha') };
      const hashed = HASHED_PROJECTS.has(args.project);
      const title = text(a.title, 'title', { max: 160 });
      if (/[\r\n]/.test(title)) throw bad('title must be a single line');
      const body = a.body === undefined ? undefined : text(a.body, 'body', { max: 20000, allowEmpty: true });
      if ((a.document === undefined) === (a.edits === undefined)) throw bad('pass exactly one of edits or document');
      if (a.document !== undefined) {
        editable(a.document);
        if (hashed) sectionRefs(a.document);
      }
      if (!c.canWrite) throw new SaCadError('auth_required', 'cad_propose needs SA_CAD_GITHUB_TOKEN (a GitHub token that can fork and open pull requests)');
      let document = a.document;
      // Caribou always compares with the base section, which must exist and pass the same checks.
      if (a.edits !== undefined || hashed) {
        const base = readDoc(await c.call('read', { project: args.project, name: args.name, sha: args.base_sha }));
        if (a.edits !== undefined) {
          document = applyEdits(base.document, a.edits);
          if (document === base.document) throw bad('the edits leave the document unchanged');
          editable(document);
        } else if (document === base.document) throw bad('the document is unchanged');
        if (hashed) sameGeometry(base.document, document);
      }
      return c.call('propose', { ...args, document, title, ...(body !== undefined ? { body } : {}) });
    },
  },
];

export const GITHUB_INSTRUCTIONS = `Shared SolidCraft designs for Arrow (Quiver, Longshot, Caribou), kept in each project's GitHub repository. Workflow: cad_list (designs, base_sha, open pull requests) -> cad_read (name, sha = base_sha) -> change the document -> cad_propose with base_sha and edits (exact old_text -> new_text; keeps every other byte) -> maintainers review and merge on GitHub. cad_review shows a pull request's document before and after. cad_propose is external and public (fork if needed, new branch and commit, real pull request): use it only after the user explicitly approves the exact change. Nothing here merges. A text edit does not validate geometry; check changes with SolidCraft. Caribou designs are sections whose imported geometry is stored by hash (step_blob / records_blob): change existing sections only and keep every geometry reference exactly as read.`;

// Errors from github.mjs carry a safe message; still strip the token and never keep a stack.
export function githubSafety(token) {
  const secret = token && token.length >= 8 ? token : null;
  const clean = (s) => {
    let out = String(s ?? '');
    if (secret) out = out.split(secret).join('[redacted]');
    return out.slice(0, 2000);
  };
  const toError = (e, fallback) => {
    const message = clean((typeof e === 'string' ? e : e?.message) || `${fallback} error`);
    const code = typeof e?.code === 'string' && /^[A-Za-z][\w.-]{0,39}$/.test(e.code) ? e.code : fallback;
    return new SaCadError(code, message, Number.isInteger(e?.status) ? { status: e.status } : {});
  };
  return { clean, toError };
}

// What the tools see: call() forwards to github.mjs and turns any failure into a safe SaCadError.
export function githubClient(cad, token) {
  const { toError } = githubSafety(token);
  return {
    canWrite: !!token,
    async call(action, args) {
      try { return await cad.call(action, args); } catch (e) { throw toError(e, 'github'); }
    },
  };
}
