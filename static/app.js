'use strict';
const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const paths = {
  calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 11h18M8 15h2m4 0h2m-8 3h2"/>',
  swap:'<path d="M4 7h16m-4-4 4 4-4 4M20 17H4m4-4-4 4 4 4"/>',
  history:'<path d="M3 11a9 9 0 1 1 2 7M3 4v7h7m2-5v6l4 2"/>',
  shield:'<path d="m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6l8-3Z"/><path d="m8 12 3 3 5-6"/>',
  people:'<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m20 0v-2a4 4 0 0 0-3-3.87M16 3a4 4 0 0 1 0 8"/><circle cx="9" cy="7" r="4"/>',
  user:'<circle cx="12" cy="8" r="4"/><path d="M4 21v-2a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v2"/>',
  info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10v.1"/>',
  download:'<path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/>',
  upload:'<path d="M12 16V4m-5 5 5-5 5 5M4 16v4h16v-4"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  check:'<path d="m5 12 4 4L19 6"/>',
  alert:'<path d="m10 4-8 15a1 1 0 0 0 1 2h18a1 1 0 0 0 1-2L14 4a2 2 0 0 0-4 0Z"/><path d="M12 9v5m0 3v.1"/>',
  book:'<path d="M12 6c-3-3-7-3-10-2v15c3-1 7-1 10 2 3-3 7-3 10-2V4c-3-1-7-1-10 2Zm0 0v15"/>',
  file:'<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6Zm0 0v6h6M8 13h8m-8 4h8"/>',
  link:'<path d="m10 13 4-4m-6 6-2 2a4 4 0 0 1-6-6l4-4a4 4 0 0 1 6 0m4 2 2-2a4 4 0 0 1 6 6l-4 4a4 4 0 0 1-6 0" transform="translate(1 0)"/>',
};
const icon = name => `<svg viewBox="0 0 24 24" aria-hidden="true">${paths[name] || paths.info}</svg>`;
const state = {session:null, data:{version:null,schedule:null}, proposals:[], versions:[], users:[], page:'schedule', view:'class', grade:'1', cls:'', teacher:'', filter:'pending'};
let draft = null, toastTimer, refreshing = false;
let workspaceDraft = {version:null,swaps:[],selected:null};
let proposalDetails = {author:'',reason:''};
let draftRestored = false, draggedLesson = null;
const timeLabel = (day, period) => `Thứ ${day} · ${period <= 4 ? 'sáng' : 'chiều'} · tiết ${period <= 4 ? period : period - 4}`;
const dateLabel = value => value ? new Intl.DateTimeFormat('vi-VN', {dateStyle:'short', timeStyle:'short'}).format(new Date(value)) : '—';
const roleNames = {teacher:'Giáo viên',manager:'Quản lý',superadmin:'Quản trị cao nhất'};
const canManageSchedule = () => ['manager','superadmin'].includes(state.session?.manager?.role);
const statusNames = {pending:'Chờ duyệt',approved:'Đã duyệt',rejected:'Từ chối',stale:'Cần gửi lại'};

