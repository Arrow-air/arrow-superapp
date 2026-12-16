const start=document.getElementById('start');
start.addEventListener('click',async()=>{
  start.disabled=true;
  const project=location.hash.startsWith('#/caribou/overview/cad')?'caribou':location.hash.startsWith('#/longshot/overview/cad')?'longshot':'quiver';
  try{
    const r=await fetch('/api/cad/github/connect',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({project,return:location.hash.slice(1)})});
    const url=new URL((await r.json()).url);
    if(!r.ok||url.origin!=='https://github.com'||url.pathname!=='/login/oauth/authorize')throw Error();
    location.assign(url.href);
  }catch{
    document.getElementById('msg').textContent='Sign-in could not start. Wait a minute, then try again.';start.disabled=false;
  }
});
window.addEventListener('pageshow',()=>start.disabled=false);
