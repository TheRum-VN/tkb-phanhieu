import { scryptAsync } from '@noble/hashes/scrypt.js';
const encoder = new TextEncoder();
const hex = bytes => Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2,'0')).join('');
export const randomToken = () => hex(crypto.getRandomValues(new Uint8Array(32)));
export const digest = async value => hex(await crypto.subtle.digest('SHA-256',encoder.encode(value)));

// Established scrypt implementation, matching the legacy Werkzeug parameters.
const derive = (password,salt) => scryptAsync(encoder.encode(password),encoder.encode(salt),{N:32768,r:8,p:1,dkLen:64,maxmem:48*1024*1024});
export async function hashPassword(password) { const salt=randomToken(); return `scrypt:32768:8:1$${salt}$${hex(await derive(password,salt))}`; }
export function equal(a,b) { if(typeof a!=='string'||typeof b!=='string')return false; const aa=encoder.encode(a),bb=encoder.encode(b); if(aa.length!==bb.length)return false; let diff=0;for(let i=0;i<aa.length;i++)diff|=aa[i]^bb[i];return diff===0; }
export async function verifyPassword(password,stored) { const [scheme,salt,expected]=stored.split('$'); return scheme==='scrypt:32768:8:1' && /^[a-zA-Z0-9]{16,64}$/.test(salt) && /^[a-f0-9]{128}$/.test(expected) && equal(hex(await derive(password,salt)),expected); }
export const publicUser = user => user ? {id:user.id,username:user.username,name:user.name,active:user.active,role:user.username.toLowerCase()==='thanhkthp2'?'superadmin':user.role} : null;
export function cookieName(request) { return new URL(request.url).protocol==='https:'?'__Host-tkb_session':'tkb_local_session'; }
export function sessionCookie(request,token) { return `${cookieName(request)}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=28800${new URL(request.url).protocol==='https:'?'; Secure':''}`; }
export async function loadSession(request,db) {
  const token=(request.headers.get('Cookie')||'').split(';').map(c=>c.trim()).find(c=>c.startsWith(cookieName(request)+'='))?.split('=')[1];
  if(!token||!/^[a-f0-9]{64}$/.test(token)) return null;
  const session=await db.prepare('SELECT * FROM sessions WHERE token_hash=? AND expires_at>?').bind(await digest(token),Math.floor(Date.now()/1000)).first();
  if(!session)return null;
  const user=session.user_id?await db.prepare('SELECT * FROM users WHERE id=? AND active=1 AND auth_version=?').bind(session.user_id,session.auth_version).first():null;
  return {...session,user:publicUser(user)};
}
export async function newSession(request,db,user=null,previous=null) {
  const token=randomToken(),csrf=randomToken(),tokenHash=await digest(token),expires=Math.floor(Date.now()/1000)+28800;
  const statements=[db.prepare('DELETE FROM sessions WHERE expires_at<=?').bind(Math.floor(Date.now()/1000))];
  if(previous)statements.push(db.prepare('DELETE FROM sessions WHERE token_hash=?').bind(previous.token_hash));
  statements.push(db.prepare('INSERT INTO sessions(token_hash,csrf,user_id,auth_version,expires_at) VALUES(?,?,?,?,?)').bind(tokenHash,csrf,user?.id??null,user?.auth_version??0,expires));
  await db.batch(statements);
  return {cookie:sessionCookie(request,token),session:{token_hash:tokenHash,csrf,user:publicUser(user)}};
}
