'use strict';

let cleanupTimetableHeader = null;

// A separate header can follow page scrolling while the full table scrolls horizontally.
function setupTimetableHeader() {
  cleanupTimetableHeader?.();
  cleanupTimetableHeader = null;
  const scroll = $('.schedule-panel .table-scroll');
  if (!scroll) return;
  const table = $('table', scroll);
  if (!table) return;
  const head = $('thead', table);
  const overlay = document.createElement('div');
  overlay.className = 'timetable-sticky-header';
  overlay.setAttribute('aria-hidden', 'true');
  overlay.hidden = true;
  const row = document.createElement('div');
  row.className = 'timetable-sticky-row';
  overlay.append(row);
  document.body.append(overlay);
  let frame = 0, needsLayout = true;

  function update() {
    frame = 0;
    const bounds = scroll.getBoundingClientRect();
    const tableBounds = table.getBoundingClientRect();
    const headerBounds = head.getBoundingClientRect();
    if (needsLayout) {
      const headers = $$('th', head);
      row.style.gridTemplateColumns = headers.map(cell => `${cell.getBoundingClientRect().width}px`).join(' ');
      row.style.width = `${tableBounds.width}px`;
      row.replaceChildren(...headers.map(cell => {
        const copy = document.createElement('div');
        const style = getComputedStyle(cell);
        copy.className = 'timetable-sticky-cell';
        copy.innerHTML = cell.innerHTML;
        copy.style.font = style.font;
        copy.style.color = style.color;
        copy.style.backgroundColor = style.backgroundColor;
        if (cell.matches('.day-col,.session-col,.period-col')) {
          copy.classList.add('timetable-sticky-corner');
          copy.style.left = style.left;
        }
        return copy;
      }));
      needsLayout = false;
    }
    overlay.hidden = headerBounds.top >= 0 || tableBounds.bottom <= 0 || bounds.right <= 0 || bounds.left >= innerWidth;
    if (overlay.hidden) return;
    overlay.style.left = `${bounds.left + scroll.clientLeft}px`;
    overlay.style.width = `${scroll.clientWidth}px`;
    overlay.style.height = `${headerBounds.height}px`;
    overlay.style.top = `${Math.min(0, tableBounds.bottom - headerBounds.height)}px`;
    overlay.scrollLeft = scroll.scrollLeft;
  }
  function scheduleUpdate() {
    if (!frame) frame = requestAnimationFrame(update);
  }
  function resized() { needsLayout = true; scheduleUpdate(); }
  function syncScroll() { scroll.scrollLeft = overlay.scrollLeft; }
  const observer = new ResizeObserver(resized);
  observer.observe(scroll);
  observer.observe(table);
  observer.observe(head);
  window.addEventListener('scroll', scheduleUpdate, {passive:true});
  window.addEventListener('resize', resized, {passive:true});
  scroll.addEventListener('scroll', scheduleUpdate, {passive:true});
  overlay.addEventListener('scroll', syncScroll, {passive:true});
  update();
  cleanupTimetableHeader = () => {
    cancelAnimationFrame(frame);
    observer.disconnect();
    window.removeEventListener('scroll', scheduleUpdate);
    window.removeEventListener('resize', resized);
    scroll.removeEventListener('scroll', scheduleUpdate);
    overlay.removeEventListener('scroll', syncScroll);
    overlay.remove();
  };
}

