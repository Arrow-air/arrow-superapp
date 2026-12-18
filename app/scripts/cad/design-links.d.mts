// Types for design-links.mjs, which the app imports from TypeScript.
export declare const BODY_MAPS: Set<string>;
export declare function isLink(key: string, value: unknown): boolean;
export declare function findLinks(doc: unknown): { path: string; feature: number | undefined }[];
export declare function linkedSketches(source: string | object): {
  sketches: { id: number; name: string }[];
  other: number;
};
