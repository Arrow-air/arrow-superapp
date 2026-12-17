// How long the editor's waits usually take, for honest progress text: what is happening, about how
// long it usually takes, and how long it has taken so far. Never a percentage we don't know.
//
// Measured Dec 16 2026 on Hex's Mac mini (Apple silicon) in Chrome, SolidCraft 0.66.0, on the local
// real-editor stack (arrow-cad stage.py, loopback), so these are SolidCraft's own work. A slower
// computer takes longer; past the usual time the text says so. Downloads aren't here: the editor
// shows the engine's megabytes as they arrive instead (89 MB took 21 s from the ranch).
export const typicalSeconds = {
  start: 3,       // starting the engine once downloaded or cached (1.6-2.3 s measured)
  practice: 1,    // the sample plate in a running editor (0.1-0.4 s measured)
  airframe: 5,    // the whole airframe from its cache (4.3-4.6 s measured)
  // A section opened in place in the assembly (bridge 'assembly') in a running editor. The other
  // section is rebuilt beside it for reference, so Mounts and guides waits on Frame's 8 MB STEP too.
  sections: {
    frame: 40,                // 37.6-41.0 s measured
    'mounts-and-guides': 35,  // 34.3-35.5 s measured
  } as Record<string, number>,
};

// " · usually about 40 s · 12 s so far", " · 3 s so far" with nothing measured, or
// " · taking longer than usual · 75 s so far" well past the usual time.
export function waitText(elapsedSeconds: number, usualSeconds?: number): string {
  const elapsed = Math.max(0, Math.floor(elapsedSeconds));
  const sofar = elapsed + ' s so far';
  if (!usualSeconds) return elapsed >= 2 ? ' · ' + sofar : '';
  if (elapsed > usualSeconds * 1.5 + 10) return ' · taking longer than usual · ' + sofar;
  return ' · usually about ' + usualSeconds + ' s' + (elapsed >= 2 ? ' · ' + sofar : '');
}

export function megabytes(bytes: number): string {
  return Math.round(bytes / 1e6) + ' MB';
}
