import { mkdir, cp, readFile, writeFile, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { build } from 'esbuild';
const root=fileURLToPath(new URL('../',import.meta.url)),dist=path.join(root,'dist');
await mkdir(dist,{recursive:true});
const allowed=new Set(['index.html','404.html','_routes.json','_headers','static','static/app.js','static/editor.js','static/blob-upload.js','static/style.css','static/workspace.css','static/icon.svg']);
async function verifyDirectory(directory,prefix='') {
  for(const entry of await readdir(directory,{withFileTypes:true})) {
    const relative=prefix+entry.name;
    if(!allowed.has(relative)||entry.isSymbolicLink())throw new Error(`Unexpected output file: dist/${relative}. Remove it before building.`);
    if(entry.isDirectory())await verifyDirectory(path.join(directory,entry.name),relative+'/');
  }
}
await verifyDirectory(dist);
// Explicit allowlist: never copy Python source, databases, secrets or test artifacts.
for(const file of ['app.js','editor.js','style.css','workspace.css','icon.svg']) {
  await mkdir(path.join(dist,'static'),{recursive:true});
  await cp(path.join(root,'static',file),path.join(dist,'static',file));
}
await cp(path.join(root,'static/index.html'),path.join(dist,'index.html'));
await build({entryPoints:[path.join(root,'static/blob-upload.mjs')],outfile:path.join(dist,'static/blob-upload.js'),bundle:true,platform:'browser',format:'iife',globalName:'TKBBlob',minify:true,target:'es2022'});
await writeFile(path.join(dist,'404.html'),'<!doctype html><html lang="vi"><meta charset="utf-8"><title>Không tìm thấy</title><h1>Không tìm thấy trang</h1><a href="/">Về thời khóa biểu</a></html>\n');
await writeFile(path.join(dist,'_routes.json'),JSON.stringify({version:1,include:['/api/*'],exclude:[]},null,2)+'\n');
await writeFile(path.join(dist,'_headers'),`/*
  X-Content-Type-Options: nosniff
  X-Frame-Options: DENY
  Referrer-Policy: same-origin
  Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self' https://vercel.com/api/blob https://vercel.com/api/blob/ https://blob.vercel-storage.com https://*.blob.vercel-storage.com; base-uri 'none'; frame-ancestors 'none'; form-action 'self'
  Cache-Control: no-cache
`);
const {version}=JSON.parse(await readFile(path.join(root,'package.json'),'utf8'));
console.log(`Built TKB ${version}: dist/ assets, api/ for Vercel, functions/ for Cloudflare.`);
