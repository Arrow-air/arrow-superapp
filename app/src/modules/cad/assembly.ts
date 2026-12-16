import type { ModelMeshes } from './CompareLoader';

// Only these public PT1.5 sections share this reference frame. Never infer
// additional sections from arbitrary paths, forks or private import names.
export const sections=[
  {key:'frame',label:'Frame',color:0xabc5e3},
  {key:'mounts-and-guides',label:'Mounts and guides',color:0xffae56}
] as const;
export type Section=typeof sections[number]['key'];
export type ReadSection=(name:Section,sha:string)=>Promise<string>;
export function isSection(name:string):name is Section {
  return sections.some(s=>s.key===name);
}
export type AssemblyContext={sha:string; read:ReadSection; name:Section};
export type WorkingView = {name:Section; model?:ModelMeshes; note:string; stale:boolean};
