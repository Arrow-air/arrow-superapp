// The one SolidCraft release Arrow runs: the embedded editor, the geometry checker, CI and this
// app all read solidcraft.json (next to this file). A design saved by that release or an older
// one is accepted; a newer one waits for Arrow's daily upgrade. See README.md, "SolidCraft version".
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const PIN_FILE = new URL('./solidcraft.json', import.meta.url);
export const CLI_PLATFORMS = ['linux-x86_64', 'linux-aarch64', 'macos-aarch64'];

const RELEASE = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/; // stable releases only
const SHA256 = /^[0-9a-f]{64}$/;
const IMAGE = /^[a-z0-9.-]+(\/[a-z0-9._-]+)+$/; // registry/name, without a tag or digest
const FORMAT = /^solidcraft\/([1-9][0-9]{0,8})$/;

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const hasExactly = (value, keys) => isObject(value) && Object.keys(value).sort().join() === [...keys].sort().join();

// Everything wrong with a parsed solidcraft.json. An empty list means it is valid.
export function pinProblems(pin) {
  if (!hasExactly(pin, ['version', 'format', 'web', 'cli'])) return ['the pin needs exactly these keys: version, format, web, cli'];
  const problems = [];
  if (typeof pin.version !== 'string' || !RELEASE.test(pin.version)) {
    problems.push('version must be a stable release number such as "0.65.0"');
  }
  if (!Number.isSafeInteger(pin.format) || pin.format < 1) {
    problems.push('format must be the N of the newest "solidcraft/N" this release saves (a whole number, 1 or more)');
  }
  if (!hasExactly(pin.web, ['image', 'digest'])) {
    problems.push('web needs exactly these keys: image, digest');
  } else {
    if (typeof pin.web.image !== 'string' || !IMAGE.test(pin.web.image)) {
      problems.push('web.image must be an image name without a tag, such as "ghcr.io/tangency-labs/solidcraft-web"');
    }
    if (typeof pin.web.digest !== 'string' || !/^sha256:[0-9a-f]{64}$/.test(pin.web.digest)) {
      problems.push('web.digest must be "sha256:" followed by 64 lowercase hex digits');
    }
  }
  if (!hasExactly(pin.cli, CLI_PLATFORMS)) {
    problems.push(`cli needs exactly these keys: ${CLI_PLATFORMS.join(', ')}`);
  } else {
    for (const platform of CLI_PLATFORMS) {
      if (typeof pin.cli[platform] !== 'string' || !SHA256.test(pin.cli[platform])) {
        problems.push(`cli.${platform} must be the release archive's SHA-256 (64 lowercase hex digits)`);
      }
    }
  }
  return problems;
}

export function readPin(file = PIN_FILE) {
  const pin = JSON.parse(readFileSync(file, 'utf8'));
  const problems = pinProblems(pin);
  if (problems.length) throw new Error(`${fileURLToPath(file)} is invalid: ${problems.join('; ')}`);
  return pin;
}

export const pin = readPin();

// N for a "solidcraft/N" format value, or null when the value is not a SolidCraft format.
export function formatNumber(format) {
  const match = typeof format === 'string' ? FORMAT.exec(format) : null;
  return match ? Number(match[1]) : null;
}

export const supportedFormats = (current = pin) => `solidcraft/1 to solidcraft/${current.format}`;

export function newerFormatMessage(label, number, current = pin) {
  return `${label} was saved by a newer SolidCraft (format ${number}). Arrow runs SolidCraft ${current.version} ` +
    `(format ${current.format}) and updates daily. Try again after the next update, or make the change in the browser editor.`;
}

// The format check. Returns N when the pinned SolidCraft can open a "solidcraft/N" design, otherwise
// throws make(message): a newer format names both releases, anything else is not a SolidCraft design.
export function checkFormat(format, label = 'This design', make = (message) => new Error(message), current = pin) {
  const number = formatNumber(format);
  if (number === null) throw make(`${label}: must be SolidCraft JSON (format ${supportedFormats(current)})`);
  if (number > current.format) throw make(newerFormatMessage(label, number, current));
  return number;
}

function releaseParts(version) {
  const match = typeof version === 'string' ? RELEASE.exec(version) : null;
  return match ? match.slice(1).map(Number) : null;
}

// True when version is the pinned release or a later one. The checker is upgraded before the app
// (README.md, "Daily upgrades"), so for a few minutes a day it may already run the next release.
export function pinnedOrNewer(version, current = pin) {
  const candidate = releaseParts(version);
  const pinned = releaseParts(current.version);
  if (!candidate) return false;
  for (let i = 0; i < 3; i++) {
    if (candidate[i] !== pinned[i]) return candidate[i] > pinned[i];
  }
  return true;
}
