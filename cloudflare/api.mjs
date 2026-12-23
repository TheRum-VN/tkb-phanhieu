import { parseWorkbook, audit, publicSchedule, propose, applyProposal } from './schedule.mjs';
import { digest, equal, hashPassword, verifyPassword, publicUser, loadSession, newSession } from './auth.mjs';

class ApiError extends Error { constructor(message,status=400,extra={}) { super(message); this.status=status; this.extra=extra; } }
const fail=(message,status=400,extra={})=>{throw new ApiError(message,status,extra);};
const now=()=>new Date().toISOString();
const json=(value,status=200)=>Response.json(value,{status});
const field=(data,key,min=1,max=500)=>{const value=data[key];if(typeof value!=='string'||value.trim().length<min||value.trim().length>max)fail(`Trường ${key} cần từ ${min} đến ${max} ký tự.`);return value.trim();};
const body=async request=>{try{const data=await request.json();if(!data||typeof data!=='object'||Array.isArray(data))throw new Error();return data;}catch{fail('Dữ liệu gửi lên phải là JSON hợp lệ.');}};
const MAX_UPLOAD=15*1024*1024;

export async function handleApi(request,env) {
  let cookie;
  try {
    if(!env.DB || !env.WORKBOOKS) fail('Chưa cấu hình cơ sở dữ liệu và kho Excel cho ứng dụng.',503);
    const db=env.DB, url=new URL(request.url), path=url.pathname.replace(/\/$/,''), method=request.method;
    const stmt=(sql,...args)=>db.prepare(sql).bind(...args);
    const first=(sql,...args)=>stmt(sql,...args).first();
    const all=async(sql,...args)=>(await stmt(sql,...args).all()).results;
    const latest=()=>first('SELECT * FROM versions ORDER BY id DESC LIMIT 1');
    let session=await loadSession(request,db);
    const requireUser=(role=null)=>{
      if(!session?.user)fail('Vui lòng đăng nhập để sử dụng chức năng này.',401);
      if(role==='superadmin'&&session.user.role!=='superadmin')fail('Chỉ tài khoản quản trị cao nhất được quản lý tài khoản.',403);
      if(role==='manager'&&!['manager','superadmin'].includes(session.user.role))fail('Chỉ quản lý được nhập Excel và xử lý đề xuất.',403);
      return session.user;
    };
    const rotate=async(user=null)=>{const result=await newSession(request,db,user,session);session=result.session;cookie=result.cookie;};
    const rate=async(bucket,limit,window=3600)=>{
      const stamp=Math.floor(Date.now()/1000),client=await digest(request.headers.get('CF-Connecting-IP')||'local');
      const result=await db.batch([
        stmt('DELETE FROM rate_limits WHERE happened<?',stamp-86400),
        stmt('INSERT INTO rate_limits(bucket,client,happened) SELECT ?,?,? WHERE (SELECT COUNT(*) FROM rate_limits WHERE bucket=? AND client=? AND happened>?)<?',bucket,client,stamp,bucket,client,stamp-window,limit)
      ]);
      if(!result[1].meta.changes)fail('Đã có quá nhiều lượt thao tác. Vui lòng thử lại sau.',429);
    };
    if(Number(request.headers.get('Content-Length')||0)>MAX_UPLOAD+65536)fail('File quá lớn (tối đa 15 MB).',413);
    if(['POST','PUT','PATCH','DELETE'].includes(method)) {
      const origin=request.headers.get('Origin');
      if(origin&&origin!==url.origin)fail('Nguồn gửi yêu cầu không hợp lệ.',403);
      if(!session||!equal(session.csrf,request.headers.get('X-CSRF-Token')||''))fail('Phiên làm việc đã thay đổi. Vui lòng tải lại trang.',403);
      const reader=request.body?.getReader(),chunks=[];let size=0;
      const limit=path==='/api/import'?MAX_UPLOAD+65536:65536;
      if(reader)while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>limit){await reader.cancel();fail('Dữ liệu gửi lên vượt giới hạn cho phép.',413);}chunks.push(value);}
      const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
      request=new Request(request,{body:bytes});
    }
    let response;
    if(path==='/api/session'&&method==='GET') {
      if(!session) {await rate('session',120,600);await rotate();}
      const school=await first("SELECT value FROM settings WHERE key='school'");
      response=json({csrf:session.csrf,manager:session.user,setup_required:!(await first('SELECT 1 FROM users LIMIT 1')),setup_token_required:true,upload_mode:env.ISSUE_UPLOAD_TOKEN?'blob':'multipart',school:school?.value||'Không gian thời khóa biểu',public_proposals:false});
    } else if(path==='/api/setup'&&method==='POST') {
      await rate('setup',8,900);
      if(await first('SELECT 1 FROM users LIMIT 1'))fail('Ứng dụng đã có tài khoản quản lý.',409);
      if(!env.TKB_SETUP_TOKEN||env.TKB_SETUP_TOKEN.length<32)fail('Quản trị cần cấu hình secret TKB_SETUP_TOKEN (ít nhất 32 ký tự).',503);
      const data=await body(request);
      if(!equal(data.setup_token||'',env.TKB_SETUP_TOKEN))fail('Mã thiết lập ban đầu không đúng.',403);
      const username=field(data,'username',3,80).toLowerCase(),name=field(data,'name',1,100),school=field(data,'school',1,150),password=field(data,'password',10,200);
      if(username!=='thanhkthp2')fail('Tài khoản quản trị ban đầu phải là thanhkthp2.');
      const hashed=await hashPassword(password);
      const result=await db.batch([
        stmt("INSERT INTO users(id,username,name,password_hash,role) SELECT 1,?,?,?,'manager' WHERE NOT EXISTS(SELECT 1 FROM users)",username,name,hashed),
        stmt("INSERT INTO settings(key,value) SELECT 'school',? WHERE EXISTS(SELECT 1 FROM users WHERE id=1 AND password_hash=?) ON CONFLICT(key) DO NOTHING",school,hashed)
      ]);
      if(!result[0].meta.changes)fail('Ứng dụng đã có tài khoản quản lý.',409);
      await rotate(await first('SELECT * FROM users WHERE id=1'));
      response=json({ok:true},201);
    } else if(path==='/api/login'&&method==='POST') {
      await rate('login',12,900);
      const data=await body(request),username=field(data,'username',1,80).toLowerCase(),password=field(data,'password',1,200);
      const user=await first('SELECT * FROM users WHERE username=?',username);
      // Dummy verification keeps unknown-account responses on the password path too.
      const dummy='scrypt:32768:8:1$00000000000000000000000000000000$'+'0'.repeat(128);
      const verified=await verifyPassword(password,user?.password_hash||dummy);
      if(!verified||!user?.active)fail('Tên đăng nhập hoặc mật khẩu chưa đúng.',401);
      await rotate(user);response=json({ok:true});
    } else if(path==='/api/logout'&&method==='POST') {
      await rotate();response=json({ok:true});
    } else if(path==='/api/users'&&method==='GET') {
      requireUser('superadmin');response=json({users:(await all('SELECT id,username,name,active,role FROM users ORDER BY id')).map(publicUser)});
    } else if((path==='/api/users'&&method==='POST')||(/^\/api\/users\/\d+$/.test(path)&&method==='PATCH')) {
      requireUser('superadmin');const data=await body(request),username=field(data,'username',3,80).toLowerCase(),name=field(data,'name',1,100),active=data.active??true;
      if(typeof active!=='boolean')fail('Trạng thái tài khoản không hợp lệ.');
      if('role' in data&&!['manager','teacher'].includes(data.role))fail('Chỉ được chọn quyền Giáo viên hoặc Quản lý.');
      const userId=method==='PATCH'?Number(path.split('/').pop()):null;
      const user=userId?await first('SELECT * FROM users WHERE id=?',userId):null;
      if(method==='PATCH'&&!user)fail('Không tìm thấy tài khoản.',404);
      if(user?.username==='thanhkthp2'||username==='thanhkthp2')fail('Tài khoản quản trị cao nhất được bảo vệ; chỉ chỉnh sửa các tài khoản khác.',403);
      if(await first('SELECT 1 FROM users WHERE username=? AND id!=?',username,userId??0))fail('Tên đăng nhập đã được sử dụng.',409);
      if('password' in data&&typeof data.password!=='string')fail('Mật khẩu không hợp lệ.');
      const password=method==='POST'||data.password?field(data,'password',10,200):null;
      const hashed=password?await hashPassword(password):user.password_hash;
      const role=data.role||user?.role||'teacher';
      try {
        if(method==='POST') {const result=await stmt('INSERT INTO users(username,name,password_hash,active,role) VALUES(?,?,?,?,?)',username,name,hashed,Number(active),role).run();response=json({ok:true,id:result.meta.last_row_id},201);}
        else {const revoke=!!password||username!==user.username||active!==!!user.active||role!==user.role;await stmt('UPDATE users SET username=?,name=?,password_hash=?,active=?,role=?,auth_version=auth_version+? WHERE id=?',username,name,hashed,Number(active),role,Number(revoke),userId).run();response=json({ok:true});}
      } catch(error) {if(/UNIQUE constraint/i.test(error.message))fail('Tên đăng nhập đã được sử dụng.',409);throw error;}
    } else if(path==='/api/schedule'&&method==='GET') {
      const current=await latest();
      response=json(current?{version:current.id,filename:current.filename,created_at:current.created_at,description:current.description,schedule:publicSchedule(JSON.parse(current.schedule)),audit:JSON.parse(current.audit)}:{version:null,schedule:null});
    } else if(path==='/api/upload-ticket'&&method==='POST') {
      const user=requireUser('manager');await rate('upload',20,3600);
      if(!env.ISSUE_UPLOAD_TOKEN)fail('Phương thức tải file này chưa được bật.',404);
      const data=await body(request),filename=field(data,'filename',1,180).replaceAll('\\','/').split('/').pop();
      if(!filename.toLowerCase().endsWith('.xlsx'))fail('Vui lòng chọn file .xlsx.');
      const current=await latest();if(data.version!==(current?.id??null))fail('Lịch đã thay đổi. Vui lòng tải lại.',409);
      const id=crypto.randomUUID(),pathname=`uploads/${id}.xlsx`,expires=Math.floor(Date.now()/1000)+600;
      await db.batch([
        stmt('DELETE FROM upload_tickets WHERE expires_at<?',Math.floor(Date.now()/1000)-86400),
        stmt('INSERT INTO upload_tickets(id,user_id,auth_version,base_version,filename,pathname,expires_at) VALUES(?,?,?,?,?,?,?)',id,user.id,session.auth_version,current?.id??0,filename,pathname,expires)
      ]);
      const token=await env.ISSUE_UPLOAD_TOKEN({pathname,validUntil:expires*1000});
      response=json({id,pathname,token},201);
    } else if(path==='/api/import'&&method==='POST') {
      const user=requireUser('manager');await rate('import',20,3600);
      let base,raw,filename,uploadId=null,stagingKey=null;
      if(env.ISSUE_UPLOAD_TOKEN&&request.headers.get('Content-Type')?.includes('application/json')) {
        const data=await body(request),id=field(data,'upload_id',1,80);
        const ticket=await first('SELECT * FROM upload_tickets WHERE id=? AND user_id=? AND auth_version=? AND expires_at>? AND used=0',id,user.id,session.auth_version,Math.floor(Date.now()/1000));
        if(!ticket)fail('Lượt tải file không hợp lệ, đã dùng hoặc hết hạn. Vui lòng chọn file và thử lại.',403);
        const uploaded=await env.WORKBOOKS.get(ticket.pathname);
        if(!uploaded)fail('File chưa tải xong. Vui lòng thử lại.');
        if(uploaded.size>MAX_UPLOAD)fail('File quá lớn (tối đa 15 MB).',413);
        raw=await readWorkbook(uploaded.body);base=String(ticket.base_version||'');filename=ticket.filename;uploadId=ticket.id;stagingKey=ticket.pathname;
      } else {
        let data;try{data=await request.formData();}catch{fail('Dữ liệu nhập Excel không hợp lệ.');}
        const file=data.get('file');base=data.get('version')||'';
        if(!file||typeof file.arrayBuffer!=='function'||!file.name?.toLowerCase().endsWith('.xlsx'))fail('Vui lòng chọn file .xlsx theo mẫu TKB hiện tại.');
        if(file.size>MAX_UPLOAD)fail('File quá lớn (tối đa 15 MB).',413);
        raw=new Uint8Array(await file.arrayBuffer());filename=file.name.replaceAll('\\','/').split('/').pop().slice(0,180);
      }
      const current=await latest();if(String(current?.id??'')!==base)fail('Lịch đã thay đổi trong lúc nhập file. Vui lòng tải lại.',409);
      let parsed,report;
      try {parsed=parseWorkbook(raw);report=audit(parsed);}catch(error){fail(error.message);}
      const id=await saveVersion({db,env,current,filename,raw,parsed,report,user,uploadId,authVersion:session.auth_version});
      if(stagingKey)try{await env.WORKBOOKS.delete(stagingKey);}catch{console.error('TKB staging cleanup deferred');}
      response=json({ok:true,version:id,audit:report},201);
    } else if((path==='/api/preview'||path==='/api/proposals')&&method==='POST') {
      requireUser();await rate(path.endsWith('preview')?'preview':'proposal',path.endsWith('preview')?120:30,path.endsWith('preview')?600:3600);
      const data=await body(request),current=await latest();
      if(!current)fail('Quản lý cần nhập Excel trước khi gửi đề xuất.');
      if(data.version!==current.id)fail('Lịch đã cập nhật. Vui lòng tải lại để tạo đề xuất mới.',409);
      let proposed;try{proposed=propose(JSON.parse(current.schedule),data.swaps);}catch(error){fail(error.message);}
      if(path.endsWith('preview')) response=json({changes:proposed.changes,audit:proposed.audit,version:current.id});
      else {
        const author=field(data,'author',2,100),reason=field(data,'reason',5,1500);
        const result=await stmt('INSERT INTO proposals(base_version,author,reason,swaps,changes,audit,created_at) SELECT ?,?,?,?,?,?,? WHERE (SELECT MAX(id) FROM versions)=?',current.id,author,reason,JSON.stringify(data.swaps),JSON.stringify(proposed.changes),JSON.stringify(proposed.audit),now(),current.id).run();
        if(!result.meta.changes)fail('Lịch đã cập nhật. Vui lòng tải lại.',409);
        response=json({ok:true,id:result.meta.last_row_id,audit:proposed.audit},201);
      }
    } else if(path==='/api/proposals'&&method==='GET') {
      requireUser();const proposals=await all('SELECT id,base_version,author,reason,changes,audit,status,created_at,reviewer,review_note,reviewed_at,result_version FROM proposals ORDER BY id DESC LIMIT 300');
      response=json({proposals:proposals.map(p=>({...p,changes:JSON.parse(p.changes),audit:JSON.parse(p.audit)}))});
    } else if(/^\/api\/proposals\/\d+\/review$/.test(path)&&method==='POST') {
      const user=requireUser('manager'),id=Number(path.split('/')[3]),data=await body(request);
      if(!['approve','reject'].includes(data.action))fail('Thao tác duyệt không hợp lệ.');
      const note=field({...data,note:data.note??''},'note',data.action==='reject'?5:0,1500);
      const proposal=await first('SELECT * FROM proposals WHERE id=?',id),current=await latest();
      if(!proposal)fail('Không tìm thấy đề xuất.',404);
      if(proposal.status!=='pending'||!current||proposal.base_version!==current.id)fail('Đề xuất đã xử lý hoặc thuộc phiên bản cũ. Vui lòng tải lại.',409);
      if(data.action==='reject') {
        const result=await stmt("UPDATE proposals SET status='rejected',reviewer=?,review_note=?,reviewed_at=? WHERE id=? AND status='pending' AND base_version=(SELECT MAX(id) FROM versions)",user.name,note,now(),id).run();
        if(!result.meta.changes)fail('Đề xuất đã xử lý hoặc thuộc phiên bản cũ.',409);
        response=json({ok:true,version:null});
      } else {
        const base=JSON.parse(current.schedule),swaps=JSON.parse(proposal.swaps);let prepared;
        try{prepared=propose(base,swaps);}catch(error){fail(error.message);}
        if(prepared.audit.issues.length)fail('Phương án còn lỗi bắt buộc nên chưa thể duyệt.',422,{audit:prepared.audit});
        const workbook=await env.WORKBOOKS.get(current.workbook_key);if(!workbook)fail('Không tìm thấy file Excel trong kho lưu trữ.',503);
        let applied;try{applied=applyProposal(new Uint8Array(await workbook.arrayBuffer()),base,swaps);}catch(error){fail(error.message);}
        const version=await saveVersion({db,env,current,filename:current.filename,raw:applied.raw,parsed:applied.schedule,report:applied.audit,user,proposalId:id,note});
        response=json({ok:true,version});
      }
    } else if(path==='/api/versions'&&method==='GET') {
      requireUser();response=json({versions:await all('SELECT id,filename,created_at,author,description FROM versions ORDER BY id DESC LIMIT 100')});
    } else if(path==='/api/export'&&method==='GET') {
      const id=url.searchParams.get('version');if(id&&!/^[1-9]\d*$/.test(id))fail('Phiên bản không hợp lệ.');
      const current=id?await first('SELECT * FROM versions WHERE id=?',Number(id)):await latest();
      if(!current)fail('Chưa có file Excel để tải.',404);
      const file=await env.WORKBOOKS.get(current.workbook_key);if(!file)fail('Không tìm thấy file Excel trong kho lưu trữ.',503);
      response=new Response(file.body,{headers:{'Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','Content-Disposition':`attachment; filename="TKB_phien_ban_${current.id}.xlsx"`}});
    } else fail('Không tìm thấy API hoặc phương thức không được hỗ trợ.',404);
    return secure(response,cookie);
  } catch(error) {
    if(error instanceof ApiError)return secure(json({error:error.message,...error.extra},error.status),cookie);
    console.error('TKB API failure',error.name); // Do not log credentials or database payloads.
    return secure(json({error:'Máy chủ chưa sẵn sàng. Vui lòng kiểm tra cấu hình hoặc thử lại.'},503),cookie);
  }
}

