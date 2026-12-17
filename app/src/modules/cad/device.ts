// Where SolidCraft may run. Its engine is an 89 MB download and a few hundred MB of memory, so:
// - on a phone, editing says it works on a computer and never loads the engine;
// - the editor starts ahead of a click (EditorEngine.warm) only on a computer whose connection
//   isn't in Save-Data mode or 2G.

interface Connection { saveData?: boolean; effectiveType?: string }

function matches(query: string): boolean {
  return typeof matchMedia === 'function' && matchMedia(query).matches;
}

// A touch screen without a mouse, small in at least one direction. A narrow desktop window is not a
// phone, and neither is a tablet held upright.
export function isPhone(): boolean {
  return matches('(pointer: coarse) and (hover: none)') && (matches('(max-width: 700px)') || matches('(max-height: 500px)'));
}

export function savesData(): boolean {
  const connection = (globalThis.navigator as { connection?: Connection } | undefined)?.connection;
  return !!connection?.saveData || /(^|-)2g$/.test(connection?.effectiveType ?? '');
}

export function mayWarmEditor(): boolean {
  return typeof window !== 'undefined' && !isPhone() && !savesData();
}
