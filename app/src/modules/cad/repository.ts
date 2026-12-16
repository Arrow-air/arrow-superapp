export const short = (id: string) => id.slice(0, 8);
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
