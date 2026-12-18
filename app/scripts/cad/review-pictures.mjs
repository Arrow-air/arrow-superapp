// Pictures of a change and images in review comments, as Arrow hosts them: PNG files on the
// review-images branch of Arrow's submissions fork, Arrow-air/cad-submissions-<project>. Only Arrow's
// app server writes there, and only pictures it has decoded and re-encoded itself
// (review-images.mjs), so an address of this shape is a picture Arrow made or checked.
//
// The names, the addresses and the Markdown. No Node or browser APIs: the server imports it to write
// and read pull request descriptions, the browser to show only these pictures.

export const IMAGES_BRANCH = 'review-images';
export const PICTURES_HEADING = '### Pictures of the change';
// iso: SolidCraft's home view (front right, from above). facing: the side the change faces.
export const PICTURE_VIEWS = ['iso', 'facing'];
export const PICTURE_STATES = ['before', 'after', 'overlay'];
export const PICTURE_LIMIT = PICTURE_VIEWS.length * PICTURE_STATES.length;
export const COMMENT_IMAGE_LIMIT = 5;

const PROJECTS = ['caribou', 'quiver', 'longshot'];
const VIEW_LABELS = { iso: 'iso view', facing: 'facing the change' };
const STATE_LABELS = { before: 'Before', after: 'After', overlay: 'Overlay' };
const RAW = 'https://raw.githubusercontent.com/';

export const imagesRepo = (project) => 'Arrow-air/cad-submissions-' + project;
export const viewLabel = (view) => VIEW_LABELS[view] || view;
export const stateLabel = (state) => STATE_LABELS[state] || state;

function need(ok, message) {
  if (!ok) throw Error(message);
}

/** Where a picture of a proposal lives: one folder per proposed commit, named by content. */
export function picturePath(head, view, state, sha256) {
  need(/^[0-9a-f]{40}$/.test(head) && PICTURE_VIEWS.includes(view) && PICTURE_STATES.includes(state) &&
    /^[0-9a-f]{64}$/.test(sha256), 'Unexpected picture name.');
  return 'proposals/' + head + '/' + view + '-' + state + '-' + sha256.slice(0, 16) + '.png';
}

/** Where an image attached to a comment lives: one folder per pull request, named by content. */
export function commentImagePath(number, sha256) {
  need(Number.isSafeInteger(number) && number > 0 && number < 1e7 && /^[0-9a-f]{64}$/.test(sha256), 'Unexpected image name.');
  return 'pulls/' + number + '/' + sha256.slice(0, 16) + '.png';
}

export function imageUrl(project, path) {
  need(PROJECTS.includes(project), 'Unknown project.');
  return RAW + imagesRepo(project) + '/' + IMAGES_BRANCH + '/' + path;
}

const HOSTED = new RegExp('^' + RAW.replace(/[./]/g, '\\$&') + 'Arrow-air/cad-submissions-(' + PROJECTS.join('|') + ')/' +
  IMAGES_BRANCH + '/(?:proposals/([0-9a-f]{40})/(' + PICTURE_VIEWS.join('|') + ')-(' + PICTURE_STATES.join('|') +
  ')-[0-9a-f]{16}|pulls/([1-9][0-9]{0,6})/[0-9a-f]{16})\\.png$');

/**
 * What an address names, when it is one Arrow wrote (for this project, if given); otherwise null.
 * kind 'picture': a picture of a proposed commit; kind 'comment': an image attached to a comment.
 */
export function hostedImage(url, project) {
  if (typeof url !== 'string' || url.length > 300) return null;
  const m = HOSTED.exec(url);
  if (!m || (project !== undefined && m[1] !== project)) return null;
  return m[2]
    ? { project: m[1], kind: 'picture', head: m[2], view: m[3], state: m[4] }
    : { project: m[1], kind: 'comment', number: Number(m[5]) };
}

// Plain text for a note in the description: no Markdown, HTML, mentions or links.
const plain = (s, n = 80) => String(s ?? '').replace(/[^\p{L}\p{N} ._'’()\-/]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, n).trim();

/**
 * The section of a pull request description: a table of Before, After and Overlay, one row per
 * view, and one line saying what they show. pictures: [{view, state, path}].
 * linked: {part, of} when the change is to a part placed `of` times and one placement is framed.
 */
export function picturesSection({ project, head, pictures, linked = null }) {
  need(/^[0-9a-f]{40}$/.test(head) && Array.isArray(pictures) && pictures.length, 'No pictures.');
  const lines = [PICTURES_HEADING, '', '| Before | After | Overlay |', '| --- | --- | --- |'];
  for (const view of PICTURE_VIEWS) {
    const row = PICTURE_STATES.map((state) => {
      const p = pictures.find((x) => x.view === view && x.state === state);
      return p ? '![' + stateLabel(state) + ', ' + viewLabel(view) + '](' + imageUrl(project, p.path) + ')' : ' ';
    });
    if (row.some((cell) => cell !== ' ')) lines.push('| ' + row.join(' | ') + ' |');
  }
  const notes = [];
  const part = linked && plain(linked.part);
  if (part && Number.isSafeInteger(linked.of) && linked.of > 1) notes.push(part + ': 1 of ' + linked.of + ' placements shown.');
  notes.push('Overlay: orange or green is the new shape, red the old one, grey the other parts.',
    'Made by Arrow Shared CAD from display meshes at ' + head.slice(0, 12) + '. Not a drawing: open Review in 3D for the model.');
  lines.push('', '<sub>' + notes.join(' ') + '</sub>');
  return lines.join('\n');
}

/**
 * The pictures in a pull request description's "Pictures of the change" section: only addresses
 * Arrow wrote for this project, all of one proposed commit, at most one per view and state.
 * Null when there are none (a pull request opened on GitHub, or a description edited to drop them).
 */
export function readPictures(body, project) {
  if (typeof body !== 'string') return null;
  const lines = body.slice(0, 65536).split(/\r?\n/);
  const start = lines.findIndex((line) => line.trim() === PICTURES_HEADING);
  if (start < 0) return null;
  const found = [];
  for (const line of lines.slice(start + 1)) {
    if (/^\s{0,3}#{1,6}\s/.test(line) || /^\s{0,3}-{3,}\s*$/.test(line)) break;
    for (const m of line.matchAll(/!\[[^\]\n]{0,200}\]\(([^()\s]{1,300})\)/g)) {
      const image = hostedImage(m[1], project);
      if (image?.kind === 'picture') found.push({ url: m[1], ...image });
    }
  }
  if (!found.length) return null;
  const head = found[0].head;
  const images = [];
  for (const p of found) {
    if (p.head !== head || images.some((x) => x.view === p.view && x.state === p.state)) continue;
    images.push({ url: p.url, view: p.view, state: p.state });
  }
  return { head, images: images.slice(0, PICTURE_LIMIT) };
}

/** Markdown for images attached to a comment, one per line. paths: commentImagePath()s. */
export function commentImagesMarkdown(project, paths) {
  return paths.map((path, i) => '![Image ' + (i + 1) + '](' + imageUrl(project, path) + ')').join('\n');
}
