import { before,after,test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createClient } from '@libsql/client';
import { getPayloadFromClientToken } from '@vercel/blob/client';
import { zipSync,unzipSync } from 'fflate';
import { createDatabase } from '../../server/libsql.mjs';
import { createWorkbookStore,issueUploadToken,XLSX_TYPE } from '../../server/blob.mjs';
import { createVercelHandler,normalizeRequest,platformEnvironment } from '../../server/vercel.mjs';
import { migrate } from '../../server/migrate.mjs';
import { runApiContract } from '../helpers/api-contract.mjs';

const setupToken='test-only-setup-token-not-a-production-secret';
const blobToken='vercel_blob_rw_teststore_test-secret-not-for-production';
const raw=readFileSync(new URL('../cloudflare/fixtures/synthetic.xlsx',import.meta.url));
const objects=new Map();
let client,db,bucket,handler;
// Only storage transport is simulated; SQL and the complete API are real.
const sdk={
  async put(path,data,options) {assert.equal(options.access,'private');assert.equal(options.addRandomSuffix,false);assert.equal(options.allowOverwrite,false);assert(!objects.has(path));objects.set(path,new Uint8Array(data));return {pathname:path};},
  async get(path,options) {assert.equal(options.access,'private');assert.equal(options.useCache,false);const bytes=objects.get(path);return bytes?{statusCode:200,blob:{size:bytes.length},stream:new Blob([bytes]).stream()}:null;},
  async del(path) {objects.delete(path);}
};
before(async()=>{
  client=createClient({url:':memory:',intMode:'number'});await migrate(client);
  db=createDatabase(client);bucket=createWorkbookStore(blobToken,sdk);
  handler=createVercelHandler(()=>({DB:db,WORKBOOKS:bucket,TKB_SETUP_TOKEN:setupToken,ISSUE_UPLOAD_TOKEN:options=>issueUploadToken(blobToken,options)}));
});
after(()=>client?.close());

test('Vercel API contract with real libSQL transactions',async t=>{
  const clients=await runApiContract(t,{dispatchFetch:(url,options)=>handler(new Request(url,options)),db,bucket:{...bucket,list:async()=>({objects:[...objects.keys()]})},raw,setupToken});
  const {admin,manager,guest}=clients;
  await t.test('direct upload tokens require manager auth, CSRF and the current version',async()=>{
    assert.equal((await guest.call('POST','/upload-ticket',{filename:'sample.xlsx',version:3})).status,401);
    assert.equal((await admin.call('POST','/upload-ticket',{filename:'sample.xlsx',version:3},{noCsrf:true})).status,403);
    assert.equal((await admin.call('POST','/upload-ticket',{filename:'sample.xlsx',version:2})).status,409);
    assert.equal((await admin.call('POST','/upload-ticket',{filename:'sample.exe',version:3})).status,400);
  });
  await t.test('SDK issues constrained short-lived tokens and imported files are single-use',async()=>{
    const ticket=await admin.call('POST','/upload-ticket',{filename:'sample.xlsx',version:3});assert.equal(ticket.status,201,JSON.stringify(ticket.json));
    const payload=getPayloadFromClientToken(ticket.json.token);
    assert.equal(payload.pathname,ticket.json.pathname);assert.equal(payload.maximumSizeInBytes,15*1024*1024);assert.equal(payload.allowOverwrite,false);assert.equal(payload.addRandomSuffix,false);
    assert(payload.validUntil<=Date.now()+600000);assert.equal(payload.ttlDays,1);
    assert.equal((await manager.call('POST','/import',{upload_id:ticket.json.id})).status,403);
    objects.set(ticket.json.pathname,new Uint8Array(raw));
    const result=await admin.call('POST','/import',{upload_id:ticket.json.id});assert.equal(result.status,201,JSON.stringify(result.json));assert.equal(result.json.version,4);
    assert.equal(objects.has(ticket.json.pathname),false);
    assert.equal((await admin.call('POST','/import',{upload_id:ticket.json.id})).status,403);
  });
  await t.test('Excel larger than the Vercel request limit imports via a small JSON request',async()=>{
    const parts=unzipSync(raw);parts['test-large.dat']=new Uint8Array(5*1024*1024);const large=zipSync(parts,{level:0});assert(large.length>4.5*1024*1024);
    const ticket=(await admin.call('POST','/upload-ticket',{filename:'large.xlsx',version:4})).json;
    objects.set(ticket.pathname,large);
    const result=await admin.call('POST','/import',{upload_id:ticket.id});assert.equal(result.status,201,JSON.stringify(result.json));assert.equal(result.json.version,5);
    const exported=await guest.call('GET','/export');assert.deepEqual(new Uint8Array(await exported.response.arrayBuffer()),large);
  });
  await t.test('stale, expired and corrupt uploads cannot publish a new version',async()=>{
    const stale=(await admin.call('POST','/upload-ticket',{filename:'old.xlsx',version:5})).json;objects.set(stale.pathname,new Uint8Array(raw));
    assert.equal((await manager.import(5)).status,201);assert.equal((await admin.call('POST','/import',{upload_id:stale.id})).status,409);
    const expired=(await admin.call('POST','/upload-ticket',{filename:'expired.xlsx',version:6})).json;
    await db.prepare('UPDATE upload_tickets SET expires_at=0 WHERE id=?').bind(expired.id).run();assert.equal((await admin.call('POST','/import',{upload_id:expired.id})).status,403);
    const corrupt=(await admin.call('POST','/upload-ticket',{filename:'corrupt.xlsx',version:6})).json;objects.set(corrupt.pathname,new Uint8Array([1,2,3]));
    assert.equal((await admin.call('POST','/import',{upload_id:corrupt.id})).status,400);assert.equal((await guest.call('GET','/schedule')).json.version,6);
  });
});
test('migrations are idempotent and write batches roll back together',async()=>{
  assert.deepEqual(await migrate(client),[]);
  await assert.rejects(()=>db.batch([db.prepare("INSERT INTO settings(key,value) VALUES('rollback-test','value')"),db.prepare("INSERT INTO settings(key,value) VALUES('school','duplicate')")]));
  assert.equal(await db.prepare("SELECT * FROM settings WHERE key='rollback-test'").first(),null);
});
test('routing preserves query strings and ignores forged Cloudflare IP headers',()=>{
  const request=normalizeRequest(new Request('https://tkb.test/api/index?__tkb_path=export&version=1',{headers:{'CF-Connecting-IP':'forged','x-forwarded-for':'203.0.113.1'}}),true);
  assert.equal(new URL(request.url).pathname,'/api/export');assert.equal(new URL(request.url).search,'?version=1');assert.equal(request.headers.get('CF-Connecting-IP'),'203.0.113.1');
  assert.throws(()=>normalizeRequest(new Request('https://tkb.test/api/index?__tkb_path=../secret')));
});
test('missing persistence configuration fails closed and Vercel selects the Node entrypoint',async()=>{
  assert.throws(()=>platformEnvironment({}));assert.throws(()=>platformEnvironment({TURSO_DATABASE_URL:'file:/tmp/local.db',TURSO_AUTH_TOKEN:'secret',BLOB_READ_WRITE_TOKEN:'token'}));
  const unavailable=await createVercelHandler(()=>{throw new Error('not configured');})(new Request('https://tkb.test/api/session'));assert.equal(unavailable.status,503);
  const config=JSON.parse(readFileSync(new URL('../../vercel.json',import.meta.url),'utf8'));
  assert.equal(config.framework,null);assert.equal(config.outputDirectory,'dist');assert(config.functions['api/index.mjs']);
});
