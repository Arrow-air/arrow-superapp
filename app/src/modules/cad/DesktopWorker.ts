import { aircraftPackage, desktopChange, desktopPackage, openDesktop } from './DesktopFile';
import { hiddenOccurrences, validShown } from './aircraftView';

// One transfer per worker. Only the section ID and the compact proposal cross
// back on import. Never send the local design to the GitHub read endpoint.
let pending:Awaited<ReturnType<typeof openDesktop>>|undefined;
self.onmessage=async ({data})=>{
  try {
    if(pending) {
      self.postMessage({document:desktopChange(pending.name,data.before,pending.document)});
    } else if(data.file || data.folder) {
      // A file under any name, zipped or not, or the files of a dropped folder (DesktopArchive.ts).
      pending=await openDesktop(data.file ?? data.folder);
      self.postMessage({part:pending.name});
    } else {
      // The whole aircraft opens with only the sections asked for showing (aircraftView.ts).
      const zip=data.aircraft?await aircraftPackage(undefined,fetch,hiddenOccurrences(validShown(data.shown),data.release),data.release)
        :await desktopPackage(data.name,data.text);
      self.postMessage({blob:new Blob([new Uint8Array(zip)],{type:'application/octet-stream'})});
    }
  } catch(e) {
    const message=e instanceof Error && e.name==='Error' && !('code' in e) ? e.message : '';
    self.postMessage({error:message || (data.file || data.folder || pending
      ? 'Could not read that design. Save a new .sc file in SolidCraft and try again.'
      : 'Could not prepare the model. Check your connection and try again.')});
  }
};
