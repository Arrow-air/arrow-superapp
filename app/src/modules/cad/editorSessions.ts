// How a Caribou section opens for editing: in place in the assembly, with the other section beside it
// for reference (bridge.html 'assembly'). The editor session (Editor.vue) and the page's background
// open (EditorEngine.prepare) both use this, so a background open has the key Edit asks for.
import { nativeFile } from './DesktopTransfer';
import { isDetail } from './assembly';
import { sections, type AssemblyContext } from './assembly';
import { sessionKey, type OpenSpec } from './editorEngine';
import { openNative } from './modelCaches';

export async function sectionSession(context: AssemblyContext, text: string, onLoading?: (text: string) => void): Promise<OpenSpec> {
  const { name, sha, read } = context;
  if(isDetail(name))return {
    key:await sessionKey('assembly',name,sha,text),reusable:false,
    open:async request=>openNative(request,name,text,()=>nativeFile({name,text}),onLoading),
  };
  return {
    key: await sessionKey('assembly', name, sha, text),
    reusable: true,
    open: async request => {
      const peer = sections.find(s => s.key !== name)!;
      const source = await read(peer.key, sha);
      const opened = await request('assembly', { section: name, text, peer: source }, onLoading);
      if (opened?.location !== 'section') throw Error('The assembly did not open the selected section.');
    },
  };
}
