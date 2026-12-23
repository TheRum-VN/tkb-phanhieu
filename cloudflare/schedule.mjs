import { unpack, readSheets, patchCells, columnName } from './workbook.mjs';

export const CLASSES = Object.fromEntries(Array.from({length: 5}, (_, i) => i + 1).flatMap(g => Array.from({length: g <= 3 ? 5 : 4}, (_, i) => [`${g}B${i + 1}`, i < (g <= 3 ? 3 : 2) ? 'Phân hiệu' : 'Điểm trường chính'])));
const QUOTA = {1: [12,3,3,2], 2: [10,3,5,2], 3: [7,2,5,2], 4: [7,1,5,1], 5: [7,1,5,1]};
const ALIASES = Object.create(null);
for (const [code, aliases] of Object.entries({english:['ta','tieng anh'],tech:['cn','cong nghe'],pe:['gd tc','gdtc','giao duc the chat'],art:['mt','mi thuat','my thuat'],music:['an','am nhac'],computing:['tin','tin hoc'],viet:['tv','t viet','tieng viet'],math:['toan'],vietbs:['tvbs','t viet bs','tieng viet bs','t viet bo sung','tieng viet bo sung'],mathbs:['toanbs','toan bs','toan bo sung'],nature:['tnxh','tu nhien va xa hoi'],ethics:['dd','dao duc'],history:['ls dl','lich su dia li','lich su va dia li','lich su dia ly'],science:['khoa hoc'],experiential:['hdtn','hoat dong trai nghiem']})) for (const alias of aliases) ALIASES[alias] = code;
export const norm = value => String(value || '').replaceAll('đ','d').replaceAll('Đ','D').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const teacherKey = value => String(value || '').normalize('NFC').toLowerCase().replace(/\s+/g,' ').trim();
export const subjectCode = value => ALIASES[norm(value)] || norm(value);
const classCode = value => String(value || '').match(/([1-5]\s*[Bb]\s*[1-5])(?!\d)/)?.[1].replace(/\s/g,'').toUpperCase() || null;
const slot = item => `${item.class}:${item.day}:${item.period}`;
const group = (items, key) => { const map = new Map(); for (const item of items) { const k = key(item); if (!map.has(k)) map.set(k,[]); map.get(k).push(item); } return map; };
const count = items => { const result = new Map(); for (const value of items) result.set(value,(result.get(value)||0)+1); return Object.fromEntries(result); };
const counterSignature = values => JSON.stringify(Object.entries(count(values)).sort(([a],[b]) => a.localeCompare(b)));

function timeRows(sheet) {
  let day = null, session = null;
  const rows = [], seen = new Set(), days = ['hai','ba','tu','nam','sau'];
  for (let row = 6; row <= sheet.maxRow; row++) {
    const d = norm(sheet.get(row,1));
    const dayIndex = days.indexOf(d.replace(/^thu /,''));
    if (dayIndex >= 0 || /^thu [2-6]$/.test(d)) { day = dayIndex >= 0 ? dayIndex + 2 : Number(d.slice(-1)); session = null; }
    const s = norm(sheet.get(row,2));
    if (s === 'sang' || s === 'chieu') session = s;
    const raw = sheet.get(row,3);
    let period = raw.trim() ? Number(raw) : NaN;
    if (day && Number.isInteger(period) && period >= 1 && period <= 7) {
      if (session === 'chieu' && period <= 3) period += 4;
      if (session === 'sang' && period > 4) throw new Error(`${sheet.name}: tiết sáng không hợp lệ tại hàng ${row}.`);
      const key = `${day}:${period}`;
      if (seen.has(key)) throw new Error(`${sheet.name}: lặp thứ ${day}, tiết ${period}.`);
      seen.add(key); rows.push([row,day,period]);
    }
  }
  return rows;
}

