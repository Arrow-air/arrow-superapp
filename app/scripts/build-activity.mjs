// Recent pull requests across Arrow's project repos, for the home dashboard's
// Activity (Gavin, Dec 11). Merged and open ones; closed-unmerged are left
// out. Each carries the project it belongs to. Read-only: `gh pr list`.
//   node scripts/build-activity.mjs
import { writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
/** Repo → the superapp project its work shows under. */
const REPOS = {
  'project-quiver': 'quiver',
  'payload-systems': 'quiver',
  'project-longshot': 'longshot',
  'project-caribou': 'caribou',
  'project-spearhead': 'spearhead',
};
const PER_REPO = 20;

const prs = [];
for (const [repo, project] of Object.entries(REPOS)) {
  const raw = JSON.parse(
    execFileSync('gh', ['pr', 'list', '-R', `Arrow-air/${repo}`, '--state', 'all', '--limit', String(PER_REPO),
      '--json', 'number,title,state,author,url,updatedAt,mergedAt,createdAt'], { maxBuffer: 64e6 }).toString(),
  );
  for (const p of raw) {
    if (p.state === 'CLOSED') continue;
    prs.push({
      repo,
      project,
      number: p.number,
      title: p.title,
      state: p.state === 'MERGED' ? 'merged' : 'open',
      author: p.author?.login ?? null,
      url: p.url,
      at: p.mergedAt ?? p.createdAt,
    });
  }
}
prs.sort((a, b) => b.at.localeCompare(a.at));
writeFileSync(join(here, '..', 'src', 'data', 'generated', 'activity.json'), JSON.stringify({ generatedAt: new Date().toISOString(), prs }, null, 1));
console.log(`activity PRs ${prs.length} from ${Object.keys(REPOS).length} repos`);
