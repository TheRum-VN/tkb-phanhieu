import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';

const setupToken='test-only-setup-token-not-a-production-secret';
const raw=readFileSync(new URL('./fixtures/synthetic.xlsx',import.meta.url));
const swaps=[{source:'Khối 1!D6',target:'Khối 1!D7'}];
let mf,db,bucket,guest,admin;
class Client {
  cookie='';csrf='';
  async call(method,path,data,options={}) {
    const headers={Cookie:this.cookie,...options.headers};
    if(method!=='GET'&&!options.noCsrf)headers['X-CSRF-Token']=this.csrf;
    if(data&&!(data instanceof FormData))headers['Content-Type']='application/json';
    const outgoing=new Request(`https://tkb.test/api${path}`,{method,headers,body:data instanceof FormData?data:data?JSON.stringify(data):undefined});
    const response=await mf.dispatchFetch(outgoing.url,{method,headers:Object.fromEntries(outgoing.headers),body:outgoing.body?await outgoing.arrayBuffer():undefined});
    if(response.headers.get('set-cookie'))this.cookie=response.headers.get('set-cookie').split(';')[0];
    const json=response.headers.get('Content-Type')?.includes('application/json')?await response.json():null;
    if(path==='/session'&&json?.csrf)this.csrf=json.csrf;
    return {status:response.status,json,response};
  }
  async init(){await this.call('GET','/session');return this;}
  async login(username,password){const result=await this.call('POST','/login',{username,password});assert.equal(result.status,200,JSON.stringify(result.json));await this.init();return this;}
  import(version){const form=new FormData();form.set('file',new Blob([raw]),'synthetic.xlsx');form.set('version',version==null?'':String(version));return this.call('POST','/import',form);}
  proposal(version,customSwaps=swaps){return this.call('POST','/proposals',{version,swaps:customSwaps,author:'Giáo viên kiểm thử',reason:'Cần điều chỉnh lịch dạy để phù hợp công việc.'});}
}
before(async()=>{
  mf=new Miniflare(convertV4MiniflareOptions({modules:true,scriptPath:'.wrangler/check/index.js',compatibilityDate:'2026-01-01',d1Databases:['DB'],r2Buckets:['WORKBOOKS'],bindings:{TKB_SETUP_TOKEN:setupToken}}));
  db=await mf.getD1Database('DB');bucket=await mf.getR2Bucket('WORKBOOKS');
  const sql=readFileSync(new URL('../../migrations/0001_initial.sql',import.meta.url),'utf8');
  for(const statement of sql.split(';').filter(s=>s.trim()))await db.prepare(statement).run();
  guest=await new Client().init();admin=await new Client().init();
});
after(async()=>{await mf?.dispose();});

