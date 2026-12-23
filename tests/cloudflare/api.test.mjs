import { before, after, test } from 'node:test';
import { readFileSync } from 'node:fs';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { runApiContract } from '../helpers/api-contract.mjs';
const setupToken='test-only-setup-token-not-a-production-secret';
const raw=readFileSync(new URL('./fixtures/synthetic.xlsx',import.meta.url));
let mf,db,bucket;
before(async()=>{
  mf=new Miniflare(convertV4MiniflareOptions({modules:true,scriptPath:'.wrangler/check/index.js',compatibilityDate:'2026-01-01',d1Databases:['DB'],r2Buckets:['WORKBOOKS'],bindings:{TKB_SETUP_TOKEN:setupToken}}));
  db=await mf.getD1Database('DB');bucket=await mf.getR2Bucket('WORKBOOKS');
  const sql=readFileSync(new URL('../../migrations/0001_initial.sql',import.meta.url),'utf8');
  for(const statement of sql.split(';').filter(s=>s.trim()))await db.prepare(statement).run();
});
after(async()=>{await mf?.dispose();});
test('Cloudflare API on workerd with real local D1 and R2',async t=>runApiContract(t,{dispatchFetch:mf.dispatchFetch.bind(mf),db,bucket,raw,setupToken}));
