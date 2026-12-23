import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root=fileURLToPath(new URL('../dist/',import.meta.url));
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml'};
const config=JSON.parse(await readFile(new URL('../vercel.json',import.meta.url),'utf8'));
const staticHeaders=Object.fromEntries(config.headers.find(rule=>rule.source==='/(.*)').headers.map(({key,value})=>[key,value]));
export function localServer(handler) {
  return createServer(async(req,res)=>{
    try {
      const host=req.headers.host;
      if(!/^(?:127\.0\.0\.1|localhost)(?::\d+)?$/.test(host||'')){res.writeHead(403);res.end();return;}
      const url=new URL(req.url,`http://${host}`);
      if(url.pathname.startsWith('/api/')) {
        const request=new Request(url,{method:req.method,headers:req.headers,body:['GET','HEAD'].includes(req.method)?undefined:Readable.toWeb(req),duplex:'half'});
        const response=await handler(request);res.writeHead(response.status,Object.fromEntries(response.headers));
        if(response.body)await pipeline(Readable.fromWeb(response.body),res);else res.end();
      } else {
        const file=path.resolve(root,'.'+decodeURIComponent(url.pathname==='/'?'/index.html':url.pathname));
        if(!file.startsWith(path.resolve(root)+path.sep)) {res.writeHead(404);res.end();return;}
        const bytes=await readFile(file);res.writeHead(200,{...staticHeaders,'Content-Type':types[path.extname(file)]||'application/octet-stream'});res.end(bytes);
      }
    }catch(error){if(!res.headersSent)res.writeHead(error.code==='ENOENT'?404:500);res.end('Không thể xử lý yêu cầu.');}
  });
}