async function saveVersion({db,env,current,filename,raw,parsed,report,user,proposalId=null,note='',uploadId=null,authVersion=null}) {
  const operation=crypto.randomUUID(),key=`versions/${operation}.xlsx`,base=current?.id||0,id=base+1,stamp=now();
  const schedule=JSON.stringify(parsed),auditReport=JSON.stringify(report);
  if(new TextEncoder().encode(schedule+auditReport).length>1500000)fail('Dữ liệu lịch vượt giới hạn một phiên bản.');
  await env.WORKBOOKS.put(key,raw,{httpMetadata:{contentType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}});
  const s=(sql,...args)=>db.prepare(sql).bind(...args);
  const statements=[s(`INSERT INTO versions(id,operation_id,filename,workbook_key,schedule,audit,created_at,author,description)
    SELECT ?,?,?,?,?,?,?,?,? WHERE COALESCE((SELECT MAX(id) FROM versions),0)=?
    ${proposalId?'AND EXISTS(SELECT 1 FROM proposals WHERE id=? AND status=\'pending\' AND base_version=?)':''}
    ${uploadId?'AND EXISTS(SELECT 1 FROM upload_tickets WHERE id=? AND user_id=? AND auth_version=? AND used=0 AND expires_at>?)':''}`,
    id,operation,filename,key,schedule,auditReport,stamp,user.name,proposalId?`Duyệt đề xuất #${proposalId}`:'Nhập từ Excel',base,...(proposalId?[proposalId,base]:[]),...(uploadId?[uploadId,user.id,authVersion,Math.floor(Date.now()/1000)]:[]))];
  if(uploadId)statements.push(s('UPDATE upload_tickets SET used=1 WHERE id=? AND EXISTS(SELECT 1 FROM versions WHERE operation_id=?)',uploadId,operation));
  if(proposalId)statements.push(s("UPDATE proposals SET status='approved',reviewer=?,review_note=?,reviewed_at=?,result_version=? WHERE id=? AND EXISTS(SELECT 1 FROM versions WHERE operation_id=?)",user.name,note,stamp,id,proposalId,operation));
  statements.push(s("UPDATE proposals SET status='stale',review_note='Lịch gốc đã được cập nhật. Cần tạo đề xuất mới.' WHERE status='pending' AND EXISTS(SELECT 1 FROM versions WHERE operation_id=?)",operation));
  // D1 batch is one transaction. Every follow-up write is guarded by our operation UUID.
  // Never delete R2 after an ambiguous network failure: the D1 commit may have succeeded.
  const result=await db.batch(statements);
  if(!result[0].meta.changes) {await env.WORKBOOKS.delete(key);fail('Lịch hoặc đề xuất đã thay đổi. Vui lòng tải lại.',409);}
  return id;
}

async function readWorkbook(stream) {
  const reader=stream.getReader(),chunks=[];let size=0;
  while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>MAX_UPLOAD){await reader.cancel();fail('File quá lớn (tối đa 15 MB).',413);}chunks.push(value);}
  const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}return bytes;
}

function secure(response,cookie) {
  const result=new Response(response.body,response);
  result.headers.set('Cache-Control','no-store');
  result.headers.set('X-Content-Type-Options','nosniff');
  result.headers.set('X-Frame-Options','DENY');
  result.headers.set('Referrer-Policy','same-origin');
  result.headers.set('Content-Security-Policy',"default-src 'none'; frame-ancestors 'none'");
  if(cookie)result.headers.set('Set-Cookie',cookie);
  return result;
}
