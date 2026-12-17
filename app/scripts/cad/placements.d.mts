// Types for placements.mjs, which the desktop import (src/modules/cad/DesktopFile.ts) uses.
export interface LayoutChanges {
  independent: [number, number][];
  parts: number[];
  placements: number[];
  moved: number[];
  unlocked: number[];
  joints: number[];
}
export declare const LAYOUT: string;
export declare const IDENTITY: number[][];
export declare function equal(a: unknown, b: unknown): boolean;
export declare function rigid(t: unknown): boolean;
export declare function layoutChanges(base: object, doc: object): LayoutChanges;
