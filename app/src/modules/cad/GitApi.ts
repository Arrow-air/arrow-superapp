// Browser side of the same-origin /api/cad/github/ gateway (scripts/cad/github-gateway.mjs).
import type { ReviewPictures } from '../../../scripts/cad/review-pictures.mjs';

export interface Pull {
  number: number; title: string; url: string; head_sha: string;
  // A proposal just opened through Arrow's publisher (scripts/cad/publishing.mjs):
  mode?: 'managed' | 'personal';
  /** The PR's 3D review page in this app, also linked from the PR description. */
  review_url?: string | null;
  /** GitHub waits for a maintainer to start the checks (first-time contributor). */
  first_pr?: boolean;
  labels?: string[];
  /** How many pictures of the change its description shows (publishing.mjs). */
  picture_count?: number;
}
export interface Review extends Pull {
  name: string; path?: string; base_sha: string; before: string | null; after: string;
  /** Pictures of the change from the description, only those Arrow stored (review-pictures.mjs). */
  pictures?: ReviewPictures | null;
}
export interface Index { staleAt?:number; repo: string; base_sha: string; designs: { name: string; path: string }[]; pulls: Pull[] }
export interface Check { name: string; status: string; conclusion: string | null; url: string | null }
export interface PullStatus {
  number: number; url: string; title: string; author: string; draft: boolean; state: 'open' | 'closed' | 'merged';
  head_sha: string; head_label: string; base_ref: string; mergeable_state: string;
  changed_files: number; commits: number; updated_at: string | null;
  links: { conversation: string; files: string; checks: string; commits: string };
  reviews: { user: string; state: string; commit_id: string | null; current: boolean; submitted_at: string | null; url: string | null; body: string }[] | null;
  comments: { user: string; body: string; created_at: string | null; url: string | null }[] | null;
  comments_total: number;
  checks: Check[] | null;
  statuses: { state: string; contexts: { context: string; state: string; description: string; url: string | null }[] } | null;
}
export type Verdict = 'comment' | 'review' | 'approve' | 'request_changes';
/** The gateway's session: who is connected and what this site allows. */
export interface Auth {
  configured: boolean; login: string | null; personalFork?: boolean; dual?: boolean; pilot?: boolean; reviewer?: boolean;
  /** Comments and reviews posted here can carry images (review-images.mjs). */
  images?: boolean;
}
export interface Posted { event: Verdict; head_sha: string; url: string; moved: boolean }

export async function gh<T>(project: string, action: string, args: Record<string, unknown> = {}): Promise<T> {
  const headers:Record<string,string>={'Content-Type':'application/json'};
  // The publisher reads the Arrow sign-in for these: publishing options, the CLA, and managed submissions.
  if(action==='publish-options'||action==='accept-cla'||((action==='publish'||action==='check')&&args.mode==='managed')){
    const {sb}=await import('../../lib/backend');
    const token=(await sb?.auth.getSession())?.data.session?.access_token;
    if(token)headers.Authorization='Bearer '+token;
  }
  const res = await fetch('/api/cad/github/' + action, {
    method: 'POST', credentials: 'same-origin',
    headers, redirect:'error', body: JSON.stringify({ project, ...args }),
  });
  if (!res.headers.get('Content-Type')?.includes('application/json')) throw Error('Arrow’s GitHub gateway is not connected.');
  const data = await res.json();
  if (!res.ok) throw Error(data.error || 'GitHub request failed.');
  return data;
}
