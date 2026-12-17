import { limits, type FolderFile } from './DesktopArchive.ts';

type Result = {name:string; before:string; document:string};
type Read = (name:string)=>Promise<string>;
/** What someone brings back: a file under any name, or the files of a dropped folder. */
export type DesktopInput = File|FolderFile[];

// The worker's lifetime bounds both an untrusted archive and a stalled storage fetch.
function transfer(input:{aircraft:true;shown:readonly string[];release:string}|{file:File}|{folder:FolderFile[]}|{name:string;text:string}, read?:Read) {
  const worker=new Worker(new URL('./DesktopWorker.ts',import.meta.url),{type:'module'});
  let timeout:number;
  return new Promise<Blob|Result>((resolve,reject)=>{
    let name='',before='';
    timeout=window.setTimeout(()=>reject(Error('Transfer timed out. Your file is unchanged. Please try again.')),180000);
    worker.onerror=e=>{e.preventDefault();reject(Error('Transfer failed. Keep your file and try again.'));};
    worker.onmessage=async({data})=>{
      if(data.error)return reject(Error(data.error));
      if(data.blob)return resolve(data.blob);
      if(data.part && read) {
        try {
          name=data.part;
          before=await read(name);
          worker.postMessage({before});
        }catch(e){reject(e);}
      } else if(name && before && data.document)resolve({name,before,document:data.document});
      else reject(Error('Could not verify this file.'));
    };
    worker.postMessage(input);
  }).finally(()=>{clearTimeout(timeout);worker.terminate();});
}

// The whole aircraft (no section) opens with the sections in `shown` showing (aircraftView.ts),
// from the complete release `release` (its SHA-256, releases.ts).
export async function nativeFile(section?:{name:string;text:string}, shown:readonly string[]=[], release=''){
  const file=await transfer(section??{aircraft:true,shown:[...shown],release});
  if(!(file instanceof Blob))throw Error('Could not prepare the design.');
  return file;
}

export async function downloadDesktop(name:string,text:string,base:string) {
  const file=await transfer({name,text});
  if(!(file instanceof Blob))throw Error('Could not prepare the file.');
  const link=document.createElement('a');
  link.download='Caribou-'+name+'-'+base.slice(0,8)+'.sc';
  link.href=URL.createObjectURL(file);
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),60000);
}

export async function importDesktop(input:DesktopInput,read:Read) {
  const change=await transfer(Array.isArray(input)?{folder:input}:{file:input},read);
  if(change instanceof Blob)throw Error('Could not read the file.');
  return change;
}

// What was dropped: one file, or a folder's files by their paths inside it (an unzipped .sc, or a
// folder holding one), at most three levels down. The worker judges the content either way.
export function droppedDesign(data:DataTransfer):Promise<DesktopInput> {
  // The dropped entries are readable only during the drop event: take them before any await.
  const items=[...data.items].filter(item=>item.kind==='file');
  const one=items.length===1?items[0]:undefined;
  const entry=one?.webkitGetAsEntry();
  const file=one?.getAsFile();
  return (async()=>{
    if(entry?.isDirectory)return folderFiles(entry as FileSystemDirectoryEntry);
    if(!file)throw Error('Drop one .sc file, or one folder, at a time.');
    return file;
  })();
}

async function folderFiles(root:FileSystemDirectoryEntry) {
  const files:FolderFile[]=[];
  async function walk(folder:FileSystemDirectoryEntry,path:string,depth:number){
    const reader=folder.createReader();
    for(;;){
      const batch=await new Promise<FileSystemEntry[]>((ok,fail)=>reader.readEntries(ok,fail));
      if(!batch.length)return;
      for(const entry of batch){
        if(files.length>=limits.entries)
          throw Error(`This folder has more than ${limits.entries} files, too many for one design. Drop the .sc file itself.`);
        if(entry.isFile)
          files.push({path:path+entry.name,file:await new Promise<File>((ok,fail)=>(entry as FileSystemFileEntry).file(ok,fail))});
        else if(entry.isDirectory && depth<2)await walk(entry as FileSystemDirectoryEntry,path+entry.name+'/',depth+1);
      }
    }
  }
  await walk(root,'',0);
  return files;
}