export function parseWorkbook(raw) {
  const sheets = readSheets(unpack(raw)), grades = new Map();
  let specialist;
  for (const sheet of sheets) {
    const match = norm(sheet.name).match(/^khoi\s*([1-5])$/);
    if (match) { const grade = Number(match[1]); if (grades.has(grade)) throw new Error(`Trùng sheet Khối ${grade}.`); grades.set(grade,sheet); }
    if (norm(sheet.name) === 'chuyen ban') { if (specialist) throw new Error('Trùng sheet Chuyên ban.'); specialist = sheet; }
  }
  if (grades.size !== 5 || !specialist) throw new Error('Cần đủ 5 sheet Khối 1–5 và sheet Chuyên ban (chấp nhận khoảng trắng trong tên).');
  if ([...grades.values(),specialist].some(s => s.maxRow > 300 || s.maxColumn > 120)) throw new Error('Bố cục vượt phạm vi mẫu: tối đa 300 hàng, 120 cột mỗi sheet TKB.');
  const lessons = [], classes = {}, structural = [];
  for (const [grade, sheet] of [...grades].sort(([a],[b]) => a-b)) {
    const headers = new Map();
    for (let col = 4; col <= sheet.maxColumn; col += 2) {
      const header = sheet.get(5,col), cls = classCode(header);
      if (!cls) continue;
      if (classes[cls] || Number(cls[0]) !== grade || !CLASSES[cls]) throw new Error(`Lớp ${cls} trùng, sai khối hoặc ngoài danh sách lớp tại ${sheet.name}.`);
      const name = header.replace(/[1-5]\s*[Bb]\s*[1-5]/g,'').replace(/\n/g,' ').replace(/GV\s*chủ\s*nhiệm\s*[:\-–—]?/gi,'').replace(/^[ \-–—,:]+|[ \-–—,:]+$/g,'');
      if (!name) throw new Error(`Chưa đọc được tên GVCN của ${cls} trong tiêu đề hàng 5.`);
      classes[cls] = {name:cls,grade,gvc:name,location:CLASSES[cls]}; headers.set(col,cls);
    }
    if (!headers.size) throw new Error(`${sheet.name}: không thấy mã lớp tại D5, F5, H5… theo mẫu hiện hành.`);
    for (const [row,day,period] of timeRows(sheet)) for (const [col,cls] of headers) {
      const subjectCell = `${columnName(col)}${row}`, teacherAddr = `${columnName(col+1)}${row}`;
      if (sheet.formulas.has(subjectCell) || sheet.formulas.has(teacherAddr)) throw new Error(`${sheet.name}!${subjectCell}: ô lịch có công thức; cần dùng giá trị trực tiếp.`);
      const subject = sheet.get(row,col).trim();
      if (!subject || norm(subject).includes('sinh hoat chuyen mon')) continue;
      lessons.push({id:`${sheet.name}!${subjectCell}`,class:cls,grade,day,period,subject,code:subjectCode(subject),teacher_cell:sheet.get(row,col+1).trim(),teacher_addr:teacherAddr,subject_cell:subjectCell,sheet:sheet.name,gvc:classes[cls].gvc,location:CLASSES[cls]});
    }
  }
  const columns = {}, rows = {}, specials = [], teachers = new Set();
  for (let col = 4; col <= specialist.maxColumn; col++) {
    const teacher = specialist.get(5,col).trim();
    if (teacher && norm(teacher) !== 'gv cb') { if (teachers.has(teacherKey(teacher))) throw new Error(`Tên GV chuyên bị trùng: ${teacher}.`); teachers.add(teacherKey(teacher)); Object.defineProperty(columns,teacher,{value:col,enumerable:true,writable:true,configurable:true}); }
  }
  for (const [row,day,period] of timeRows(specialist)) {
    rows[`${day}:${period}`] = row;
    for (const [teacher,col] of Object.entries(columns)) {
      const cell = `${columnName(col)}${row}`;
      if (specialist.formulas.has(cell)) throw new Error(`Chuyên ban!${cell}: ô lịch có công thức.`);
      const value = specialist.get(row,col).trim(); if (!value) continue;
      const cls = classCode(value);
      if (!cls) { structural.push({rule:'unknown_specialist',message:`Chuyên ban!${cell}: chưa hiểu “${value}”.`}); continue; }
      const code = value.slice(0,value.search(/[1-5]\s*[Bb]\s*[1-5]/)).replace(/[ \-–—:]+$/g,'');
      specials.push({class:cls,day,period,teacher,code:subjectCode(code),raw_code:code,entry:value,location:CLASSES[cls] || '',cell});
    }
  }
  if (!lessons.length) throw new Error('File chưa có tiết học để hiển thị.');
  return {lessons,classes,specialists:specials,specialist_columns:columns,specialist_rows:rows,specialist_sheet:specialist.name,sheets:sheets.map(s=>s.name),structural};
}

