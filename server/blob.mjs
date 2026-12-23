import * as blob from '@vercel/blob';
import { generateClientTokenFromReadWriteToken } from '@vercel/blob/client';
export const XLSX_TYPE='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
export function createWorkbookStore(token,sdk=blob) {
  const valid=key=>{if(!/^(?:versions|uploads)\/[a-f0-9-]+\.xlsx$/.test(key))throw new Error('Invalid workbook key.');return key;};
  return {
    async put(key,raw) {return sdk.put(valid(key),raw,{access:'private',token,addRandomSuffix:false,allowOverwrite:false,contentType:XLSX_TYPE});},
    async get(key) {
      const result=await sdk.get(valid(key),{access:'private',token,useCache:false});
      if(!result||result.statusCode!==200)return null;
      return {body:result.stream,size:result.blob.size,arrayBuffer:()=>new Response(result.stream).arrayBuffer()};
    },
    async delete(key) {await sdk.del(valid(key),{token});}
  };
}
export const issueUploadToken=(token,{pathname,validUntil})=>generateClientTokenFromReadWriteToken({token,pathname,validUntil,maximumSizeInBytes:15*1024*1024,allowedContentTypes:[XLSX_TYPE,'application/octet-stream'],addRandomSuffix:false,allowOverwrite:false,ttlDays:1});
