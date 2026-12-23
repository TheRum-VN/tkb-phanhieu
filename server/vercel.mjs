import { createClient } from '@libsql/client/web';
import { createDatabase } from './libsql.mjs';
import { createWorkbookStore,issueUploadToken } from './blob.mjs';
import { handleApi } from '../cloudflare/api.mjs';

let cached;
export function platformEnvironment(source=process.env) {
  const {TURSO_DATABASE_URL:url,TURSO_AUTH_TOKEN:authToken,BLOB_READ_WRITE_TOKEN:blobToken,TKB_SETUP_TOKEN}=source;
  if(!url||!authToken||!blobToken)throw new Error('Missing persistent database/storage configuration.');
  if(!/^(?:libsql|https):\/\//.test(url))throw new Error('Production requires a remote Turso database.');
  if(!cached||cached.url!==url||cached.authToken!==authToken||cached.blobToken!==blobToken) {
    cached={url,authToken,blobToken,env:{DB:createDatabase(createClient({url,authToken,intMode:'number'})),WORKBOOKS:createWorkbookStore(blobToken),ISSUE_UPLOAD_TOKEN:options=>issueUploadToken(blobToken,options)}};
  }
  return {...cached.env,TKB_SETUP_TOKEN};
}

export function normalizeRequest(request,hosted=process.env.VERCEL==='1') {
  const url=new URL(request.url),route=url.searchParams.get('__tkb_path');
  if(route!==null) {
    if(!/^[a-z0-9/-]*$/.test(route)||route.includes('//'))throw new Error('Invalid API route.');
    url.pathname='/api/'+route;url.searchParams.delete('__tkb_path');
  }
  const headers=new Headers(request.headers);
  // Vercel overwrites x-forwarded-for. Never trust a caller's Cloudflare header.
  headers.set('CF-Connecting-IP',hosted?(headers.get('x-forwarded-for')||'unknown').split(',')[0].trim():'local');
  return new Request(url,{method:request.method,headers,body:request.body,duplex:'half'});
}

export function createVercelHandler(getEnv=platformEnvironment) {
  return async request=>{
    try{return await handleApi(normalizeRequest(request),getEnv());}
    catch(error){console.error('TKB configuration failure',error.name);return Response.json({error:'Ứng dụng chưa được cấu hình cơ sở dữ liệu hoặc kho Excel. Vui lòng liên hệ quản trị.'},{status:503,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});}
  };
}
