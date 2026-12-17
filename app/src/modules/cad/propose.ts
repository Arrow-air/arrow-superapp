// What the publisher (scripts/cad/publishing.mjs, route publish-options) says about the two ways to
// propose a change, for PublishChoice.vue and GithubSetup.vue.

// "Use my GitHub account": the next step, and where each step stands.
export interface GithubPath {
  state: 'connect' | 'restricted' | 'cla' | 'create' | 'install' | 'conflict' | 'unavailable' | 'ready';
  /** Arrow's CLA list for the connected login; null before GitHub is connected. */
  cla: 'signed' | 'unsigned' | 'unavailable' | null;
  fork?: 'missing' | 'ok' | 'conflict' | 'unknown';
  app?: 'missing' | 'ok' | 'unknown';
  /** <login>/project-<project>, the fork Arrow writes the branch to. */
  repo?: string;
  /** GitHub's install page for Arrow's app, with the account and the fork preselected. */
  install?: string;
  /** The installation's settings, when the app is installed but the fork isn't selected. */
  link?: string;
}

export interface ProposeOptions {
  pilot?: boolean;
  checkRequired?: boolean;
  openLimit?: number;
  /** "Submit through Arrow": the next thing the signed-in Arrow member needs, or ready. */
  managed: 'ready' | 'sign-in' | 'disabled' | 'restricted' | 'join' | 'cla' | 'unavailable';
  /** How a PR through Arrow can credit them: their Arrow name (null if it can't be published) or a tag. */
  credit: { name: string | null; anonymous: string } | null;
  /** Arrow-air/cad-submissions-<project>, where Arrow's app writes the branch. */
  repo: string;
  /** The connected GitHub account. */
  login: string | null;
  personal: GithubPath;
  /** This site can store pictures of the change for the description (Arrow's GitHub App is set up). */
  pictures?: boolean;
}

export type ProposePath = 'arrow' | 'github';

export const creditLine = (credit: string) => 'Proposed by ' + credit + ' via Arrow Shared CAD.';
