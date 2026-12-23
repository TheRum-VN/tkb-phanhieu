import { readFile, writeFile, mkdir, lstat } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { zipSync } from 'fflate';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const root=fileURLToPath(new URL('../',import.meta.url)),{version}=JSON.parse(await readFile(path.join(root,'package.json'),'utf8'));
const files=execFileSync('git',['ls-files','--cached','-z'],{cwd:root,encoding:'utf8'}).split('\0').filter(Boolean);
if(!files.length)throw new Error('Stage the reviewed source files with git add before creating a release.');
const blocked=/(^|\/)(data|migration-data|releases|node_modules|dist|\.venv|\.wrangler|__pycache__|\.pytest_cache)(\/|$)|^tests\/artifacts\/|(^|\/)\.env(?:\.|$)|(^|\/)\.dev\.vars(?:\.|$)|\.sqlite3(?:-|$)|\.session-key$|\.(?:db|log|pyc)$/i;
const entries={};
for(const name of files) {
  if(blocked.test(name)&&!['.dev.vars.example','.env.example'].includes(name))throw new Error(`Private/generated file is tracked: ${name}`);
  const file=path.resolve(root,name);
  if(!file.startsWith(path.resolve(root)+path.sep)||(await lstat(file)).isSymbolicLink())throw new Error(`Unsafe release path: ${name}`);
  entries[`tkb-phanhieu-${version}/${name}`]=new Uint8Array(await readFile(file));
}
const output=path.join(root,'releases');await mkdir(output,{recursive:true});
const name=`tkb-phanhieu-${version}-source.zip`,archive=zipSync(entries,{level:9});
await writeFile(path.join(output,name),archive);
const checksum=createHash('sha256').update(archive).digest('hex');
await writeFile(path.join(output,'SHA256SUMS.txt'),`${checksum}  ${name}\n`);
console.log(`Release ${version}: releases/${name} (${files.length} source files) and SHA256SUMS.txt`);