test('Cloudflare API on workerd with real local D1 and R2',async t=>{
  let teacherId,teacher,manager;
  await t.test('public empty state, CSRF, origin and protected routes',async()=>{
    assert.equal((await guest.call('GET','/schedule')).json.version,null);
    assert.equal((await guest.call('GET','/export')).status,404);
    assert.equal((await guest.call('POST','/proposals',{}, {noCsrf:true})).status,403);
    assert.equal((await guest.call('POST','/logout',{}, {headers:{Origin:'https://evil.example'}})).status,403);
    for(const path of ['/users','/proposals','/versions'])assert.equal((await guest.call('GET',path)).status,401);
    assert.equal((await guest.import(null)).status,401);
    assert.equal((await guest.call('GET','/unknown')).status,404);
  });
  await t.test('initial ownership requires the deployment secret and is one-time',async()=>{
    const data={username:'thanhkthp2',password:'test-password-123',name:'Quản lý thử',school:'Trường kiểm thử'};
    assert.equal((await admin.call('POST','/setup',data)).status,403);
    assert.equal((await admin.call('POST','/setup',{...data,setup_token:setupToken})).status,201);
    const session=await admin.call('GET','/session');assert.equal(session.json.manager.role,'superadmin');assert.equal(session.json.setup_required,false);
    assert.ok(session.response.headers.get('Cache-Control').includes('no-store'));
    assert.equal((await guest.call('POST','/setup',{...data,setup_token:setupToken})).status,409);
    assert.ok(admin.cookie.startsWith('__Host-tkb_session='));
  });
  await t.test('import and public download persist the exact XLSX in R2',async()=>{
    const result=await admin.import(null);assert.equal(result.status,201,JSON.stringify(result.json));assert.equal(result.json.version,1);assert.equal(result.json.audit.passed,true);
    assert.equal((await guest.call('GET','/schedule')).json.schedule.lessons.length,736);
    const download=await guest.call('GET','/export');assert.deepEqual(Buffer.from(await download.response.arrayBuffer()),raw);
    const version=await db.prepare('SELECT * FROM versions WHERE id=1').first();assert.ok(await bucket.get(version.workbook_key));
    assert.equal((await admin.import(null)).status,409);
  });
  await t.test('accounts default to teacher and validate all role fields',async()=>{
    const account={username:'teacher',name:'Giáo viên',password:'teacher-password-123',active:true};
    const created=await admin.call('POST','/users',account);assert.equal(created.status,201);teacherId=created.json.id;
    assert.equal((await admin.call('POST','/users',{...account,username:'badrole',role:'superadmin'})).status,400);
    assert.equal((await admin.call('POST','/users',{...account,username:'badactive',active:'false'})).status,400);
    assert.equal((await admin.call('POST','/users',{...account,username:'TEACHER'})).status,409);
    assert.equal((await admin.call('PATCH','/users/1',{username:'renamed',name:'Other',active:true})).status,403);
    assert.equal((await admin.call('POST','/users',{...account,username:'manager',role:'manager'})).status,201);
    teacher=await(await new Client().init()).login('teacher',account.password);
    manager=await(await new Client().init()).login('manager',account.password);
    assert.equal((await teacher.call('GET','/session')).json.manager.role,'teacher');
    for(const member of [teacher,manager])assert.equal((await member.call('GET','/users')).status,403);
    assert.equal((await teacher.import(1)).status,403);
    const list=(await admin.call('GET','/users')).json.users;
    assert.ok(list.every(u=>!('password_hash'in u)&&!('auth_version'in u)));
  });
  await t.test('teachers submit, managers reject, official bytes remain unchanged',async()=>{
    const preview=await teacher.call('POST','/preview',{version:1,swaps});assert.equal(preview.status,200);assert.equal(preview.json.changes.length,2);
    const submitted=await teacher.proposal(1);assert.equal(submitted.status,201);const id=submitted.json.id;
    assert.equal((await teacher.call('POST',`/proposals/${id}/review`,{action:'approve',note:''})).status,403);
    assert.equal((await manager.call('POST',`/proposals/${id}/review`,{action:'reject',note:''})).status,400);
    assert.equal((await manager.call('POST',`/proposals/${id}/review`,{action:'reject',note:'Chưa phù hợp lịch sinh hoạt.'})).status,200);
    assert.equal((await guest.call('GET','/schedule')).json.version,1);
  });
  await t.test('hard errors can be submitted but block approval',async()=>{
    const result=await teacher.proposal(1,[{source:'Khối 2!D6',target:'Khối 2!D16'}]);assert.equal(result.status,201);
    const review=await manager.call('POST',`/proposals/${result.json.id}/review`,{action:'approve',note:''});assert.equal(review.status,422);assert.ok(review.json.audit.issues.length);
    assert.equal((await guest.call('GET','/schedule')).json.version,1);
  });
  await t.test('concurrent approvals publish once, mark old plans stale, retain old Excel',async()=>{
    const one=(await teacher.proposal(1)).json.id,two=(await teacher.proposal(1)).json.id;
    const results=await Promise.all([manager.call('POST',`/proposals/${one}/review`,{action:'approve',note:''}),admin.call('POST',`/proposals/${two}/review`,{action:'approve',note:''})]);
    assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
    assert.equal((await guest.call('GET','/schedule')).json.version,2);
    assert.equal((await teacher.proposal(1)).status,409);
    const original=await guest.call('GET','/export?version=1');assert.deepEqual(Buffer.from(await original.response.arrayBuffer()),raw);
    const current=await guest.call('GET','/export');assert.notDeepEqual(Buffer.from(await current.response.arrayBuffer()),raw);
    const list=(await manager.call('GET','/proposals')).json.proposals;
    assert.equal(list.filter(p=>p.status==='approved').length,1);assert.ok(list.some(p=>p.status==='stale'));
    assert.equal((await manager.call('GET','/versions')).json.versions.length,2);
    assert.equal((await bucket.list()).objects.length,2);
  });
  await t.test('concurrent imports use a compare-and-swap transaction',async()=>{
    const results=await Promise.all([admin.import(2),manager.import(2)]);assert.deepEqual(results.map(r=>r.status).sort(),[201,409]);
    assert.equal((await guest.call('GET','/schedule')).json.version,3);
    assert.equal((await bucket.list()).objects.length,3);
  });
  await t.test('role/password/lock changes revoke sessions and superadmin is protected',async()=>{
    const data={username:'teacher',name:'Đổi tên hiển thị',active:true,password:''};
    assert.equal((await admin.call('PATCH',`/users/${teacherId}`,data)).status,200);
    assert.equal((await teacher.call('GET','/session')).json.manager.name,data.name);
    assert.equal((await admin.call('PATCH',`/users/${teacherId}`,{...data,role:'manager'})).status,200);
    assert.equal((await teacher.call('GET','/versions')).status,401);
    await teacher.login('teacher','teacher-password-123');assert.equal((await teacher.call('GET','/session')).json.manager.role,'manager');
    assert.equal((await admin.call('PATCH',`/users/${teacherId}`,{...data,password:'new-password-123',active:false})).status,200);
    assert.equal((await teacher.call('GET','/versions')).status,401);
    assert.equal((await teacher.call('POST','/login',{username:'teacher',password:'new-password-123'})).status,401);
    assert.equal((await admin.call('PATCH',`/users/${teacherId}`,{...data,active:true})).status,200);
    await teacher.login('teacher','new-password-123');
    const copied=new Client();copied.cookie=teacher.cookie;
    assert.equal((await teacher.call('POST','/logout')).status,200);await teacher.init();assert.equal((await teacher.call('GET','/versions')).status,401);
    assert.equal((await copied.call('GET','/versions')).status,401);
  });
  await t.test('rate limit survives cookie rotation',async()=>{
    await db.prepare("DELETE FROM rate_limits WHERE bucket='login'").run();
    for(let i=0;i<12;i++)assert.equal((await guest.call('POST','/login',{username:'missing',password:'bad-password'})).status,401);
    assert.equal((await guest.call('POST','/login',{username:'missing',password:'bad-password'})).status,429);
  });
});
