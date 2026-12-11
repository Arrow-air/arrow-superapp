import { markRaw, type Component } from 'vue';
import type { RouteLocationRaw } from 'vue-router';

// The peek panel (STYLE.md): details slide over the right of the page, so you
// never lose your place. The panel is the frame's; an app registers each kind
// of thing it can show there. Each kind has its own query key (?thread=Q-11,
// ?attachment=payload-latch), so a peek is a link that survives a reload.
// Kinds stack: one registered earlier wins, and closing it shows the next
// (a thread opened from an attachment closes back to the attachment).
export interface PeekCrumb { label: string; to?: RouteLocationRaw; mono?: boolean }
export interface PeekKind<T = unknown> {
  /** The query key, and the kind's name in labels ("Close thread"). */
  key: string;
  find: (id: string) => T | undefined;
  /** The header's breadcrumb: where it lives, then what it is. */
  crumbs: (item: T, id: string) => PeekCrumb[];
  /** The panel's body; gets `item` and `id`. */
  body: Component;
  /** Extra header buttons, before expand and close; gets `item` and `id`. */
  actions?: Component;
  /** The panel's width in px (default 580). */
  width?: number;
}

export const peekKinds: PeekKind<any>[] = [];
export function registerPeek<T>(kind: PeekKind<T>) {
  if (peekKinds.some((k) => k.key === kind.key)) return;
  peekKinds.push({ ...kind, body: markRaw(kind.body), actions: kind.actions && markRaw(kind.actions) } as PeekKind<any>);
}
