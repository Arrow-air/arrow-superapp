#!/usr/bin/env node
// Arrow Shared CAD GitHub agent. MCP stdio, no hosted app keys or shell.
import { createInterface } from 'node:readline';
import { SaCadError } from './lib.mjs';
import { GITHUB_INSTRUCTIONS, GITHUB_TOOLS, githubClient, githubSafety } from './github-tools.mjs';
import { githubCad } from './github.mjs';

const VERSION = '0.1.0';
const PROTOCOLS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
function startServer({ input = process.stdin, output = process.stdout, client, tools, instructions, safeError = null }) {
  const byName = new Map(tools.map((t) => [t.name, t]));
  let protocol = PROTOCOLS[0];
  const pending = new Set();
  const send = (m) => output.write(`${JSON.stringify(m)}\n`);
  const reply = (rid, result) => ({ jsonrpc: '2.0', id: rid, result });
  const fail = (rid, code, message) => ({ jsonrpc: '2.0', id: rid, error: { code, message } });

  async function callTool(params) {
    const tool = byName.get(params?.name);
    if (!tool) return { error: [-32602, `Unknown tool: ${params?.name}`] };
    const args = params.arguments ?? {};
    try {
      if (typeof args !== 'object' || Array.isArray(args)) throw new SaCadError('invalid_argument', 'arguments must be an object');
      const extra = Object.keys(args).filter((k) => !(k in tool.inputSchema.properties));
      if (extra.length) throw new SaCadError('invalid_argument', `unexpected argument(s): ${extra.join(', ')}`);
      const r = await tool.run(client, args);
      if (r && 'raw' in r && 'summary' in r) {
        const raws = Array.isArray(r.raw) ? r.raw : [r.raw];
        return { result: { content: [{ type: 'text', text: JSON.stringify(r.summary) }, ...raws.map((text) => ({ type: 'text', text }))] } };
      }
      const result = { content: [{ type: 'text', text: JSON.stringify(r, null, 1) }] };
      if (protocol >= '2025-06-18' && r && typeof r === 'object' && !Array.isArray(r)) result.structuredContent = r;
      return { result };
    } catch (caught) {
      const e = safeError && !(caught instanceof SaCadError) ? safeError(caught) : caught;
      const error = e instanceof SaCadError ? e.toJSON() : { code: 'internal', message: String(e?.message || e) };
      if (!(e instanceof SaCadError)) process.stderr.write(`sa-cad mcp: ${e?.stack || e}\n`);
      return { result: { content: [{ type: 'text', text: JSON.stringify({ error }) }], isError: true } };
    }
  }

  async function handle(msg) {
    if (!msg || typeof msg !== 'object' || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') {
      return msg && 'id' in msg && !('method' in msg) ? null : fail(msg?.id ?? null, -32600, 'Invalid Request');
    }
    const isRequest = 'id' in msg && msg.id !== null;
    const p = msg.params;
    switch (msg.method) {
      case 'initialize': {
        const want = p?.protocolVersion;
        protocol = PROTOCOLS.includes(want) ? want : PROTOCOLS[0];
        return reply(msg.id, {
          protocolVersion: protocol,
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: 'arrow-sa-cad', title: 'Arrow shared CAD', version: VERSION },
          instructions,
        });
      }
      case 'ping': return isRequest ? reply(msg.id, {}) : null;
      case 'tools/list':
        return reply(msg.id, { tools: tools.map(({ run, ...t }) => t) });
      case 'tools/call': {
        const r = await callTool(p);
        return r.error ? fail(msg.id, ...r.error) : reply(msg.id, r.result);
      }
      default:
        if (msg.method.startsWith('notifications/') || !isRequest) return null;
        return fail(msg.id, -32601, `Method not found: ${msg.method}`);
    }
  }

  async function onLine(line) {
    if (!line.trim()) return;
    let msg;
    try { msg = JSON.parse(line); } catch { return send(fail(null, -32700, 'Parse error')); }
    if (Array.isArray(msg)) {
      const out = (await Promise.all(msg.map(handle))).filter(Boolean);
      if (out.length) send(out);
      return;
    }
    const r = await handle(msg);
    if (r) send(r);
  }

  const rl = createInterface({ input, crlfDelay: Infinity });
  rl.on('line', (line) => {
    const job = onLine(line).catch((e) => process.stderr.write(`sa-cad mcp: ${e?.stack || e}\n`));
    pending.add(job);
    job.finally(() => pending.delete(job));
  });
  return new Promise((done) => rl.on('close', () => Promise.allSettled([...pending]).then(done)));
}


const token=process.env.SA_CAD_GITHUB_TOKEN?.trim() || undefined;
const safety=githubSafety(token);
try {
  await startServer({
    client:githubClient(githubCad({token}),token), tools:GITHUB_TOOLS, instructions:GITHUB_INSTRUCTIONS,
    safeError:e=>safety.toError(e,'github'),
  });
} catch(e) {
  process.stderr.write('CAD agent: '+safety.clean(e?.message || e)+'\n');
  process.exitCode=1;
}