// Slot IDs stay fixed. Only lesson content moves, matching the server's swap model.
function restoreWorkspaceDraft() {
  if (draftRestored || !state.data.schedule || !state.session?.manager) return;
  draftRestored = true;
  workspaceDraft.version = state.data.version;
  try {
    const saved = JSON.parse(sessionStorage.getItem('tkb-workspace-draft'));
    const ids = new Map(state.data.schedule.lessons.map(x => [x.id,x.class]));
    if (saved && Array.isArray(saved.swaps) && saved.swaps.length <= 20 && saved.swaps.every(s =>
      typeof s.source === 'string' && typeof s.target === 'string' && s.source !== s.target && ids.has(s.source) && ids.get(s.source) === ids.get(s.target))) {
      workspaceDraft.version = saved.version;
      workspaceDraft.swaps = saved.swaps;
    }
  } catch { /* Storage is optional; editing also works in memory. */ }
}
function saveWorkspaceDraft() {
  try {
    if (workspaceDraft.swaps.length) sessionStorage.setItem('tkb-workspace-draft',JSON.stringify({version:workspaceDraft.version,swaps:workspaceDraft.swaps}));
    else sessionStorage.removeItem('tkb-workspace-draft');
  } catch { /* Private browsing can disable storage. */ }
}
function draftIsStale() { return workspaceDraft.swaps.length > 0 && workspaceDraft.version !== state.data.version; }
function workingLessons() {
  const lessons = state.data.schedule.lessons.map(x => ({...x}));
  if (draftIsStale() || !state.session?.manager) return lessons;
  const slots = new Map(lessons.map(x => [x.id,x]));
  for (const swap of workspaceDraft.swaps) {
    const a = slots.get(swap.source), b = slots.get(swap.target);
    for (const key of ['subject','code','teacher_cell','teacher','specialist']) [a[key],b[key]] = [b[key],a[key]];
  }
  return lessons;
}
function workspaceChanges(lessons = workingLessons()) {
  const original = new Map(state.data.schedule.lessons.map(x => [x.id,x]));
  return lessons.filter(x => ['subject','teacher','teacher_cell'].some(k => x[k] !== original.get(x.id)[k])).map(x => ({
    id:x.id,class:x.class,day:x.day,period:x.period,before:original.get(x.id).subject,after:x.subject,
    teacher_before:original.get(x.id).teacher,teacher_after:x.teacher
  }));
}
function redrawWorkspace(focusId = '') {
  const scroll = $('.table-scroll');
  const position = scroll ? {left:scroll.scrollLeft,top:scroll.scrollTop} : null;
  renderPage();
  const next = $('.table-scroll');
  if (position && next) {next.scrollLeft=position.left;next.scrollTop=position.top;}
  if (focusId) $$('[data-action="select-lesson"]').find(x=>x.dataset.id===focusId)?.focus({preventScroll:true});
}
function lessonButton(lesson, changed, selected, showTeacher = false) {
  const movable = Boolean(state.session?.manager) && state.view === 'class' && !draftIsStale();
  const eligible = selected && lesson.class === selected.class && lesson.id !== selected.id;
  const teacher = showTeacher ? (lesson.specialist ? lesson.teacher : lesson.teacher_cell) : '';
  return `<button class="sheet-lesson ${lesson.specialist?'is-specialist':''} ${changed.has(lesson.id)?'is-changed':''} ${selected?.id===lesson.id?'is-selected':''} ${eligible?'is-target':''}"
    ${state.session?.manager?'data-action="select-lesson"':'aria-disabled="true"'} data-id="${esc(lesson.id)}" data-class="${esc(lesson.class)}" draggable="${movable}"
    aria-pressed="${selected?.id===lesson.id}" aria-label="${esc(lesson.subject)}, lớp ${esc(lesson.class)}, ${timeLabel(lesson.day,lesson.period)}${changed.has(lesson.id)?', đã đổi trong bản nháp':''}${movable?', chọn để đổi chỗ':''}"
    title="${esc(lesson.subject)} · ${esc(lesson.teacher)} · ${esc(lesson.class)}${changed.has(lesson.id)?' · Đã đổi trong bản nháp':''}">
    <span>${esc(lesson.subject)}</span>${state.view==='teacher'?`<small>${esc(lesson.class)}</small>`:''}${teacher?`<small class="lesson-teacher">${esc(teacher)}</small>`:''}${changed.has(lesson.id)?'<span class="edited-mark" aria-hidden="true">*</span>':''}</button>`;
}
function singleClassTable(cls, lookup, changed, selected) {
  const days = [2,3,4,5,6], names = ['Hai','Ba','Tư','Năm','Sáu'];
  const sessions = [{name:'Sáng',periods:[1,2,3,4]},{name:'Chiều',periods:[5,6,7]}];
  return `<table class="excel-timetable single-class-timetable"><caption class="sr-only">Thời khóa biểu lớp ${esc(cls.name)}. Cột là thứ Hai đến thứ Sáu; hàng chia buổi sáng 4 tiết và buổi chiều 3 tiết. Kéo thả hoặc chọn hai môn để đổi lịch nháp.</caption>
    <colgroup><col class="session-width"><col class="period-width">${days.map(()=>'<col class="weekday-width">').join('')}</colgroup>
    <thead><tr><th class="session-col" scope="col">Buổi</th><th class="period-col" scope="col">Tiết</th>${names.map(name=>`<th scope="col">Thứ ${name}</th>`).join('')}</tr></thead>
    ${sessions.map(session=>`<tbody aria-label="Buổi ${session.name.toLowerCase()}">${session.periods.map((period,index)=>`<tr class="${period<=4?'morning-session':'afternoon-session'} ${period===5?'afternoon-start':''}">
      ${index===0?`<th class="session-col" scope="rowgroup" rowspan="${session.periods.length}">${session.name}</th>`:''}<th class="period-col" scope="row">${index+1}</th>
      ${days.map(day=>{const lesson=lookup.get(`${cls.name}:${day}:${period}`)?.[0];return `<td class="subject-cell">${lesson?lessonButton(lesson,changed,selected,true):'<span class="empty-slot">—</span>'}</td>`;}).join('')}</tr>`).join('')}</tbody>`).join('')}</table>`;
}
function scheduleView() {
  const data=state.data, schedule=data.schedule;
  const intro='<h1 class="sr-only">Thời khóa biểu</h1>';
  if (!schedule && state.session?.manager && !canManageSchedule()) return intro+'<section class="panel empty-state"><h2>Chưa có thời khóa biểu</h2><p>Quản lý cần nhập Excel trước khi giáo viên xem lịch và gửi đề xuất.</p></section>';
  if (!schedule) return intro+`<section class="panel empty-state"><div class="empty-art">${icon('calendar')}</div><h2>Thêm thời khóa biểu của trường</h2><p>Nhập file Excel để xem lịch theo khối và chuyên ban, điều chỉnh rồi gửi quản lý duyệt.</p><button class="button button-primary" data-action="${state.session?.setup_required?'setup':state.session?.manager?'import':'login'}">${icon('upload')}${state.session?.setup_required?'Thiết lập & nhập Excel':state.session?.manager?'Nhập Excel':'Đăng nhập'}</button></section>`;
  const lessons=workingLessons(), changes=workspaceChanges(lessons), changed=new Set(changes.map(x=>x.id));
  const selected=lessons.find(x=>x.id===workspaceDraft.selected);
  const classes=Object.values(schedule.classes).filter(x=>String(x.grade)===state.grade);
  if (state.cls && !classes.some(x=>x.name===state.cls)) state.cls='';
  const specialists=[...new Set(schedule.specialists.map(x=>x.teacher))].sort((a,b)=>a.localeCompare(b,'vi'));
  const columns=state.view==='class' ? classes.filter(x=>!state.cls||x.name===state.cls) : specialists.filter(x=>!state.teacher||x===state.teacher);
  const singleClass=state.view==='class'&&columns.length===1?columns[0]:null;
  const lookup=new Map();
  for (const x of lessons) {
    const key=state.view==='class'?`${x.class}:${x.day}:${x.period}`:`${x.teacher}:${x.day}:${x.period}`;
    if (state.view==='class'||x.specialist) { if(!lookup.has(key)) lookup.set(key,[]);lookup.get(key).push(x); }
  }
  const rowHeaders=(day,p)=>`${p===1?`<th class="day-col" scope="rowgroup" rowspan="7">${['','','Hai','Ba','Tư','Năm','Sáu'][day]}</th>`:''}${p===1||p===5?`<th class="session-col" scope="rowgroup" rowspan="${p===1?4:3}">${p===1?'Sáng':'Chiều'}</th>`:''}<th class="period-col" scope="row">${p}</th>`;
  const rows=singleClass?'':[2,3,4,5,6].map(day=>[1,2,3,4,5,6,7].map(p=>`<tr class="${p<=4?'morning-session':'afternoon-session'} ${p===1?'day-start':''} ${p===5?'afternoon-start':''}">${rowHeaders(day,p)}${columns.map(col=>{
    const key=state.view==='class'?col.name:col;
    const items=lookup.get(`${key}:${day}:${p}`)||[];
    if(state.view==='teacher') return `<td class="subject-cell">${items.length?items.map(x=>lessonButton(x,changed,selected)).join(''):'<span class="empty-slot">—</span>'}</td>`;
    const x=items[0];
    return `<td class="subject-cell">${x?lessonButton(x,changed,selected):'<span class="empty-slot">—</span>'}</td><td class="specialist-cell ${x&&changed.has(x.id)?'is-changed':''}">${x?esc(x.specialist?x.teacher:x.teacher_cell):''}</td>`;
  }).join('')}</tr>`).join('')).join('');
  const stale=draftIsStale(), count=workspaceDraft.swaps.length;
  const draftStatus=stale?'Lịch gốc đã cập nhật. Bản nháp cũ không thể gửi. Hãy bỏ bản nháp để chỉnh trên lịch mới.':selected?`Đã chọn ${selected.subject} · ${selected.class} · ${timeLabel(selected.day,selected.period)}. Chọn tiết khác trong cùng lớp để đổi chỗ.`:count?`${count} lượt đổi · ${changes.length} ô thay đổi. Lịch chính thức chưa thay đổi.`:'Kéo một môn vào tiết khác trong cùng lớp để đổi chỗ. Hoặc chọn lần lượt hai ô.';
  return intro+`<section class="panel schedule-panel"><div class="sheet-tabs" aria-label="Sheet thời khóa biểu">${[1,2,3,4,5].map(g=>`<button data-action="sheet-grade" data-grade="${g}" class="${state.view==='class'&&state.grade===String(g)?'active':''}" aria-pressed="${state.view==='class'&&state.grade===String(g)}">Khối ${g}</button>`).join('')}<button data-action="sheet-specialists" class="${state.view==='teacher'?'active':''}" aria-pressed="${state.view==='teacher'}">Chuyên ban</button></div>
    <div class="sheet-toolbar"><div><h2>${singleClass?'Thời khóa biểu lớp '+esc(singleClass.name):state.view==='class'?'Thời khóa biểu khối '+esc(state.grade):'Thời khóa biểu chuyên ban'}</h2><p>${singleClass?`GVCN: ${esc(singleClass.gvc)} · Sáng: 4 tiết · Chiều: 3 tiết`:'Sáng: tiết 1–4 · Chiều: tiết 5–7'}</p></div><label class="select-group" for="${state.view==='class'?'class-filter':'teacher-filter'}">${state.view==='class'?'Lớp':'Giáo viên'}<select id="${state.view==='class'?'class-filter':'teacher-filter'}"><option value="">Tất cả</option>${(state.view==='class'?classes.map(x=>x.name):specialists).map(x=>`<option value="${esc(x)}" ${x===(state.view==='class'?state.cls:state.teacher)?'selected':''}>${esc(x)}</option>`).join('')}</select></label></div>
    ${state.session?.manager?`<div class="draft-toolbar ${stale?'stale-draft':''}"><div class="draft-guidance">${icon(stale?'alert':'swap')}<p id="draft-status" role="status" aria-live="polite">${esc(draftStatus)}</p></div><div class="draft-actions">${selected?'<button class="button" data-action="cancel-selection">Bỏ chọn</button>':''}<button class="button" data-action="undo-draft" aria-keyshortcuts="Control+Z" title="Hoàn tác lượt đổi gần nhất (Ctrl+Z)" ${count&&!stale?'':'disabled'}>${icon('history')}Hoàn tác</button><button class="button" data-action="reset-draft" ${count||selected?'':'disabled'}>Bỏ bản nháp</button><button class="button button-primary" data-action="new-proposal" ${changes.length&&!stale?'':'disabled'}>Xem & gửi đề xuất${changes.length?' ('+changes.length+')':''}</button></div></div>`:''}
    <div class="table-scroll" tabindex="0" role="region" aria-label="Bảng thời khóa biểu, có thể cuộn ngang">${singleClass?singleClassTable(singleClass,lookup,changed,selected):`<table class="excel-timetable sheet-columns-${columns.length} ${state.view==='teacher'?'specialist-table':''}"><caption class="sr-only">Thời khóa biểu từ thứ Hai đến thứ Sáu. Mỗi hàng là một tiết; cột là ${state.view==='class'?'lớp và giáo viên chuyên ban':'giáo viên chuyên ban'}. Kéo thả hoặc chọn hai môn cùng lớp để đổi lịch nháp.</caption><colgroup><col class="day-width"><col class="session-width"><col class="period-width">${columns.map(()=>state.view==='class'?'<col class="subject-width"><col class="teacher-width">':'<col class="subject-width">').join('')}</colgroup><thead><tr><th class="day-col" scope="col">Thứ</th><th class="session-col" scope="col">Buổi</th><th class="period-col" scope="col">Tiết</th>${columns.map(col=>state.view==='class'?`<th scope="col"><strong>${esc(col.name)}</strong><small>${esc(col.gvc)}</small></th><th class="specialist-heading" scope="col">GV CB</th>`:`<th scope="col">${esc(col)}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table>`}</div>
    <div class="panel-footer"><span>${icon('file')}${esc(data.filename)}</span><span><b>*</b> Đã đổi trong bản nháp <span class="footer-divider">·</span> GV CB: giáo viên chuyên ban</span></div></section>
    ${count&&!stale?`<details class="draft-details"><summary>Bản nháp · ${changes.length} ô thay đổi${!changes.length?' (đã trở về lịch gốc)':''}</summary>${changes.length?changesHtml(changes):'<p>Các lượt đổi đã triệt tiêu nhau. Chọn Bỏ bản nháp để bắt đầu lại.</p>'}</details>`:''}
    <p class="help-line">${icon('info')}${!state.session?.manager?'Đang xem lịch chính thức. Đăng nhập để điều chỉnh và gửi đề xuất.':(state.view==='teacher'?'Chọn một tiết chuyên ban để mở lớp tương ứng và điều chỉnh.':'Chỉ đổi các tiết đang có học trong cùng lớp. Ô trống và buổi nghỉ được giữ nguyên.')+' Bản nháp được giữ trong tab này.'}</p>`;
}
function selectWorkspaceLesson(id) {
  if(!state.session?.manager) return;
  const lesson=workingLessons().find(x=>x.id===id);
  if(!lesson) return;
  if(draftIsStale()) return toast('Lịch gốc đã cập nhật. Hãy bỏ bản nháp cũ để bắt đầu lại.',true);
  if(state.view==='teacher') {state.view='class';state.grade=String(lesson.grade);state.cls=lesson.class;workspaceDraft.selected=id;redrawWorkspace(id);return;}
  if(workspaceDraft.selected===id) {workspaceDraft.selected=null;redrawWorkspace(id);return;}
  if(workspaceDraft.selected) return swapWorkspaceLessons(workspaceDraft.selected,id);
  workspaceDraft.selected=id;
  redrawWorkspace(id);
}
function swapWorkspaceLessons(source,target) {
  if(!state.session?.manager) return;
  if(source===target || draftIsStale()) return;
  const lessons=workingLessons(), a=lessons.find(x=>x.id===source), b=lessons.find(x=>x.id===target);
  if(!a||!b||a.class!==b.class) return toast('Chỉ đổi chỗ hai tiết đang có học trong cùng một lớp.',true);
  if(workspaceDraft.swaps.length>=20) return toast('Mỗi đề xuất tối đa 20 lượt đổi. Hãy gửi hoặc hoàn tác trước khi đổi tiếp.',true);
  if(['subject','teacher','teacher_cell'].every(k=>a[k]===b[k])) return toast('Hai tiết có cùng môn và giáo viên; lịch không thay đổi.');
  if(!workspaceDraft.swaps.length) workspaceDraft.version=state.data.version;
  workspaceDraft.swaps.push({source,target});
  workspaceDraft.selected=null;
  saveWorkspaceDraft();redrawWorkspace(target);
  toast(`Đã đổi ${a.subject} ↔ ${b.subject} trong bản nháp lớp ${a.class}.`);
}
async function workspaceProposalModal() {
  if(!state.session?.manager) return authModal();
  if(!state.data.schedule) return;
  const changes=workspaceChanges();
  if(draftIsStale()) return toast('Lịch gốc đã cập nhật. Hãy bỏ bản nháp cũ để bắt đầu lại.',true);
  if(!changes.length) {location.hash='schedule';toast('Chọn hai tiết hoặc kéo thả trên bảng để tạo bản nháp trước.');return;}
  const snapshot=workspaceDraft.swaps.map(s=>({...s}));
  openModal('Xem & gửi đề xuất',`${workspaceDraft.swaps.length} lượt đổi · ${changes.length} ô thay đổi · Dựa trên phiên bản ${workspaceDraft.version}`,
    `<div class="proposal-steps"><span>1. Điều chỉnh lịch</span><strong>2. Xem & gửi đề xuất</strong><span>3. Quản lý duyệt</span></div>${changesHtml(changes)}<div id="proposal-preview" aria-live="polite"><p class="form-caption">Đang kiểm tra phương án trên máy chủ…</p></div><div class="field"><label for="proposal-author">Tên người gửi</label><input id="proposal-author" name="author" required minlength="2" maxlength="100" autocomplete="name" value="${esc(proposalDetails.author||state.session.manager?.name||'')}"></div><div class="field"><label for="proposal-reason">Lý do điều chỉnh</label><textarea id="proposal-reason" name="reason" required minlength="5" maxlength="1500" placeholder="Nêu lý do đổi lịch để quản lý xem xét…">${esc(proposalDetails.reason)}</textarea></div><p class="form-caption">Lịch chính thức chỉ cập nhật khi quản lý duyệt. Tên, lý do và kết quả xử lý được hiển thị cho các tài khoản đã đăng nhập.</p>`,
    '<button type="button" class="button" data-action="close">Tiếp tục chỉnh lịch</button><button type="button" class="button hidden" data-action="preview" id="retry-preview">Kiểm tra lại</button><button id="send-proposal" class="button button-primary" type="submit" disabled>Đang kiểm tra…</button>','proposal-form');
  draft={version:workspaceDraft.version,swaps:snapshot,checked:null};
  const pending=draft;
  try {
    const result=await api('/preview',{method:'POST',body:{version:pending.version,swaps:snapshot}});
    if(draft!==pending) return;
    if(state.data.version!==pending.version) throw new Error('Lịch đã cập nhật. Đóng biểu mẫu và bỏ bản nháp cũ để bắt đầu lại.');
    pending.checked=JSON.stringify(snapshot);
    $('#proposal-preview').innerHTML=auditHtml(result.audit)+(result.audit.issues.length?'<p class="form-caption">Có thể gửi để quản lý xem xét; phương án còn lỗi chưa thể được duyệt.</p>':'');
    $('#send-proposal').disabled=false;$('#send-proposal').textContent='Gửi quản lý duyệt';
  } catch(error) {if(draft===pending) {formError(error.message);$('#proposal-preview').innerHTML='';$('#send-proposal').textContent='Gửi quản lý duyệt';$('#retry-preview').classList.remove('hidden');}}
}
document.addEventListener('click',event=>{
  const button=event.target.closest('[data-action]');
  if(!button||button.disabled) return;
  const action=button.dataset.action;
  if(action==='sheet-grade') {state.view='class';state.grade=button.dataset.grade;state.cls='';workspaceDraft.selected=null;renderPage();$(`[data-action="sheet-grade"][data-grade="${state.grade}"]`).focus({preventScroll:true});}
  if(action==='sheet-specialists') {state.view='teacher';state.teacher='';workspaceDraft.selected=null;renderPage();$('[data-action="sheet-specialists"]').focus({preventScroll:true});}
  if(action==='cancel-selection') {workspaceDraft.selected=null;redrawWorkspace();}
  if(action==='undo-draft'||action==='reset-draft') {
    if(action==='undo-draft') workspaceDraft.swaps.pop();
    else workspaceDraft.swaps=[];
    workspaceDraft.selected=null;
    if(!workspaceDraft.swaps.length) workspaceDraft.version=state.data.version;
    saveWorkspaceDraft();redrawWorkspace();
    toast(action==='undo-draft'?'Đã hoàn tác lượt đổi gần nhất.':'Đã bỏ bản nháp. Đang xem lịch chính thức.');
  }
});
document.addEventListener('keydown',event=>{
  if(event.key==='Escape'&&!$('#modal').open&&workspaceDraft.selected) {workspaceDraft.selected=null;redrawWorkspace();}
  if(event.defaultPrevented || event.isComposing || !event.ctrlKey || event.altKey || event.metaKey || event.shiftKey || event.key.toLowerCase()!=='z') return;
  if(state.page!=='schedule' || $('#modal').open || event.target.isContentEditable || event.target.closest?.('input,textarea,select,[role="textbox"]')) return;
  const undo=$('[data-action="undo-draft"]');
  if(undo && !undo.disabled) {event.preventDefault();undo.click();}
});
document.addEventListener('dragstart',event=>{
  const button=event.target.closest('.sheet-lesson[draggable="true"]');
  if(!button||!event.dataTransfer) return;
  draggedLesson=button.dataset.id;
  event.dataTransfer.effectAllowed='move';event.dataTransfer.setData('text/plain',draggedLesson);
  button.classList.add('is-dragging');
  $$('.sheet-lesson').forEach(x=>x.classList.toggle('is-target',x.dataset.class===button.dataset.class&&x!==button));
});
document.addEventListener('dragover',event=>{
  const button=event.target.closest('.sheet-lesson');
  if(!button||!draggedLesson) return;
  const source=state.data.schedule.lessons.find(x=>x.id===draggedLesson);
  if(button.dataset.class!==source?.class||button.dataset.id===draggedLesson) return;
  event.preventDefault();event.dataTransfer.dropEffect='move';button.classList.add('drag-over');
});
document.addEventListener('dragleave',event=>event.target.closest('.sheet-lesson')?.classList.remove('drag-over'));
document.addEventListener('drop',event=>{
  const button=event.target.closest('.sheet-lesson');
  if(!draggedLesson) return;
  event.preventDefault();
  if(button) swapWorkspaceLessons(draggedLesson,button.dataset.id);
  else toast('Thả vào một tiết đang có học trong cùng lớp.',true);
  draggedLesson=null;
});
document.addEventListener('dragend',()=>{
  draggedLesson=null;
  $$('.is-dragging,.drag-over,.is-target').forEach(x=>x.classList.remove('is-dragging','drag-over','is-target'));
});