export function audit(schedule, baseline = null) {
  const issues = structuredClone(schedule.structural || []), warnings = [];
  const flag = (rule,message) => issues.push({rule,message});
  const {lessons,specialists:specials} = schedule, byClass = group(lessons,l=>l.class), bySlot = group(lessons,slot), specSlot = group(specials,slot);
  const teacherSlot = group(specials,s=>`${teacherKey(s.teacher)}:${s.day}:${s.period}`);
  for (const special of specials) {
    const matching = bySlot.get(slot(special)) || [];
    if (!matching.length || matching[0].code !== special.code) flag('subject_mismatch',`${special.teacher} · ${special.class} · thứ ${special.day}, tiết ${special.period}: môn ở Chuyên ban không khớp sheet lớp.`);
    else if (matching[0].teacher_cell && teacherKey(matching[0].teacher_cell) !== teacherKey(special.teacher)) flag('teacher_mismatch',`${special.class} · thứ ${special.day}, tiết ${special.period}: tên GV giữa hai sheet không khớp.`);
  }
  for (const values of bySlot.values()) if (values.length>1) flag('class_overlap',`${values[0].class} · thứ ${values[0].day}, tiết ${values[0].period}: nhiều môn cùng giờ.`);
  for (const values of specSlot.values()) if (values.length>1) flag('specialist_overlap',`${values[0].class} · thứ ${values[0].day}, tiết ${values[0].period}: nhiều GV chuyên cùng lớp.`);
  for (const lesson of lessons) {
    if (specSlot.has(slot(lesson))) continue;
    if (lesson.teacher_cell) flag('missing_specialist',`${lesson.class} · thứ ${lesson.day}, tiết ${lesson.period}: có GV CB nhưng thiếu trên Chuyên ban.`);
    const key = `${teacherKey(lesson.teacher_cell || lesson.gvc)}:${lesson.day}:${lesson.period}`;
    if (!teacherSlot.has(key)) teacherSlot.set(key,[]); teacherSlot.get(key).push(lesson);
  }
  for (const [key,values] of teacherSlot) if (values.length>1) { const [period,day,...teacher] = key.split(':').reverse(); flag('teacher_overlap',`${teacher.reverse().join(':')} · thứ ${day}, tiết ${period}: trùng lịch tại ${values.map(v=>v.class).join(', ')}.`); }
  for (const values of group(specials,s=>`${teacherKey(s.teacher)}:${s.day}`).values()) for (const [a,b] of [[1,2],[3,4],[5,6],[6,7]]) {
    if (values.filter(s=>s.period===a).some(x=>values.filter(s=>s.period===b).some(y=>x.location!==y.location))) flag('forbidden_move',`${teacherKey(values[0].teacher)} · thứ ${values[0].day}: đổi điểm trường giữa tiết ${a} và ${b}.`);
  }
  for (const [cls,values] of byClass) {
    const slots = new Map(values.map(l=>[`${l.day}:${l.period}`,l]));
    for (const lesson of values) if (['vietbs','mathbs'].includes(lesson.code)) {
      if (lesson.day===2 || lesson.period<=4) flag('supplementary_time',`${cls} · thứ ${lesson.day}, tiết ${lesson.period}: tiết bổ sung chỉ được học chiều thứ Ba–Sáu.`);
      const following = slots.get(`${lesson.day}:${lesson.period+1}`);
      if (following && ['vietbs','mathbs'].includes(following.code)) flag('supplementary_adjacent',`${cls} · thứ ${lesson.day}: hai tiết bổ sung liền nhau (${lesson.period}–${following.period}).`);
    }
    const grade = Number(cls[0]);
    if (grade===2) for (let day=2; day<=6; day++) { const counts = count(values.filter(l=>l.day===day).map(l=>l.code)); if (counts.viet!==2 || counts.math!==1) flag('grade2_core',`${cls} · thứ ${day}: cần 2 tiết Tiếng Việt chính và 1 tiết Toán chính.`); }
    if (grade>=3) { const periods = new Set(values.filter(l=>l.day===4 && l.period<=4 && l.code==='viet').map(l=>l.period)); if (![1,2,3].some(p=>periods.has(p)&&periods.has(p+1))) flag('wednesday_viet',`${cls}: sáng thứ Tư cần 2 tiết Tiếng Việt chính liên tiếp.`); }
    const counts = count(values.map(l=>l.code));
    ['viet','vietbs','math','mathbs'].forEach((code,index)=>{ const actual=counts[code] || 0, expected=QUOTA[grade][index]; if(actual!==expected) warnings.push({rule:'reference_quota',message:`${cls} · ${code}: ${actual} tiết; định mức tham chiếu ${expected}. Cần đối chiếu phân phối được duyệt.`}); });
  }
  const missing = Object.keys(CLASSES).filter(cls=>!schedule.classes[cls]).sort();
  if(missing.length) warnings.push({rule:'missing_classes',message:'Chưa thấy các lớp theo danh sách tham chiếu: '+missing.join(', ')});
  if(baseline) {
    if(counterSignature(lessons.map(l=>`${l.class}:${l.code}`))!==counterSignature(baseline.lessons.map(l=>`${l.class}:${l.code}`))) flag('lesson_count','Phương án thay đổi số tiết/môn/lớp so với bản đang áp dụng.');
    if(counterSignature(specials.map(s=>`${s.class}:${s.code}:${teacherKey(s.teacher)}`))!==counterSignature(baseline.specialists.map(s=>`${s.class}:${s.code}:${teacherKey(s.teacher)}`))) flag('assignment_changed','Phương án thay đổi phân công giáo viên chuyên so với bản đang áp dụng.');
  }
  return {issues,warnings,passed:!issues.length,counts:count(issues.map(i=>i.rule)),scope:'Kiểm tra trùng giờ, đồng bộ 6 sheet, tiết bổ sung, di chuyển, chính khóa khối 2 và sáng thứ Tư khối 3–5. Định mức tham chiếu và chất lượng sư phạm cần quản lý đối chiếu.'};
}

