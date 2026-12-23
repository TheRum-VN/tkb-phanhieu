import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { parseWorkbook, audit, propose, applyProposal, subjectCode } from '../../cloudflare/schedule.mjs';
import { hashPassword, verifyPassword } from '../../cloudflare/auth.mjs';
import { scryptSync } from 'node:crypto';

const raw=new Uint8Array(readFileSync(new URL('./fixtures/synthetic.xlsx',import.meta.url)));
const expected=JSON.parse(readFileSync(new URL('./fixtures/expected.json',import.meta.url),'utf8'));
const swaps=[{source:'Khối 1!D6',target:'Khối 1!D7'}];
test('Cloudflare parser and all audit messages match the Python reference',()=>{
  const schedule=parseWorkbook(raw);
  assert.deepEqual(schedule,expected.schedule);
  assert.deepEqual(audit(schedule),expected.audit);
  assert.equal(Object.keys(schedule.classes).length,23);
});
test('approval updates both sheets and preserves every unrelated OOXML part',()=>{
  const parsed=parseWorkbook(raw),result=applyProposal(raw,parsed,swaps);
  assert.equal(result.audit.passed,true);assert.equal(result.changes.length,2);
  assert.equal(result.schedule.specialists[0].period,2);
  const before=unzipSync(raw),after=unzipSync(result.raw);
  assert.deepEqual(Object.keys(after),Object.keys(before));
  const changed=Object.keys(before).filter(name=>!Buffer.from(before[name]).equals(Buffer.from(after[name])));
  assert.deepEqual(changed,['xl/worksheets/sheet1.xml','xl/worksheets/sheet6.xml']);
  assert.ok(Object.keys(after).some(n=>n.includes('drawings/')));
});
test('inserting an absent specialist cell preserves the worksheet',()=>{
  const parts=unzipSync(raw),path='xl/worksheets/sheet6.xml';
  parts[path]=strToU8(strFromU8(parts[path]).replace(/<c r="D7"[^>]*(?:\/>|>.*?<\/c>)/,''));
  const modified=zipSync(parts),result=applyProposal(modified,parseWorkbook(modified),swaps);
  assert.equal(result.audit.passed,true);assert.equal(result.schedule.specialists[0].period,2);
});
test('invalid, cross-class, malformed and cancelling swaps are rejected',()=>{
  const parsed=parseWorkbook(raw);
  for(const invalid of [[],swaps.concat(swaps),[{source:[],target:'Khối 1!D6'}],[{source:'Khối 1!D6',target:'Khối 1!F6'}]])assert.throws(()=>propose(parsed,invalid));
  assert.throws(()=>parseWorkbook(new Uint8Array([1,2,3])));
});
test('all hard rules block invalid plans',()=>{
  const parsed=parseWorkbook(raw);
  parsed.specialists.push({class:'1B4',day:2,period:2,teacher:'GV chuyên thử nghiệm',code:'ethics',raw_code:'ĐĐ',entry:'ĐĐ-1B4',location:'Điểm trường chính',cell:'D7'});
  assert.ok(audit(parsed).counts.forbidden_move);
  const proposed=propose(parsed,swaps);
  assert.ok(proposed.audit.counts.teacher_overlap);
  assert.throws(()=>applyProposal(raw,parsed,swaps));
  const changed=parseWorkbook(raw);
  for(const lesson of changed.lessons)if(lesson.class==='1B1'&&lesson.day===3&&[5,6].includes(lesson.period)) {lesson.code='vietbs';lesson.subject='TVbs';}
  changed.lessons.find(l=>l.id==='Khối 2!D6').code='ethics';
  changed.lessons.find(l=>l.class==='3B1'&&l.day===4&&l.period===1).code='math';
  const report=audit(changed,parseWorkbook(raw));
  for(const rule of ['supplementary_adjacent','grade2_core','wednesday_viet','lesson_count'])assert.ok(report.counts[rule],rule);
  for(const alias of ['T.Việt-BS','Tiếng Việt bổ sung','TVbs','T. Việt bs'])assert.equal(subjectCode(alias),'vietbs');
  assert.equal(subjectCode('constructor'),'constructor');
});
test('passwords use standard scrypt and interoperate with Werkzeug parameters',async()=>{
  const hashed=await hashPassword('sample-password-123');
  assert.ok(await verifyPassword('sample-password-123',hashed));
  assert.equal(await verifyPassword('wrong',hashed),false);
  const salt='legacySalt123456',legacy=`scrypt:32768:8:1$${salt}$${scryptSync('legacy-password',salt,64,{N:32768,r:8,p:1,maxmem:48*1024*1024}).toString('hex')}`;
  assert.ok(await verifyPassword('legacy-password',legacy));
});