async function api(path, options = {}) {
  const headers = {...options.headers};
  if (options.method && options.method !== 'GET') headers['X-CSRF-Token'] = state.session?.csrf || '';
  if (options.body && !(options.body instanceof FormData)) { headers['Content-Type'] = 'application/json'; options.body = JSON.stringify(options.body); }
  const response = await fetch(`/api${path}`, {...options, headers});
  const result = await response.json();
  if (!response.ok) {
    if (response.status === 401 && state.session?.manager) {
      state.session.manager=null;state.proposals=[];state.versions=[];state.users=[];
      document.body.dataset.auth='guest';$('.sidebar').hidden=true;$('#guest-header').hidden=false;
      workspaceDraft={version:state.data.version,swaps:[],selected:null};saveWorkspaceDraft();
      proposalDetails={author:'',reason:''};draftRestored=false;closeModal();renderPage();
    }
    const error = new Error(result.error || 'Không hoàn tất thao tác.'); error.status = response.status; error.result = result; throw error;
  }
  return result;
}
function toast(message, isError = false) {
  clearTimeout(toastTimer); const target = $('#toast'); target.textContent = message; target.className = `toast${isError ? ' error' : ''}`;
  toastTimer = setTimeout(() => target.classList.add('hidden'), 6000);
}
function setConnection(online) {
  $('#connection').className = `connection${online ? '' : ' offline'}`;
  const label = online ? 'Đã kết nối' : 'Mất kết nối · đang thử lại';
  $('#connection').innerHTML = `<span class="status-dot"></span><span class="sidebar-label">${label}</span>`;
  $('#connection').title = label;
  $('#connection').setAttribute('aria-label', label);
}
async function refresh(render = true) {
  if (refreshing) return;
  refreshing = true;
  try {
    const [sessionInfo, data] = await Promise.all([api('/session'),api('/schedule')]);
    const [proposals, versions, users] = sessionInfo.manager ? await Promise.all([
      api('/proposals'), api('/versions'), sessionInfo.manager.role === 'superadmin' ? api('/users') : Promise.resolve({users:[]})
    ]) : [{proposals:[]}, {versions:[]}, {users:[]}];
    const authChanged = JSON.stringify(state.session?.manager) !== JSON.stringify(sessionInfo.manager);
    const signedOut = Boolean(state.session?.manager) && !sessionInfo.manager;
    const changed = state.data.version !== data.version;
    const proposalsChanged = JSON.stringify(state.proposals) !== JSON.stringify(proposals.proposals);
    const usersChanged = JSON.stringify(state.users) !== JSON.stringify(users.users);
    Object.assign(state, {session:sessionInfo, data, proposals:proposals.proposals, versions:versions.versions, users:users.users});
    document.body.dataset.auth = sessionInfo.manager ? 'member' : 'guest';
    $('.sidebar').hidden = !sessionInfo.manager;
    $('#guest-header').hidden = Boolean(sessionInfo.manager);
    $('#users-nav').classList.toggle('hidden', sessionInfo.manager?.role !== 'superadmin');
    if (signedOut) {
      workspaceDraft={version:data.version,swaps:[],selected:null};saveWorkspaceDraft();
      proposalDetails={author:'',reason:''};draftRestored=false;closeModal();
    }
    restoreWorkspaceDraft();
    $('#school-name').textContent = sessionInfo.school;
    $('#setup-banner').classList.toggle('hidden', !sessionInfo.setup_required);
    const authLabel = sessionInfo.manager ? sessionInfo.manager.name + ' · Đăng xuất' : 'Đăng nhập';
    $('#auth-button').innerHTML = `${icon('user')}<span class="sidebar-label">${esc(authLabel)}</span>`;
    $('#auth-button').title = authLabel;
    $('#auth-button').setAttribute('aria-label', authLabel);
    $('#pending-count').textContent = state.proposals.filter(p => p.status === 'pending').length;
    setConnection(true);
    if (authChanged || render || ((changed || (state.page === 'proposals' && proposalsChanged) || (state.page === 'users' && usersChanged)) && !$('#modal').open)) renderPage();
    if (changed && draft && $('#modal').open) { formError('Lịch chính thức đã cập nhật. Hãy đóng biểu mẫu và tạo đề xuất mới.'); $('#send-proposal').disabled=true; }
  } catch (error) {
    setConnection(false);
    if (!state.session) $('#page-content').innerHTML = `<div class="panel empty-state"><h2>Chưa kết nối được máy chủ</h2><p>${esc(error.message)}</p><button class="button" data-action="reload">Thử lại</button></div>`;
  } finally { refreshing = false; }
}
function heading(title, subtitle, actions = '') {
  return `<div class="page-heading"><div><h1>${title}</h1><p>${subtitle}</p></div><div class="heading-actions">${actions}</div></div>`;
}
function exportLink(version, label='Tải Excel', quiet=false) {
  return `<a class="button${quiet ? ' button-quiet' : ''}" href="/api/export${version ? '?version='+version : ''}">${icon('download')}${label}</a>`;
}
function renderPage() {
  if (!state.session?.manager && state.page !== 'schedule' || state.page === 'users' && state.session?.manager?.role !== 'superadmin') {
    state.page='schedule';history.replaceState(null,'','#schedule');
  }
  state.renderedVersion = state.data.version;
  $$('.nav-link').forEach(item => { item.classList.toggle('active', item.dataset.page === state.page); if (item.dataset.page === state.page) item.setAttribute('aria-current','page'); else item.removeAttribute('aria-current'); });
  const pages = {schedule:renderSchedule,proposals:renderProposals,versions:renderVersions,rules:renderRules,users:renderUsers};
  $('#page-content').innerHTML = (pages[state.page] || renderSchedule)();
  const data = state.data, schedule = data.schedule;
  $('#workspace-context').innerHTML = state.page === 'schedule' ? `<h2>Thời khóa biểu</h2><p>Xem lịch chung. Điều chỉnh trên bản nháp, gửi đề xuất khi đã sẵn sàng.</p>${schedule ? `<div class="schedule-meta"><span class="badge">${icon('check')}Chính thức · v${data.version}</span><span>${Object.keys(schedule.classes).length} lớp</span><span>Cập nhật ${dateLabel(data.created_at)}</span>${data.audit.issues.length ? `<a href="#rules" class="audit-bad">${icon('alert')}${data.audit.issues.length} lỗi trong lịch nguồn</a>` : ''}</div>` : ''}${canManageSchedule() ? `<button class="button" data-action="import">${icon('upload')}Nhập Excel</button>` : ''}` : '';
  $('#footer-actions').innerHTML = state.page === 'schedule' && schedule ? exportLink(null, 'Xuất Excel chính thức') : '';
  setupTimetableHeader();
}
function renderSchedule() { return scheduleView(); }
function renderUsers() {
  return heading('Quản lý tài khoản','Chỉ thanhkthp2 được tạo, chỉnh sửa và khóa tài khoản khác.', '<button class="button button-primary" data-action="create-user">'+icon('plus')+'Tạo tài khoản</button>') +
    '<div class="panel">'+state.users.map(user=>`<div class="history-row account-row"><span class="version-number">${icon('user')}</span><div class="history-info"><strong>${esc(user.name)}</strong><p>${esc(user.username)} · ${esc(roleNames[user.role])} · ${user.active?'Đang hoạt động':'Đã khóa'}</p></div>${user.role==='superadmin'?'<span class="badge">Được bảo vệ</span>':`<button class="button" data-action="edit-user" data-id="${user.id}">Chỉnh sửa</button>`}</div>`).join('')+'</div>';
}
function accountModal(id) {
  if (state.session?.manager?.role !== 'superadmin') return;
  const user = id ? state.users.find(item=>item.id===Number(id)) : null;
  if (id && !user || user?.role === 'superadmin') return;
  openModal(user?'Chỉnh sửa tài khoản':'Tạo tài khoản', 'Chọn quyền phù hợp cho tài khoản này.',
    `${user?`<input type="hidden" name="user_id" value="${user.id}">`:''}<div class="field"><label for="account-name">Họ tên</label><input id="account-name" name="name" required maxlength="100" value="${esc(user?.name||'')}" autocomplete="name"></div><div class="field"><label for="account-username">Tên đăng nhập</label><input id="account-username" name="username" required minlength="3" maxlength="80" value="${esc(user?.username||'')}" autocomplete="off"></div><div class="field"><label for="account-password">${user?'Mật khẩu mới':'Mật khẩu'}</label><input id="account-password" name="password" type="password" ${user?'':'required'} minlength="10" maxlength="200" autocomplete="new-password"><small>${user?'Để trống để giữ mật khẩu hiện tại. ':''}Ít nhất 10 ký tự.</small></div><div class="field"><label for="account-role">Quyền tài khoản</label><select id="account-role" name="role"><option value="teacher" ${!user||user.role==='teacher'?'selected':''}>Giáo viên</option><option value="manager" ${user?.role==='manager'?'selected':''}>Quản lý</option></select><small>Giáo viên: xem lịch và gửi đề xuất. Quản lý: thêm quyền nhập Excel, duyệt và từ chối đề xuất.</small></div><div class="field"><label for="account-active">Trạng thái</label><select id="account-active" name="active"><option value="true" ${!user||user.active?'selected':''}>Đang hoạt động</option><option value="false" ${user&&!user.active?'selected':''}>Khóa tài khoản</option></select></div><p class="form-caption">Đổi quyền, tên đăng nhập, đặt lại mật khẩu hoặc khóa tài khoản sẽ kết thúc các phiên đăng nhập cũ.</p>`,
    '<button type="button" class="button" data-action="close">Hủy</button><button class="button button-primary" type="submit">Lưu tài khoản</button>','account-form');
}
function changesHtml(changes) {
  return `<div class="change-list">${changes.map(c=>`<div class="change"><span class="change-slot">${c.class} · ${timeLabel(c.day,c.period)}</span><span class="change-old">${esc(c.before)}</span><span class="change-arrow">→</span><span class="change-new">${esc(c.after)}</span><span class="change-teacher">${esc(c.teacher_before)} → ${esc(c.teacher_after)}</span></div>`).join('')}</div>`;
}
function auditHtml(report, details=true) {
  return `<div class="audit-box ${report.issues.length ? 'has-issues' : ''}"><div class="${report.issues.length ? 'audit-bad' : 'audit-good'}">${icon(report.issues.length?'alert':'check')}<strong>${report.issues.length ? report.issues.length+' lỗi bắt buộc · chưa thể duyệt' : 'Không phát hiện lỗi trong các phép kiểm tra tự động'}</strong></div>${report.issues.length && details ? `<details class="audit-details"><summary>Xem ${report.issues.length} chi tiết kiểm tra</summary><ul class="issue-list">${report.issues.map(i=>`<li>${esc(i.message)}</li>`).join('')}</ul></details>` : ''}<p>Định mức tham chiếu, các ngoại lệ được phê duyệt và chất lượng sư phạm cần quản lý đối chiếu.</p></div>`;
}
function renderProposals() {
  const rows = state.proposals.filter(p=>state.filter==='all'||p.status===state.filter);
  return heading('Đề xuất thay đổi', 'Mỗi góp ý đều có phương án, lý do và kết quả xử lý rõ ràng.', `<button class="button button-primary" data-action="new-proposal" ${state.data.schedule?'':'disabled'}>${icon('plus')}Gửi đề xuất</button>`) + `<div class="filter-tabs">${[['pending','Chờ duyệt'],['approved','Đã duyệt'],['rejected','Từ chối'],['stale','Cần gửi lại'],['all','Tất cả']].map(([v,l])=>`<button class="filter-tab ${v===state.filter?'active':''}" data-action="filter" data-filter="${v}" aria-pressed="${v===state.filter}">${l} · ${v==='all'?state.proposals.length:state.proposals.filter(p=>p.status===v).length}</button>`).join('')}</div>` + (rows.length ? rows.map(p=>`<article class="proposal"><div class="proposal-head"><div><div class="proposal-title">Đề xuất #${p.id} · ${esc(p.author)}</div><div class="proposal-meta">${dateLabel(p.created_at)} · Dựa trên phiên bản ${p.base_version} · Tên người gửi tự khai</div></div><span class="badge badge-${p.status}">${statusNames[p.status]}</span></div><p class="proposal-reason">${esc(p.reason)}</p>${changesHtml(p.changes)}<div class="proposal-footer"><span class="${p.audit.issues.length?'audit-bad':'audit-good'}">${icon(p.audit.issues.length?'alert':'check')}${p.audit.issues.length ? p.audit.issues.length+' lỗi bắt buộc · chưa thể duyệt' : 'Đã kiểm tra tự động · cần quản lý đối chiếu'}</span><button class="button" data-action="review" data-id="${p.id}">${canManageSchedule()&&p.status==='pending'?'Xem & xử lý':'Xem chi tiết'}</button></div>${p.review_note||p.reviewer ? `<div class="review-note">${p.reviewer ? esc(p.reviewer)+' · '+dateLabel(p.reviewed_at)+': ' : ''}${esc(p.review_note||'Đã duyệt và cập nhật lịch chính thức.')}</div>`:''}</article>`).join('') : `<div class="panel empty-state"><div class="empty-art">${icon('swap')}</div><h2>Chưa có đề xuất ${state.filter==='all'?'':statusNames[state.filter].toLowerCase()}</h2><p>Khi có người gửi phương án đổi tiết, đề xuất sẽ xuất hiện tại đây để cùng theo dõi.</p></div>`) + '<p class="public-label">Tên người gửi, nội dung đề xuất và phản hồi được hiển thị cho các tài khoản đã đăng nhập. Hiển thị tối đa 300 đề xuất gần nhất.</p>';
}
function renderVersions() {
  return heading('Lịch sử phiên bản','Mỗi lần nhập hoặc duyệt tạo một bản lưu, có thể tải lại bất cứ lúc nào.') + `<div class="panel">${state.versions.length ? state.versions.map((v,i)=>`<div class="history-row"><span class="version-number">v${v.id}</span><div class="history-info"><strong>${esc(v.description)} ${i===0?'<span class="badge">Đang áp dụng</span>':''}</strong><p>${dateLabel(v.created_at)} · ${esc(v.author)} · ${esc(v.filename)}</p></div>${exportLink(v.id,'Tải Excel')}</div>`).join('') : '<div class="empty-state"><div class="empty-art">'+icon('history')+'</div><h2>Chưa có phiên bản</h2><p>Nhập file Excel đầu tiên để bắt đầu lưu lịch sử.</p></div>'}</div><p class="help-line">${icon('info')}Lưu tối đa 100 phiên bản gần nhất trong danh sách. Dữ liệu gốc của từng phiên bản được giữ trên máy chủ.</p>`;
}
function renderRules() {
  const rules = [
    ['people','Không trùng giáo viên','Một giáo viên không dạy hai lớp cùng thời điểm. Lịch lớp và lịch Chuyên ban phải khớp môn, giáo viên và giờ.'],
    ['swap','Đúng điều kiện di chuyển','Không đổi điểm trường giữa các cặp tiết 1–2, 3–4 buổi sáng và 1–2, 2–3 buổi chiều.'],
    ['calendar','Tiết bổ sung đúng khung học','Chỉ vào chiều thứ Ba đến thứ Sáu có học; không có hai tiết bổ sung liền nhau. Không tạo tiết vào ô đang trống.'],
    ['book','Giữ cơ cấu và phân công','Đổi vị trí các tiết trong cùng lớp, giữ tổng tiết/môn và phân công. Khối 2: mỗi ngày 2 TV chính + 1 Toán; khối 3–5: sáng thứ Tư có 2 TV chính liên tiếp.']
  ];
  const report = state.data.audit;
  return heading('Quy tắc & kiểm tra','Kiểm tra cả phương án thay đổi và file Excel trước khi cập nhật lịch chung.') + `<div class="rules-grid">${rules.map(([i,t,p])=>`<div class="rule-card">${icon(i)}<h3>${t}</h3><p>${p}</p></div>`).join('')}</div><section class="panel"><div class="panel-heading"><div><h2>Kết quả trên lịch đang áp dụng</h2><p>${state.data.version ? 'Phiên bản '+state.data.version+' · '+esc(state.data.filename) : 'Chưa nhập file Excel'}</p></div><span class="badge ${report?.issues.length?'badge-pending':''}">${report ? report.issues.length+' lỗi' : 'Chưa kiểm tra'}</span></div><div class="audit-section">${report ? auditHtml(report) + `<details><summary>${report.warnings.length} mục cần đối chiếu với phân phối được duyệt</summary><ul class="issue-list">${report.warnings.map(i=>`<li>${esc(i.message)}</li>`).join('')}</ul></details>` : '<p class="muted">Kết quả sẽ xuất hiện sau khi quản lý nhập file Excel nguồn.</p>'}<p class="help-line">${icon('info')}Kiểm tra tự động chưa đánh giá chất lượng sư phạm, hợp đồng giáo viên hoặc các ngoại lệ chưa được nhập. File nguồn có lỗi vẫn được hiển thị để rà soát; chỉ duyệt khi phương án không còn lỗi bắt buộc.</p></div></section>`;
}
function openModal(title, description, content, footer='', formId='') {
  draft = null;
  $('#modal-content').innerHTML = `${formId?`<form id="${formId}">`:''}<div class="modal-header"><div><h2 id="modal-title">${title}</h2><p>${description}</p></div><button type="button" class="close-button" data-action="close" aria-label="Đóng">×</button></div><div class="modal-body"><div id="form-error" role="alert" class="form-error hidden"></div>${content}</div>${footer?`<div class="modal-footer">${footer}</div>`:''}${formId?'</form>':''}`;
  if (!$('#modal').open) $('#modal').showModal();
}
function rememberProposalDetails() {
  if ($('#proposal-form')) proposalDetails={author:$('#proposal-author').value,reason:$('#proposal-reason').value};
}
function closeModal() {
  rememberProposalDetails(); $('#modal').close(); draft = null;
  if(state.page!=='schedule'||state.renderedVersion!==state.data.version) renderPage();
}
function formError(message) { const box = $('#form-error'); if(box) { box.textContent = message; box.classList.remove('hidden'); box.tabIndex=-1; box.focus(); } }
function authModal(setup=false) {
  openModal(setup?'Thiết lập không gian TKB':'Đăng nhập', setup?'Tạo tài khoản quản trị cao nhất trên máy này trước khi chia sẻ đường dẫn.':'Đăng nhập để xem lịch và gửi đề xuất. Nhập Excel và duyệt đề xuất dành cho quản lý.', `${setup?'<div class="field"><label for="school">Tên trường / không gian</label><input id="school" name="school" required maxlength="150" placeholder="Ví dụ: Trường Tiểu học Kiến Hải 2" autocomplete="organization"></div><div class="field"><label for="manager-name">Tên người quản lý</label><input id="manager-name" name="name" required maxlength="100" autocomplete="name"></div>':''}<div class="field"><label for="username">Tên đăng nhập</label><input id="username" name="username" required minlength="${setup?3:1}" maxlength="80" autocomplete="username" ${setup?'value="thanhkthp2" readonly':''}></div><div class="field"><label for="password">Mật khẩu</label><input id="password" name="password" type="password" required minlength="${setup?10:1}" maxlength="200" autocomplete="${setup?'new-password':'current-password'}">${setup?'<small>Ít nhất 10 ký tự. Không có mật khẩu mặc định.</small>':''}</div>`, `<button type="button" class="button" data-action="close">Hủy</button><button class="button button-primary" type="submit">${setup?'Tạo không gian':'Đăng nhập'}</button>`, setup?'setup-form':'login-form');
  if (setup && state.session?.setup_token_required) {
    const field = document.createElement('div');
    field.className = 'field';
    field.innerHTML = '<label for="setup-token">Mã thiết lập ban đầu</label><input id="setup-token" name="setup_token" type="password" required minlength="32" autocomplete="off"><small>Mã do người triển khai cung cấp, chỉ dùng khi tạo không gian lần đầu.</small>';
    $('#school').closest('.field').before(field);
    $('#setup-token').focus();
  }
}
function importModal() {
  if (!canManageSchedule()) return;
  const version = state.data.version;
  openModal('Nhập thời khóa biểu Excel', 'File này sẽ trở thành nguồn dữ liệu của lịch chính thức.', `<div class="field"><label for="excel-file">Chọn file .xlsx</label><input class="file-input" id="excel-file" name="file" type="file" accept=".xlsx" required><small>Tối đa 15 MB · Đủ Khối 1–5 và Chuyên ban · Mã lớp tại hàng 5 theo mẫu hiện hành</small></div>${version?'<div class="notice notice-warning">'+icon('alert')+'<span>Nhập file mới sẽ thay lịch đang áp dụng và đánh dấu các đề xuất đang chờ là cần gửi lại. Bản Excel cũ vẫn nằm trong lịch sử.</span></div>':''}<input type="hidden" name="version" value="${version||''}"><p class="form-caption">Hệ thống giữ nguyên gói Excel nguồn và kiểm tra dữ liệu. Những lỗi bắt buộc được hiển thị để quản lý xử lý, không tự sửa dữ liệu.</p>`, '<button type="button" class="button" data-action="close">Hủy</button><button class="button button-primary" type="submit">'+icon('upload')+'Nhập & kiểm tra</button>', 'import-form');
}
function proposalModal() { return workspaceProposalModal(); }
function reviewModal(id) {
  const proposal = state.proposals.find(p=>p.id===Number(id));
  if (!proposal) return;
  const canReview = canManageSchedule() && proposal.status==='pending';
  openModal(`Đề xuất #${proposal.id}`, `${esc(proposal.author)} · ${dateLabel(proposal.created_at)} · Phiên bản ${proposal.base_version}`, `<p class="review-warning">${esc(proposal.reason)}</p>${changesHtml(proposal.changes)}${auditHtml(proposal.audit)}${canReview?'<div class="field"><label for="review-note">Phản hồi của quản lý</label><textarea id="review-note" name="note" maxlength="1500" placeholder="Cần nêu lý do khi từ chối (ít nhất 5 ký tự)…"></textarea></div><p class="form-caption">Duyệt sẽ tạo phiên bản lịch mới và đánh dấu các đề xuất còn chờ là cần gửi lại. Hệ thống kiểm tra lại trên máy chủ trước khi áp dụng.</p>':`<div class="review-note">${statusNames[proposal.status]}${proposal.review_note?' · '+esc(proposal.review_note):''}</div>`}`, canReview?`<button type="button" class="button button-danger" data-action="reject" data-id="${proposal.id}">Từ chối</button><button type="button" class="button button-primary" data-action="approve" data-id="${proposal.id}" ${proposal.audit.issues.length?'disabled':''}>${icon('check')}Duyệt & áp dụng</button>`:'<button type="button" class="button" data-action="close">Đóng</button>');
}

