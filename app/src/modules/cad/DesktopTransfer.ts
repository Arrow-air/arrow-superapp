type Result = {name:string; before:string; document:string};
type Read = (name:string)=>Promise<string>;

// The worker's lifetime bounds both an untrusted archive and a stalled storage fetch.
function transfer(input:{aircraft:true;shown:readonly string[]}|{file:File}|{name:string;text:string}, read?:Read) {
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

// The whole aircraft (no section) opens with the sections in `shown` showing (aircraftView.ts).
export async function nativeFile(section?:{name:string;text:string}, shown:readonly string[]=[]){
  const file=await transfer(section??{aircraft:true,shown:[...shown]});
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

export async function importDesktop(file:File,read:Read) {
  const change=await transfer({file},read);
  if(change instanceof Blob)throw Error('Could not read the file.');
  return change;
}
