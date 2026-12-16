export const short = (id: string) => id.slice(0, 8);
// Where a project's new designs go: the first folder in scripts/cad/lib.mjs CAD_FOLDERS.
// Caribou keeps one folder per prototype iteration, so its PT1.5 sections live in pt1.5/cad/.
const CAD_FOLDERS: Record<string, string> = { caribou: 'pt1.5/cad/solidcraft/' };
export const cadFolder = (project: string) => CAD_FOLDERS[project] ?? 'cad/solidcraft/';
export const cadFile = (project: string, name: string) => cadFolder(project) + name + '.json';
export function downloadJson(text:string, name:string) {
  const link = document.createElement('a');
  link.download = 'solidcraft-' + name + '.json';
  link.href = URL.createObjectURL(new Blob([text],{type:'application/json'}));
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),1000);
}

export function parseDesign(text: string) {
  if (new Blob([text]).size > 8 * 1024 * 1024) throw Error('Design exceeds 8 MiB.');
  const raw = JSON.parse(text);
  if (typeof raw?.format !== 'string' || !/^solidcraft\/\d+$/.test(raw.format) ||
      !Array.isArray(raw.features) || !Array.isArray(raw.params))
    throw Error('Expected a SolidCraft design. Use File → Save As JSON in SolidCraft.');
  return raw as {
    format: string; name: string; units: string;
    params: {name:string;expr:string;model:boolean}[];
    features: {id:number;name:string;type:string}[];
  };
}