document.addEventListener('click', async event => {
  const button = event.target.closest('[data-action]');
  if (!button || button.disabled) return;
  const action = button.dataset.action;
  try {
    if(action==='close') closeModal();
    if(action==='reload') await refresh();
    if(action==='login') authModal(false);
    if(action==='setup') authModal(true);
    if(action==='import') importModal();
    if(action==='create-user') accountModal();
    if(action==='edit-user') accountModal(button.dataset.id);
    if(action==='new-proposal') await proposalModal();
    if(action==='select-lesson') selectWorkspaceLesson(button.dataset.id);
    if(action==='filter') {state.filter=button.dataset.filter;renderPage();}
    if(action==='review') reviewModal(button.dataset.id);
    if(action==='preview'&&draft) {
      if(draft.swaps.some(s=>!s.source||!s.target)) return formError('Chọn đủ hai tiết cho từng cặp đổi.');
      $('#form-error').classList.add('hidden'); button.disabled=true;
      const checked = JSON.stringify(draft.swaps);
      const version = draft.version;
      const result = await api('/preview',{method:'POST',body:{version,swaps:draft.swaps}});
      if(!draft || JSON.stringify(draft.swaps)!==checked || draft.version!==version) return;
      if(state.data.version!==version) throw new Error('Lịch đã cập nhật. Hãy tạo bản nháp trên phiên bản mới.');
      draft.checked=checked;
      $('#proposal-preview').innerHTML = auditHtml(result.audit)+(result.audit.issues.length?'<p class="form-caption">Có thể gửi để quản lý xem xét. Phương án này chưa đủ điều kiện được duyệt.</p>':'');
      $('#send-proposal').textContent='Gửi quản lý duyệt';
      $('#retry-preview')?.classList.add('hidden');
      $('#send-proposal').disabled=false;
    }
    if(action==='approve'||action==='reject') {
      if (!canManageSchedule()) return;
      const note = $('#review-note').value.trim();
      if(action==='reject'&&note.length<5) return formError('Vui lòng nêu lý do từ chối, ít nhất 5 ký tự.');
      const allButtons = $$('.modal-footer button'); allButtons.forEach(b=>b.disabled=true);
      try { await api(`/proposals/${button.dataset.id}/review`,{method:'POST',body:{action:action==='approve'?'approve':'reject',note}}); closeModal(); await refresh(); toast(action==='approve'?'Đã duyệt và cập nhật lịch chính thức.':'Đã từ chối đề xuất và lưu phản hồi.'); }
      catch(error) { allButtons.forEach(b=>b.disabled=false); throw error; }
    }
  } catch(error) { if($('#modal').open) formError(error.message); else toast(error.message,true); }
  finally { if(action==='preview'&&button.isConnected) button.disabled=false; }
});
document.addEventListener('change', event => {
  const input = event.target;
  if(input.id==='class-filter') {state.cls=input.value;workspaceDraft.selected=null;renderPage();$('#class-filter').focus({preventScroll:true});}
  if(input.id==='teacher-filter') {state.teacher=input.value;workspaceDraft.selected=null;renderPage();$('#teacher-filter').focus({preventScroll:true});}
});
document.addEventListener('submit', async event => {
  if(!['login-form','setup-form','import-form','proposal-form','account-form'].includes(event.target.id)) return;
  event.preventDefault(); const form=event.target; const submit=$('[type="submit"]',form);submit.disabled=true;
  const data=Object.fromEntries(new FormData(form));
  try {
    if(form.id==='account-form') {
      const id=data.user_id;delete data.user_id;data.active=data.active==='true';
      await api(id?`/users/${id}`:'/users',{method:id?'PATCH':'POST',body:data});
      closeModal();await refresh();toast(id?'Đã cập nhật tài khoản.':'Đã tạo tài khoản.');
    }
    if(form.id==='login-form'||form.id==='setup-form') {
      await api(form.id==='setup-form'?'/setup':'/login',{method:'POST',body:data});
      const setup=form.id==='setup-form';closeModal();await refresh();toast(setup?'Đã tạo tài khoản quản lý. Hãy nhập file Excel hiện tại.':'Đã đăng nhập.');if(setup) importModal();
    }
    if(form.id==='import-form') {
      const upload=new FormData(form),file=upload.get('file');
      if(file.size>15*1024*1024)throw new Error('File quá lớn (tối đa 15 MB).');
      if(state.session.upload_mode==='blob') {
        if(!window.TKBBlob)await new Promise((resolve,reject)=>{
          const script=document.createElement('script');script.src='/static/blob-upload.js';script.onload=resolve;
          script.onerror=()=>{script.remove();reject(new Error('Chưa tải được bộ tải Excel. Vui lòng thử lại.'));};document.head.append(script);
        });
        const ticket=await api('/upload-ticket',{method:'POST',body:{filename:file.name,version:upload.get('version')?Number(upload.get('version')):null}});
        await window.TKBBlob.put(ticket.pathname,file,{access:'private',token:ticket.token,contentType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
        await api('/import',{method:'POST',body:{upload_id:ticket.id}});
      } else await api('/import',{method:'POST',body:upload});
      closeModal();await refresh();toast('Đã nhập Excel và lưu phiên bản mới. Xem mục Quy tắc & kiểm tra để rà soát.');
    }
    if(form.id==='proposal-form') {
      if(!draft||draft.checked!==JSON.stringify(draft.swaps)) throw new Error('Vui lòng kiểm tra phương án trước khi gửi.');
      await api('/proposals',{method:'POST',body:{...data,version:draft.version,swaps:draft.swaps}});
      workspaceDraft={version:state.data.version,swaps:[],selected:null};saveWorkspaceDraft();closeModal();proposalDetails={author:'',reason:''};state.filter='pending';location.hash='proposals';await refresh();toast('Đã gửi đề xuất. Lịch chính thức vẫn giữ nguyên cho đến khi được duyệt.');
    }
  } catch(error) {formError(error.message);submit.disabled=false;}
});
$('#auth-button').addEventListener('click',async()=>{
  if(state.session?.manager) {try{await api('/logout',{method:'POST'});await refresh();toast('Đã đăng xuất.');}catch(error){toast(error.message,true);}}
  else authModal(Boolean(state.session?.setup_required));
});
$('#setup-button').addEventListener('click',()=>authModal(true));
$('#modal').addEventListener('cancel',()=>{rememberProposalDetails();draft=null;if(state.renderedVersion!==state.data.version)renderPage();});
window.addEventListener('hashchange',()=>{const page=location.hash.slice(1);state.page=['schedule','proposals','versions','rules','users'].includes(page)?page:'schedule';renderPage();});
function setSidebarExpanded(expanded, remember = true) {
  document.body.dataset.sidebar = expanded ? 'expanded' : 'collapsed';
  const label = expanded ? 'Thu gọn thanh bên' : 'Mở rộng thanh bên';
  $('#sidebar-toggle').setAttribute('aria-expanded', String(expanded));
  $('#sidebar-toggle').setAttribute('aria-label', label);
  $('#sidebar-toggle').title = label;
  $('#sidebar-toggle-label').textContent = expanded ? 'Thu gọn' : 'Mở rộng';
  if (remember) {
    try { localStorage.setItem('tkb-sidebar-expanded', String(expanded)); } catch { /* Storage is optional. */ }
  }
}
$('#sidebar-toggle').addEventListener('click', () => setSidebarExpanded(document.body.dataset.sidebar !== 'expanded'));
$('#sidebar-backdrop').addEventListener('click', () => { setSidebarExpanded(false); $('#sidebar-toggle').focus(); });
$('.sidebar').addEventListener('click', event => {
  if (matchMedia('(max-width: 760px)').matches && event.target.closest('a, #auth-button, [data-action="import"]')) setSidebarExpanded(false, false);
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !$('#modal').open && document.body.dataset.sidebar === 'expanded') {
    setSidebarExpanded(false); $('#sidebar-toggle').focus();
  }
});
try { setSidebarExpanded(localStorage.getItem('tkb-sidebar-expanded') === 'true', false); } catch { /* Use the compact default. */ }
$$('[data-icon]').forEach(el=>el.innerHTML=icon(el.dataset.icon));
state.page=['schedule','proposals','versions','rules','users'].includes(location.hash.slice(1))?location.hash.slice(1):'schedule';
refresh();
setInterval(()=>{if(!document.hidden) refresh(false);},15000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh(false);});
