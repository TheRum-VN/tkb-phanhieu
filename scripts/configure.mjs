import { readFile, writeFile } from 'node:fs/promises';
const index=process.argv.indexOf('--database-id'),id=process.argv[index+1];
if(index<0||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id||''))throw new Error('Usage: npm run configure -- --database-id <D1 UUID>');
const file=new URL('../wrangler.jsonc',import.meta.url),config=JSON.parse(await readFile(file,'utf8'));
config.d1_databases[0].database_id=id;
const previewIndex=process.argv.indexOf('--preview-database-id');
if(previewIndex>=0) {
  const previewId=process.argv[previewIndex+1];
  if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(previewId||'')||previewId===id)throw new Error('Preview requires a separate D1 UUID.');
  config.env.preview.d1_databases[0].database_id=previewId;
}
await writeFile(file,JSON.stringify(config,null,2)+'\n');
console.log('Configured D1 binding DB. Commit wrangler.jsonc before deploying.');
