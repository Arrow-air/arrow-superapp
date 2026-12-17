// Hands the scope picked in the assembly view (Edit all, or Make this one independent) to the
// editor that opens next, and remembers whether the deployed editor bridge can make one
// placement independent. An older bridge answers 'Unknown CAD operation.' to 'capabilities'.
import { ref } from 'vue';

export interface LinkedChoice {
  section: string; sha: string; scope: 'all' | 'one';
  component: number; path: number[]; placements: number;
  part: string; title: string; instance: string;
}

let next: LinkedChoice | undefined;
// Set (or clear) right before an edit starts.
export function chooseScope(choice?: LinkedChoice) { next = choice; }
// The editor takes it once, and only for the same section at the same revision.
export function takeScope(section: string, sha?: string) {
  const choice = next;
  next = undefined;
  return choice && choice.section === section && (!sha || choice.sha === sha) ? choice : undefined;
}

const KEY = 'arrow.cad.bridge.independent';
function stored(): Record<string, boolean> {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || '{}');
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch { return {}; }
}
// Editor origin → whether its bridge has Make this one independent (unknown until it connects).
export const independentIn = ref<Record<string, boolean>>(stored());
export function learnBridge(origin: string, operations: unknown) {
  const ok = Array.isArray(operations) && operations.includes('independent');
  if (independentIn.value[origin] === ok) return;
  independentIn.value = { ...independentIn.value, [origin]: ok };
  try { localStorage.setItem(KEY, JSON.stringify(independentIn.value)); } catch { /* this tab only */ }
}