export function publicSchedule(schedule) {
  const result = structuredClone(schedule), specials = new Map(schedule.specialists.map(s=>[slot(s),s]));
  for(const lesson of result.lessons) { const special=specials.get(slot(lesson)); lesson.teacher=special?.teacher || lesson.teacher_cell || lesson.gvc; lesson.specialist=!!special; }
  return result;
}

export function propose(schedule,swaps) {
  if(!Array.isArray(swaps) || swaps.length<1 || swaps.length>20) throw new Error('Một đề xuất cần từ 1 đến 20 cặp đổi tiết.');
  const result=structuredClone(schedule), lookup=new Map(result.lessons.map(l=>[l.id,l]));
  for(const swap of swaps) {
    if(!swap || typeof swap.source!=='string' || typeof swap.target!=='string') throw new Error('Mã tiết trong cặp đổi không hợp lệ.');
    const a=lookup.get(swap.source), b=lookup.get(swap.target);
    if(!a || !b || a.id===b.id || a.class!==b.class) throw new Error('Chọn hai tiết đang có học, khác vị trí và cùng một lớp.');
    for(const special of result.specialists) if(special.class===a.class) {
      const destination=special.day===a.day && special.period===a.period ? b : special.day===b.day && special.period===b.period ? a : null;
      if(destination) { if(!result.specialist_rows[`${destination.day}:${destination.period}`]) throw new Error('Sheet Chuyên ban không có khung giờ đích tương ứng.'); special.day=destination.day; special.period=destination.period; }
    }
    for(const key of ['subject','code','teacher_cell']) [a[key],b[key]]=[b[key],a[key]];
  }
  const original=new Map(publicSchedule(schedule).lessons.map(l=>[l.id,l])), changes=[];
  for(const lesson of publicSchedule(result).lessons) { const before=original.get(lesson.id); if(['subject','teacher','teacher_cell'].some(k=>before[k]!==lesson[k])) changes.push({id:lesson.id,class:lesson.class,day:lesson.day,period:lesson.period,before:before.subject,after:lesson.subject,teacher_before:before.teacher,teacher_after:lesson.teacher}); }
  if(!changes.length) throw new Error('Các cặp đổi này không tạo thay đổi. Vui lòng chọn lại.');
  return {schedule:result,changes,audit:audit(result,schedule)};
}

export function applyProposal(raw,schedule,swaps) {
  const desired=propose(schedule,swaps);
  if(desired.audit.issues.length) throw new Error('Phương án còn vi phạm điều kiện bắt buộc; chưa thể duyệt.');
  const old=new Map(schedule.lessons.map(l=>[l.id,l])), edits=[];
  for(const lesson of desired.schedule.lessons) for(const [key,address] of [['subject','subject_cell'],['teacher_cell','teacher_addr']]) if(lesson[key]!==old.get(lesson.id)[key]) edits.push([lesson.sheet,lesson[address],lesson[key]]);
  const specCells=s=>new Map(s.specialists.map(x=>[JSON.stringify([x.teacher,x.day,x.period]),x.entry]));
  const before=specCells(schedule), after=specCells(desired.schedule);
  for(const key of new Set([...before.keys(),...after.keys()])) if((before.get(key)||'')!==(after.get(key)||'')) {
    const [teacher,day,period]=JSON.parse(key), row=desired.schedule.specialist_rows[`${day}:${period}`], col=desired.schedule.specialist_columns[teacher];
    edits.push([desired.schedule.specialist_sheet,`${columnName(col)}${row}`,after.get(key)||'']);
  }
  const patched=patchCells(raw,edits), actual=parseWorkbook(patched), report=audit(actual,schedule);
  const signature=(s,special=false)=>JSON.stringify((special?s.specialists.map(x=>[x.teacher,x.class,x.day,x.period,x.code]):s.lessons.map(x=>[x.id,x.subject,x.teacher_cell])).map(x=>JSON.stringify(x)).sort());
  if(report.issues.length || signature(actual)!==signature(desired.schedule) || signature(actual,true)!==signature(desired.schedule,true)) throw new Error('Kiểm tra Excel sau cập nhật không đạt. Lịch chính thức chưa được thay đổi.');
  return {raw:patched,schedule:actual,changes:desired.changes,audit:report};
}
