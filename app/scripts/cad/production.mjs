// Keep the SPA and CAD gateway on the same origin. App keys are runtime-only.
import {createServer} from 'node:http';
import {pathToFileURL} from 'node:url';
import serve from 'serve-handler';
import {readFileSync} from 'node:fs';
import {githubGateway} from './github-gateway.mjs';
import {configuredPublisher} from './publishing.mjs';

export function production(env) {
  const staticConfig=JSON.parse(readFileSync(new URL('../../public/serve.json',import.meta.url),'utf8'));
  const origin='https://app.arrowair.com';
  const publish=configuredPublisher(env);
  const gateway=githubGateway({origin,publish,projects:['caribou'],clientId:publish && env.CAD_GITHUB_CLIENT_ID,
    secret:publish && env.CAD_GITHUB_CLIENT_SECRET});
  let minute=0, calls=0;
  return async (req,res)=>{
    try {
      if (req.url.startsWith('/api/cad/')) {
        const now=Math.floor(Date.now()/60000);
        if(minute!==now){minute=now;calls=0;}
        if(++calls>300){res.writeHead(429);return res.end();}
        return await gateway(req,res);
      }
      await serve(req,res,{...staticConfig,public:'dist',directoryListing:false,rewrites:[{source:'**',destination:'/index.html'}]});
    }catch{
      if(!res.headersSent)res.writeHead(500);
      res.end();
    }
  };
}
if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url)
  createServer({requestTimeout:45000},production(process.env)).listen(Number(process.env.PORT||3000),'0.0.0.0');
