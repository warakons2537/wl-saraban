// WL Saraban · ส่วนที่ 1 ออกเลข + 1.1 แนบไฟล์/ชั้นความลับ + 2 รับหนังสือ/ส่งถึงครู
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';
import { icon } from './icons.js';
import { mountNav, labelHtml } from './navbar.js';

const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
const $ = (s, el = document) => el.querySelector(s);
const app = $('#app');
const S = { user: null, profile: null, roles: [], settings: null, registers: [], page: 'issue' };
const VERSION = '2569.12.7-1';
// แอปในเครือ (เมนู "แอปในเครือ" แบบเดียวกับ WL Admin)
const SIBLINGS = [
  { name: 'ทางเข้า WL (ทุกแอป)', url: '../' },
  { name: 'WL Admin (ปพ.)', url: '../pp/' },
  { name: 'WL Scheduler (ตารางสอน)', url: '../planner/' },
  { name: 'WL Substitution (สอนแทน)', url: '../substitution/' },
  { name: 'WL Academic (งานวิชาการ)', url: '../wl-academic/' },
  { name: 'WL Draft (ร่างหนังสือ)', url: '../wl-draft/' },
];

const STATUS = { used: 'ใช้แล้ว', reserved: 'จอง', spare: 'สำรอง (ว่าง)', spare_void: 'สำรองไม่ใช้', cancelled: 'ยกเลิก' };
const TH = '๐๑๒๓๔๕๖๗๘๙';

// ---------- ช่วยแสดงผล ----------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const dig = (s) => (S.settings?.thai_digits ? String(s ?? '').replace(/[0-9]/g, (d) => TH[d]) : String(s ?? ''));
const thDate = (d) => {
  if (!d) return '';
  const [y, m, day] = d.split('-').map(Number);
  const mon = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'][m - 1];
  return dig(`${day} ${mon} ${y + 543}`);
};
const today = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);   // เวลาไทย
const yesterday = () => new Date(Date.now() + 7 * 3600e3 - 864e5).toISOString().slice(0, 10);
const CHIP = { used: 'chip-ok', reserved: 'chip-info', spare: 'chip-warn', spare_void: '', cancelled: 'chip-bad' };
const badge = (st) => `<span class="chip ${CHIP[st]}">${STATUS[st]}</span>`;
const testChip = '<span class="chip chip-warn">ทดสอบ</span>';
const head = (title, sub = '') => `<div class="page-head"><div><h1>${esc(title)}</h1>${sub ? `<p>${sub}</p>` : ''}</div></div>`;
const field = (label, input, cls = '') => `<label class="field ${cls}">${esc(label)}${input}</label>`;
const isClerk = () => S.profile?.role === 'admin' || S.roles.includes('clerk') || S.roles.includes('admin');
const isAdmin = () => S.profile?.role === 'admin' || S.roles.includes('admin');
const isDirector = () => S.roles.includes('director');
const canSetAccess = () => isClerk() || isDirector();   // แก้ชั้นความลับภายหลัง: ธุรการ ผอ. ผู้ดูแล
const isTest = () => S.settings?.mode === 'test';
const regName = (id) => S.registers.find((r) => r.id === id)?.name ?? '';
const yearOf = (reg, day = today()) => {   // ตรงกับ sb_year_of ในฐานข้อมูล
  const y = +day.slice(0, 4);
  return (day.slice(5) < reg.year_start_md ? y - 1 : y) + 543;
};

// ---------- ชั้นความลับ + ไฟล์แนบ (ส่วน 1.1) ----------
const SECRECY = { normal: 'ปกติ', secret: 'ลับ', very_secret: 'ลับมาก', top_secret: 'ลับที่สุด' };
const secOptions = (sel = 'normal') => Object.entries(SECRECY)
  .map(([k, t]) => `<option value="${k}" ${k === sel ? 'selected' : ''}>${t}</option>`).join('');
const secChip = (s) => (s && s !== 'normal' ? `<span class="chip chip-bad">${icon('lock')}${SECRECY[s]}</span>` : '');
const FN = `${SUPABASE_URL}/functions/v1/saraban-files`;
const MAX_FILE = 100 * 1048576;
const PART = 8 * 1048576;   // ส่งเข้า Drive ทีละ 8 MB (ทวีคูณของ 256 KB)
const ACCEPT = '.pdf,.doc,.docx,.jpg,.jpeg,.png,.gif,.webp,.bmp,.heic,.heif';
const EXT_MIME = { pdf: 'application/pdf', doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp', heic: 'image/heic', heif: 'image/heif' };
const mimeOf = (f) => f.type || EXT_MIME[(f.name.split('.').pop() || '').toLowerCase()] || '';
const viewable = (mime) => mime === 'application/pdf' || /^image\/(jpeg|png|gif|webp|bmp)$/.test(mime);
const mb = (n) => (n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');
// ตรวจไฟล์ก่อนส่ง · คืนข้อความผิดพลาดหรือ ''
function checkFiles(files) {
  for (const f of files) {
    if (f.size > MAX_FILE) return `${f.name} ใหญ่เกิน 100 MB`;
    if (!/^(application\/pdf|image\/(jpeg|png|gif|webp|bmp|heic|heif)$|application\/msword|application\/vnd\.openxmlformats-officedocument\.wordprocessingml\.document)/.test(mimeOf(f)))
      return `${f.name}: แนบได้เฉพาะ PDF รูปภาพ หรือ Word`;
  }
  return '';
}
async function authHdr() {
  const { data } = await sb.auth.getSession();
  return { Authorization: `Bearer ${data.session?.access_token ?? ''}`, apikey: SUPABASE_KEY };
}
async function callFn(body) {
  const r = await fetch(FN, { method: 'POST', headers: { ...(await authHdr()), 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || `ระบบไฟล์ตอบ ${r.status}`);
  return d;
}
// อัปโหลด 1 ไฟล์: ขอช่องจาก Edge Function → ส่งตรงเข้า Drive ทีละส่วน → แจ้ง finish ให้บันทึก
async function uploadFile(numberId, f, onProg) {
  const type = mimeOf(f);
  const s = await callFn({ action: 'start', number_id: numberId, name: f.name, type, size: f.size });
  let start = 0, done = null;
  while (start < f.size) {
    const end = Math.min(start + PART, f.size);
    let res;
    for (let tries = 0; ; tries++) {
      try { res = await fetch(s.url, { method: 'PUT', headers: { 'Content-Range': `bytes ${start}-${end - 1}/${f.size}` }, body: f.slice(start, end) }); break; }
      catch (e) { if (tries >= 2) throw new Error('ส่งไฟล์ไม่สำเร็จ ตรวจอินเทอร์เน็ตแล้วลองใหม่'); }
    }
    if (res.status === 308) {   // Drive บอกว่ารับถึงไบต์ไหนใน Range (อาจรับไม่ครบส่วน)
      const got = /bytes=0-(\d+)/.exec(res.headers.get('Range') || '');
      start = got ? +got[1] + 1 : end; onProg?.(start / f.size); continue;
    }
    if (res.ok) { done = await res.json(); onProg?.(1); break; }
    throw new Error(`Drive ตอบ ${res.status}`);
  }
  return callFn({ action: 'finish', number_id: numberId, drive_id: done.id });
}
// อัปโหลดหลายไฟล์ แสดงความคืบหน้าใน el · คืนจำนวนที่สำเร็จ
async function uploadMany(numberId, files, el) {
  let ok = 0;
  for (const f of [...files]) {
    const line = document.createElement('div');
    line.className = 'up-line';
    line.innerHTML = `<span>${esc(f.name)} <small class="muted">${mb(f.size)}</small></span><progress max="1" value="0"></progress>`;
    el.appendChild(line);
    try {
      await uploadFile(numberId, f, (p) => { $('progress', line).value = p; });
      line.insertAdjacentHTML('beforeend', '<small class="ok">✓ แนบแล้ว</small>'); ok++;
    } catch (e) {
      line.insertAdjacentHTML('beforeend', `<small class="bad">✗ ${esc(e.message)}</small>`);
    }
  }
  return ok;
}
// ดึงไฟล์ผ่าน Edge Function ทีละ 8 MB → Blob
async function fetchFile(file, onProg) {
  const parts = [];
  let from = 0, total = Number(file.size) || 0;
  for (;;) {
    const r = await fetch(`${FN}?file=${file.id}&from=${from}`, { headers: await authHdr() });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `เปิดไฟล์ไม่สำเร็จ (${r.status})`);
    total = +r.headers.get('x-total') || total;
    const buf = await r.arrayBuffer();
    parts.push(buf); from += buf.byteLength;
    if (total) onProg?.(from / total);
    if (!total || !buf.byteLength || from >= total) break;
  }
  // ชนิดที่ไม่อยู่ในรายการเปิดได้ ให้เป็น octet-stream กันเบราว์เซอร์รันเนื้อหาในไฟล์
  return new Blob(parts, { type: viewable(file.mime) ? file.mime : 'application/octet-stream' });
}
// เปิดไฟล์: PDF/รูปแสดงในแอป · Word (และชนิดอื่น) ดาวน์โหลด
async function openFile(file) {
  const busy = document.createElement('div');
  busy.className = 'modal-wrap';
  busy.innerHTML = `<div class="modal"><h3>กำลังเปิด ${esc(file.name)}</h3><progress class="dl" max="1" value="0"></progress><p class="muted">${mb(file.size)}</p></div>`;
  document.body.appendChild(busy);
  let blob;
  try { blob = await fetchFile(file, (p) => { $('progress', busy).value = p; }); }
  catch (e) { busy.remove(); return toast(e.message, true); }
  busy.remove();
  const url = URL.createObjectURL(blob);
  if (!viewable(file.mime)) {
    const a = Object.assign(document.createElement('a'), { href: url, download: file.name });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60e3);
    return toast('ดาวน์โหลดแล้ว');
  }
  const v = document.createElement('div');
  v.className = 'viewer';
  v.innerHTML = `<div class="viewer-bar"><b title="${esc(file.name)}">${esc(file.name)}</b>
      <a class="btn btn-sm" href="${url}" target="_blank" rel="noopener">เปิดแท็บใหม่</a>
      <a class="btn btn-sm" href="${url}" download="${esc(file.name)}">ดาวน์โหลด</a>
      <button type="button" class="btn btn-sm btn-primary" data-x>ปิด</button></div>
    <div class="viewer-body">${file.mime === 'application/pdf'
      ? `<iframe src="${url}" title="${esc(file.name)}"></iframe>` : `<img src="${url}" alt="${esc(file.name)}">`}</div>`;
  document.body.appendChild(v);
  const close = () => { v.remove(); URL.revokeObjectURL(url); document.removeEventListener('keydown', esc_); };
  const esc_ = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', esc_);
  $('[data-x]', v).onclick = close;
}
// แผงแสดงผลที่มีแค่ปุ่มปิด · คืน { el, close }
function panel(title, html, onClose) {
  const wrap = document.createElement('div');
  wrap.className = 'modal-wrap';
  wrap.innerHTML = `<div class="modal modal-wide" role="dialog" aria-modal="true"><h3>${title}</h3><div class="modal-body">${html}</div>
    <div class="modal-actions"><button type="button" class="btn btn-ghost" data-x>ปิด</button></div></div>`;
  document.body.appendChild(wrap);
  const close = () => { wrap.remove(); onClose?.(); };
  $('[data-x]', wrap).onclick = close;
  wrap.addEventListener('click', (e) => { if (e.target === wrap) close(); });
  return { el: wrap, close };
}
// แผงไฟล์ของเลขหนึ่ง: เปิด · แนบเพิ่ม · ลบ · ตั้งชั้นความลับ
async function filesDialog(id, reload) {
  let changed = false;
  const p = panel('ไฟล์แนบ', '<div class="muted">กำลังโหลด…</div>', () => { if (changed) reload?.(); });
  const body = $('.modal-body', p.el);
  const draw = async () => {
    const [r, files] = await Promise.all([
      run(sb.from('sb_numbers_list').select('*').eq('id', id).single()),
      run(sb.from('sb_files').select('*, profiles:uploaded_by(full_name)').eq('number_id', id).order('at')),
    ]);
    $('h3', p.el).innerHTML = `ไฟล์แนบ · ${esc(dig(r.full_no))} ${secChip(r.secrecy)}`;
    const canAttach = (r.issued_by === S.user.id || isClerk()) && ['used', 'reserved'].includes(r.status);
    const locked = r.files > files.length;
    body.innerHTML = `<div class="muted">${esc(regName(r.register_id))} · ${esc(r.subject)}</div>
      ${files.length ? `<ul class="file-list">${files.map((f) => `<li>
          <div class="fl-name">${icon('clip')}<span><b>${esc(f.name)}</b><small class="muted">${mb(f.size)} · ${esc(f.profiles?.full_name ?? '')} · ${thDate(f.at.slice(0, 10))}</small></span></div>
          <div class="acts"><button type="button" class="btn btn-sm" data-open="${f.id}">${viewable(f.mime) ? 'เปิด' : 'ดาวน์โหลด'}</button>
          ${f.uploaded_by === S.user.id || isClerk() ? `<button type="button" class="btn btn-sm btn-danger" data-del="${f.id}">ลบ</button>` : ''}</div></li>`).join('')}</ul>`
        : locked ? '' : '<div class="empty">ยังไม่มีไฟล์</div>'}
      ${locked ? `<div class="locked">${icon('lock')}หนังสือ${SECRECY[r.secrecy]} มีไฟล์ ${dig(r.files)} ไฟล์ · คุณไม่มีสิทธิ์เปิด</div>` : ''}
      ${canAttach ? `<div class="stack attach"><label class="field">แนบไฟล์เพิ่ม (PDF รูป Word ไม่เกิน 100 MB ต่อไฟล์)<input type="file" multiple accept="${ACCEPT}" id="af"></label>
        <div><button type="button" class="btn btn-primary" id="ab">${icon('clip')}แนบไฟล์</button></div><div id="ap" class="stack"></div></div>` : ''}
      ${canSetAccess() ? `<div><button type="button" class="btn" id="acc">${icon('lock')}ชั้นความลับและผู้มีสิทธิ์</button></div>` : ''}`;
    body.onclick = async (e) => {
      const o = e.target.closest('[data-open]'), d = e.target.closest('[data-del]');
      if (o) return openFile(files.find((f) => f.id === +o.dataset.open));
      if (d) {
        const f = files.find((x) => x.id === +d.dataset.del);
        if (!(await modal('ลบไฟล์', `<p>ลบ <b>${esc(f.name)}</b> ? ไฟล์จะถูกย้ายไปถังขยะของ Drive โรงเรียน</p>`, { okText: 'ลบ' }))) return;
        try { await callFn({ action: 'delete', file_id: f.id }); toast('ลบไฟล์แล้ว'); changed = true; draw(); }
        catch (err) { toast(err.message, true); }
      }
    };
    if ($('#ab', body)) $('#ab', body).onclick = async () => {
      const files = $('#af', body).files;
      if (!files.length) return toast('ยังไม่ได้เลือกไฟล์', true);
      const bad = checkFiles(files); if (bad) return toast(bad, true);
      $('#ab', body).disabled = true;
      const ok = await uploadMany(id, files, $('#ap', body));
      if (ok) { changed = true; toast(`แนบแล้ว ${ok} ไฟล์`); }
      if (ok === files.length) draw(); else $('#ab', body).disabled = false;
    };
    if ($('#acc', body)) $('#acc', body).onclick = async () => { if (await accessDialog(r)) { changed = true; draw(); } };
  };
  draw().catch(() => p.close());
}
// ตั้งชั้นความลับ + ติ๊กชื่อคนที่มีชื่อในหนังสือ (ธุรการ ผอ. ผู้ดูแล)
async function accessDialog(r) {
  const [staff, people] = await Promise.all([
    run(sb.from('profiles').select('id, full_name').in('role', ['teacher', 'admin']).order('full_name')),
    run(sb.from('sb_number_people').select('user_id').eq('number_id', r.id)),
  ]);
  const on = new Set(people.map((x) => x.user_id));
  const f = await modal(`ชั้นความลับ · ${dig(r.full_no)}`, `
    <label>ชั้นความลับ<select name="secrecy">${secOptions(r.secrecy)}</select></label>
    <div class="muted">คนที่มีชื่อในหนังสือ (เปิดไฟล์หนังสือลับได้ตามที่ตั้งไว้ในหน้าตั้งค่า)</div>
    <div class="people">${staff.map((p) => `<label class="chk-line"><input type="checkbox" name="p_${p.id}" ${on.has(p.id) ? 'checked' : ''}> ${esc(p.full_name)}</label>`).join('')}</div>`);
  if (!f) return false;
  const ids = Object.keys(f).filter((k) => k.startsWith('p_')).map((k) => k.slice(2));
  await run(sb.rpc('sb_set_access', { p_id: r.id, p_secrecy: f.secrecy, p_people: ids }));
  toast('บันทึกแล้ว');
  return true;
}

// แจ้งเตือนแบบ WL Admin
function toast(msg, err = false) {
  const el = document.createElement('div');
  el.className = `toast toast-${err ? 'err' : 'ok'}`; el.textContent = msg;
  document.body.appendChild(el);
  setTimeout(() => el.classList.add('show'), 10);
  setTimeout(() => { el.classList.remove('show'); setTimeout(() => el.remove(), 300); }, err ? 5000 : 2500);
}
window.wlToast = toast;
// กล่องโต้ตอบแบบ WL Admin · คืนค่าฟอร์มเป็น object หรือ null ถ้ากดยกเลิก
function modal(title, bodyHtml, { okText = 'บันทึก', cancelText = 'ยกเลิก' } = {}) {
  return new Promise((resolve) => {
    const wrap = document.createElement('div');
    wrap.className = 'modal-wrap';
    wrap.innerHTML = `<div class="modal" role="dialog" aria-modal="true"><h3>${esc(title)}</h3>
      <form class="modal-body">${bodyHtml}<div class="modal-actions">
        <button type="button" class="btn btn-ghost" data-x>${esc(cancelText)}</button>
        <button type="submit" class="btn btn-primary">${esc(okText)}</button></div></form></div>`;
    document.body.appendChild(wrap);
    const form = $('form', wrap);
    const close = (v) => { wrap.remove(); resolve(v); };
    form.onsubmit = (e) => { e.preventDefault(); close(Object.fromEntries(new FormData(form).entries())); };
    $('[data-x]', wrap).onclick = () => close(null);
    wrap.onclick = (e) => { if (e.target === wrap) close(null); };
    setTimeout(() => $('input,select,textarea', form)?.focus(), 30);
  });
}
async function run(p) {
  const { data, error } = await p;
  if (error) { toast(error.message, true); throw error; }
  return data;
}
// กล่องถามข้อความ (แทน prompt ที่ใช้ไม่สะดวกบนมือถือ)
async function ask(title, label) {
  const r = await modal(title, `<label>${esc(label)}<input type="text" name="v" required></label>`, { okText: 'ตกลง' });
  return r ? r.v.trim() : null;
}

// ---------- เริ่มต้น ----------
async function boot() {
  const { data } = await sb.auth.getSession();
  S.user = data.session?.user ?? null;
  if (!S.user) return renderLogin();
  S.profile = (await run(sb.from('profiles').select('id, full_name, role').eq('id', S.user.id).maybeSingle())) ?? null;
  if (!S.profile || S.profile.role === 'pending') {
    app.innerHTML = `<div class="login"><div class="login-book">${loginCover()}<div class="login-form">
      <h1>รออนุมัติ</h1><p class="muted">บัญชียังรออนุมัติจากผู้ดูแลระบบ WL Admin</p>
      <button class="btn btn-ghost" id="out">ออกจากระบบ</button></div></div></div>`;
    $('#out').onclick = signOut; return;
  }
  await loadBase();
  render();
}
async function loadBase() {
  const [roles, settings, regs] = await Promise.all([
    run(sb.from('sb_roles').select('role').eq('user_id', S.user.id)),
    run(sb.from('sb_settings').select('*').eq('id', 1).single()),
    run(sb.from('sb_registers').select('*').order('sort').order('id')),
  ]);
  S.roles = roles.map((r) => r.role); S.settings = settings; S.registers = regs;
}
async function signOut() { await sb.auth.signOut(); location.reload(); }

// ปกหน้าเข้าสู่ระบบ (แบบ WL Admin)
const loginCover = () => `<div class="login-cover">
    <a class="login-back" href="../" title="กลับหน้าทางเข้า Wangluek (Y.N.) Connected">← กลับหน้าทางเข้า</a>
    <div class="plate"><img class="logo" src="img/logo-192.png" alt=""><div><b>WL Saraban</b><span>สารบรรณหนังสือ บ้านวังลึก (ย.น.)</span></div></div>
    <ul><li>ออกเลข จองเลข เลขสำรองย้อนหลัง</li><li>ทะเบียนรับ ส่ง คำสั่ง บันทึกข้อความ ประกาศ เกียรติบัตร</li><li>แนบไฟล์ลง Drive โรงเรียน · ชั้นความลับ</li><li>ลงรับหนังสือ ผอ. เกษียณ ส่งถึงครู กดรับทราบ</li><li>ส่งออกทะเบียนเป็น Excel</li></ul>
    <small style="opacity:.75">ใช้บัญชีเดียวกับ WL Admin</small>
    <small style="opacity:.6">เวอร์ชัน ${VERSION}</small></div>`;
function renderLogin() {
  app.innerHTML = `<div class="login"><div class="login-book">${loginCover()}
    <div class="login-form"><h1>เข้าสู่ระบบ</h1>
      <form id="lf">
        <label>อีเมล<input name="email" type="email" autocomplete="username" required></label>
        <label>รหัสผ่าน<input name="pw" type="password" autocomplete="current-password" required></label>
        <button class="btn btn-primary" type="submit" style="justify-content:center">เข้าสู่ระบบ</button>
      </form></div></div></div>`;
  $('#lf').onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    await run(sb.auth.signInWithPassword({ email: f.email.value.trim(), password: f.pw.value }));
    boot();
  };
}

// ---------- โครงหน้า ----------
// โครงหน้าแบบ WL Admin: แถบซ้าย (คอม) · แถบล่าง + "เพิ่มเติม" (มือถือ) · แถบบน
const PAGES = [
  { id: 'inbox', icon: 'inbox', t: 'หนังสือ\u200bถึงฉัน' },
  { id: 'issue', icon: 'issue', t: 'ออกเลข' },
  { id: 'mine', icon: 'mine', t: 'เลขของฉัน' },
  { id: 'book', icon: 'book', t: 'ทะเบียน' },
  { id: 'receive', icon: 'receive', t: 'หนังสือรับ', need: () => isClerk() || isDirector() },
  { id: 'manage', icon: 'manage', t: 'จัดการ', need: isClerk },
  { id: 'settings', icon: 'setup', t: 'ตั้งค่า', need: isAdmin },
];
const VIEWS = { inbox: pageInbox, receive: pageReceive, issue: pageIssue, mine: pageMine, book: pageBook, manage: pageManage, settings: pageSettings };
let navCtl = null;
const allowed = () => PAGES.filter((p) => !p.need || p.need());
function render() {
  const pages = allowed();
  const labels = Object.fromEntries(pages.map((p) => [p.id, p.t]));
  const plain = (t) => t.replace(/\u200b/g, '');
  const item = (p) => `<a href="#${p.id}" data-v="${p.id}">${icon(p.icon)}<span>${labelHtml(p.t)}</span></a>`;
  const name = S.profile.full_name || S.user.email || '';
  const roleText = isAdmin() ? 'ผู้ดูแลระบบ' : isClerk() ? 'ธุรการ' : isDirector() ? 'ผอ.' : 'ครู';
  app.innerHTML = `
    <div class="shell">
      <aside class="side no-print">
        <div class="brand"><img class="mark" src="img/logo-192.png" alt=""><b>WL Saraban</b>
          <small>${esc(S.settings?.school_name ? 'โรงเรียน' + S.settings.school_name : 'สารบรรณหนังสือ')}</small>
          <small class="ver">เวอร์ชัน ${VERSION}</small></div>
        <nav class="nav">
          ${pages.filter((p) => !p.need).map(item).join('')}
          ${pages.some((p) => p.need) ? `<div class="sec">ธุรการ / ผู้ดูแล</div>${pages.filter((p) => p.need).map(item).join('')}` : ''}
          <div class="sec">แอปในเครือ</div>
          ${SIBLINGS.map((s) => `<a href="${esc(s.url)}" class="ext">${icon('link')}<span>${esc(s.name)}</span></a>`).join('')}
        </nav>
      </aside>
      <main class="main">
        <header class="topbar no-print">
          <div class="tb-title"><b id="tb-title"></b><small>${isTest() ? 'โหมดทดสอบ' : 'ใช้งานจริง'}</small></div>
          <div class="tb-user"><span class="avatar" aria-hidden="true">${esc((name.replace(/^(ครู|นาย|นางสาว|นาง)\s*/, '').replace(/^[เแโใไ]/, '')[0]) || '?')}</span>
            <span class="nm"><b title="${esc(name)}">${esc(name)}</b><small>${roleText}</small></span>
            <button class="btn btn-sm" id="out" title="ออกจากระบบ" aria-label="ออกจากระบบ">${icon('logout')}</button></div>
        </header>
        <div class="main-pad"><div class="main-inner" id="view" tabindex="-1">
          ${isTest() ? '<div class="testbar">โหมดทดสอบ · เลขที่ออกตอนนี้เป็นเลขทดสอบ</div>' : ''}
          <div id="main" class="stack" style="gap:22px"></div></div></div>
      </main>
    </div>
    <div id="bnav-root"></div>`;
  $('#out').onclick = signOut;
  navCtl = mountNav($('#bnav-root'), { labels, ok: pages.map((p) => p.id), version: VERSION, ext: SIBLINGS });
  go();
  refreshCounts(true);
}
// จุดแดงบนเมนู: หนังสือรอรับทราบ (ทุกคน) · รอ ผอ. เกษียณ + ลงรับแล้วยังไม่ส่ง (ธุรการ/ผอ.)
let countTimer = null;
async function refreshCounts(first = false) {
  clearTimeout(countTimer);
  countTimer = setTimeout(refreshCounts, 120e3);
  const { data: c } = await sb.rpc('sb_counts');
  if (!c) return;
  const set = (v, n) => {
    navCtl?.setBadge(v, n);
    const a = app.querySelector(`.nav a[data-v="${v}"]`); if (!a) return;
    a.querySelector('.nbadge')?.remove();
    if (n > 0) a.insertAdjacentHTML('beforeend', `<span class="nbadge">${n > 99 ? '99+' : n}</span>`);
  };
  set('inbox', c.inbox);
  set('receive', (isDirector() || isAdmin() ? c.director : 0) + (isClerk() ? c.unsent : 0));
  if (first && c.inbox) {
    toast(c.urgent ? `มีหนังสือด่วนรอรับทราบ ${c.urgent} ฉบับ (ทั้งหมด ${c.inbox})` : `มีหนังสือรอรับทราบ ${c.inbox} ฉบับ`, !!c.urgent);
    if (!location.hash) location.hash = 'inbox';
  }
}
// เปลี่ยนหน้าตาม #hash
function go() {
  const ids = allowed().map((p) => p.id);
  const h = location.hash.slice(1);
  S.page = ids.includes(h) ? h : 'issue';
  app.querySelectorAll('.nav a[data-v]').forEach((a) => a.classList.toggle('on', a.dataset.v === S.page));
  navCtl?.setView(S.page); navCtl?.close();
  const t = $('#tb-title'); if (t) t.textContent = PAGES.find((p) => p.id === S.page).t.replace(/\u200b/g, '');
  VIEWS[S.page]();
}
window.addEventListener('hashchange', () => { if ($('#main')) go(); });
const regOptions = (sel, issue = false) => S.registers.filter((r) => r.active && !(issue && r.incoming))
  .map((r) => `<option value="${r.id}" ${r.id === sel ? 'selected' : ''}>${esc(r.name)}</option>`).join('');

// ---------- หน้าออกเลข ----------
function pageIssue() {
  const m = $('#main');
  let mode = 'used';
  m.innerHTML = `${head('ออกเลข', 'ออกเลข จองเลข หรือขอเลขสำรองย้อนหลัง')}
    <div class="split"><div class="card">
    <div class="tabs" id="mt"><button type="button" data-m="used" class="on">ออกเลข</button><button type="button" data-m="reserved">จองเลข</button><button type="button" data-m="spare">เลขสำรองย้อนหลัง</button></div>
    <form id="f" class="stack">${field('ทะเบียน', `<select name="reg">${regOptions(undefined, true)}</select>`)}
      ${field('เรื่อง', '<input type="text" name="subject" required placeholder="ชื่อเรื่องหรือเรื่องย่อ">')}
      <div id="extra" class="stack"></div>
      ${field('ชั้นความลับ', `<select name="secrecy">${secOptions()}</select>`)}
      ${field('แนบไฟล์ (ไม่บังคับ · PDF รูป Word ไม่เกิน 100 MB ต่อไฟล์)', `<input type="file" name="files" multiple accept="${ACCEPT}">`)}
      <button class="btn btn-primary" type="submit" style="justify-content:center" id="go">ออกเลข</button></form>
    <div id="out"></div></div>
    <div class="card"><h2 class="card-title">${icon('mine')}เลขล่าสุดในทะเบียนนี้</h2><div id="recent"></div></div></div>`;
  const f = $('#f');
  const incomingReg = () => !!S.registers.find((r) => r.id === +f.reg.value)?.incoming;
  const extra = () => {
    $('#extra').innerHTML = mode === 'reserved' ? '<p class="muted">กรอกรายละเอียดภายหลังได้ที่หน้า "เลขของฉัน"</p>'
      : `${field('ถึง / จาก', '<input type="text" name="party">')}
         ${mode === 'spare' ? field('วันที่ของหนังสือ (ย้อนหลัง)', `<input name="day" type="date" max="${yesterday()}" required>`)
           : incomingReg() ? field('วันที่ของหนังสือ (ตามหนังสือที่รับ)', `<input name="day" type="date" value="${today()}">`)
           : `<p class="muted">วันที่ของหนังสือ ${thDate(today())} (วันที่ออกเลข) · ต้องการวันที่ย้อนหลังให้ใช้แท็บเลขสำรองย้อนหลัง</p>`}
         ${mode === 'spare' ? field('เหตุผลที่ใช้เลขย้อนหลัง', '<input type="text" name="reason" required>') : ''}`;
    $('#go').textContent = { used: 'ออกเลข', reserved: 'จองเลข', spare: 'ขอเลขสำรอง' }[mode];
  };
  $('#mt').onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return;
    mode = b.dataset.m; $('#mt').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); extra();
  };
  f.reg.onchange = () => { const pv = f.party?.value; extra(); if (f.party && pv) f.party.value = pv; recent(+f.reg.value); };
  bindActions($('#recent'), () => recent(+f.reg.value));
  f.onsubmit = async (e) => {
    e.preventDefault();
    const files = [...f.files.files];
    const bad = checkFiles(files); if (bad) return toast(bad, true);   // ตรวจก่อนออกเลข จะได้ไม่เสียเลข
    const btn = $('#go'); btn.disabled = true;
    try {
      const reg = +f.reg.value, sec = f.secrecy.value;
      const row = mode === 'spare'
        ? await run(sb.rpc('sb_use_spare', { p_register: reg, p_day: f.day.value, p_subject: f.subject.value, p_party: f.party.value, p_reason: f.reason.value, p_secrecy: sec }))
        : await run(sb.rpc('sb_issue', { p_register: reg, p_kind: mode, p_subject: f.subject.value, p_party: f.party?.value ?? '', p_doc_date: f.day?.value || null, p_secrecy: sec }));
      $('#out').innerHTML = `<div class="result"><div class="muted">${esc(regName(row.register_id))} ${row.is_test ? testChip : ''} ${secChip(row.secrecy)}</div>
        <div class="no">${esc(dig(row.full_no))}</div><div class="muted">${esc(row.subject)}</div>
        <button type="button" class="btn btn-sm" id="cp">${icon('copy')}คัดลอกเลข</button><div id="up" class="stack up-box"></div></div>`;
      $('#cp').onclick = () => navigator.clipboard.writeText(dig(row.full_no)).then(() => toast('คัดลอกแล้ว'));
      f.subject.value = ''; if (f.party) f.party.value = ''; if (f.reason) f.reason.value = '';
      f.files.value = ''; f.secrecy.value = 'normal';
      recent(reg);
      if (files.length) {
        const ok = await uploadMany(row.id, files, $('#up'));
        if (ok < files.length) $('#up').insertAdjacentHTML('beforeend', '<p class="muted">ออกเลขแล้ว · แนบไฟล์ที่ไม่สำเร็จใหม่ได้ที่ปุ่มไฟล์ในตาราง</p>');
        recent(reg);
      }
    } finally { btn.disabled = false; }
  };
  extra(); recent(+f.reg.value);
}
async function recent(regId) {
  const reg = S.registers.find((r) => r.id === regId); if (!reg) return;
  const rows = await run(sb.from('sb_numbers_list').select('*')
    .eq('register_id', regId).eq('year', yearOf(reg)).eq('is_test', isTest()).order('seq', { ascending: false }).limit(10));
  $('#recent').innerHTML = rows.length ? table(rows, { who: true }) : '<div class="empty">ยังไม่มีเลขในปีนี้</div>';
}

// ---------- ตารางเลข ----------
function table(rows, { who = false, actions = null } = {}) {
  return `<div class="tbl-wrap"><table class="tbl tbl-card"><thead><tr><th>เลขที่</th><th>เรื่อง</th><th>ถึง/จาก</th><th>วันที่</th><th>สถานะ</th><th>ไฟล์</th>${who ? '<th>ผู้ออก</th>' : ''}${actions ? '<th></th>' : ''}</tr></thead><tbody>
    ${rows.map((r) => `<tr><td class="no tc-ttl">${esc(dig(r.full_no))}${r.is_test ? ` ${testChip}` : ''}</td>
      <td data-l="เรื่อง">${secChip(r.secrecy)} ${esc(r.subject)}${r.reason ? `<div class="sub">ย้อนหลัง: ${esc(r.reason)}</div>` : ''}${r.cancel_reason ? `<div class="sub">ยกเลิก: ${esc(r.cancel_reason)}</div>` : ''}</td>
      <td data-l="ถึง/จาก">${esc(r.party)}</td>
      <td data-l="วันที่">${r.spare_for && r.status.startsWith('spare') ? 'สำรองของ ' + thDate(r.spare_for) : thDate(r.doc_date)}</td>
      <td data-l="สถานะ">${badge(r.status)}</td>
      <td data-l="ไฟล์">${fileBtn(r)}</td>
      ${who ? `<td data-l="ผู้ออก">${esc(r.profiles?.full_name ?? '')}</td>` : ''}
      ${actions ? `<td class="tc-act">${actions(r)}</td>` : ''}</tr>`).join('')}</tbody></table></div>`;
}
// ปุ่มไฟล์: มีไฟล์ → แสดงจำนวน · ยังไม่มีแต่แนบได้ → "แนบ"
function fileBtn(r) {
  const canAttach = (r.issued_by === S.user.id || isClerk()) && ['used', 'reserved'].includes(r.status);
  if (!r.files && !canAttach) return '';
  const lock = r.files && r.secrecy && r.secrecy !== 'normal';
  return `<button type="button" class="btn btn-sm" data-a="files" data-id="${r.id}" title="ไฟล์แนบ">${icon(lock ? 'lock' : 'clip')}${r.files ? dig(r.files) : 'แนบ'}</button>`;
}
// ปุ่มในตาราง: ไฟล์ / แก้ / ยกเลิก / ปิดเลขสำรอง
function bindActions(el, reload) {
  el.onclick = async (e) => {
    const b = e.target.closest('button[data-a]'); if (!b) return;
    const id = +b.dataset.id, a = b.dataset.a;
    if (a === 'cancel') {
      const reason = await ask('ยกเลิกเลข', 'เหตุผลที่ยกเลิก (เลขนี้จะไม่ถูกนำกลับมาใช้)');
      if (!reason) return;
      await run(sb.rpc('sb_cancel', { p_id: id, p_reason: reason })); toast('ยกเลิกแล้ว');
    } else if (a === 'void') {
      await run(sb.rpc('sb_void_spare', { p_id: id })); toast('ปิดเลขสำรองแล้ว');
    } else if (a === 'fill') {
      return fillForm(id, reload);
    } else if (a === 'files') {
      return filesDialog(id, reload);
    }
    reload();
  };
}
async function fillForm(id, reload) {
  const r = await run(sb.from('sb_numbers_list').select('*').eq('id', id).single());
  if (r.masked) return toast('คุณไม่มีสิทธิ์ดูหนังสือลับนี้', true);
  // วันที่หนังสือ: ทะเบียนรับแก้ได้ · ทะเบียนอื่นธุรการแก้ได้พร้อมเหตุผล · ครูแก้ไม่ได้ (ย้อนหลังใช้เลขสำรอง)
  const incoming = !!S.registers.find((x) => x.id === r.register_id)?.incoming;
  const dateField = incoming || isClerk()
    ? `<label>วันที่ของหนังสือ<input name="day" type="date" value="${r.doc_date ?? ''}" ${incoming ? '' : `max="${today()}"`}></label>
       ${incoming ? '' : '<label>เหตุผลที่เปลี่ยนวันที่ (ใส่เมื่อเปลี่ยนวันที่)<input type="text" name="reason"></label>'}`
    : `<p class="muted">วันที่ของหนังสือ ${thDate(r.doc_date)} · ต้องการวันที่ย้อนหลังให้ใช้เลขสำรอง</p>`;
  const f = await modal(`รายละเอียดเลข ${dig(r.full_no)}`, `
    <label>เรื่อง<input type="text" name="subject" value="${esc(r.subject)}" required></label>
    <label>ถึง / จาก<input type="text" name="party" value="${esc(r.party)}"></label>
    ${dateField}`, { cancelText: 'ปิด' });
  if (!f) return;
  await run(sb.rpc('sb_fill', { p_id: id, p_subject: f.subject, p_party: f.party, p_doc_date: f.day || null, p_reason: f.reason ?? '' }));
  toast('บันทึกแล้ว'); reload();
}
const ownActions = (r) => (['used', 'reserved'].includes(r.status)
  ? `<div class="acts"><button type="button" class="btn btn-sm" data-a="fill" data-id="${r.id}">${r.status === 'reserved' ? 'กรอก' : 'แก้'}</button><button type="button" class="btn btn-sm btn-danger" data-a="cancel" data-id="${r.id}">ยกเลิก</button></div>` : '');

// ---------- เลขของฉัน ----------
async function pageMine() {
  const m = $('#main');
  m.innerHTML = `${head('เลขของฉัน', 'เลขที่คุณออกหรือจองไว้ · กรอกรายละเอียดหรือยกเลิกได้')}<div id="l" class="muted">กำลังโหลด…</div>`;
  const load = async () => {
    const rows = await run(sb.from('sb_numbers_list').select('*').eq('issued_by', S.user.id).eq('is_test', isTest())
      .order('issued_at', { ascending: false }).limit(200));
    $('#l').innerHTML = rows.length
      ? table(rows.map((r) => ({ ...r, subject: `${regName(r.register_id)} · ${r.subject}` })), { actions: ownActions })
      : '<div class="empty">ยังไม่มีเลข</div>';
  };
  bindActions($('#l'), load); load();
}

// ---------- ทะเบียน ----------
async function pageBook() {
  const m = $('#main');
  const reg0 = S.registers.find((r) => r.active);
  m.innerHTML = `<div class="page-head"><div><h1>ทะเบียน</h1><p>ดูและค้นหาเลขในแต่ละทะเบียน</p></div>
    <div class="row">${field('ทะเบียน', `<select id="r">${regOptions(reg0?.id)}</select>`)}
      ${field('ปี พ.ศ.', `<input id="y" type="number" value="${reg0 ? yearOf(reg0) : ''}">`)}
      ${field('ค้นหา (เรื่อง ถึง/จาก เลขที่)', '<input type="text" id="q">', 'grow')}
      ${isClerk() ? `<button type="button" class="btn" id="xl">${icon('excel')}ดาวน์โหลด Excel</button>` : ''}</div></div>
    <div id="l"></div>`;
  let rows = [];
  const show = () => {
    const q = $('#q').value.trim().toLowerCase();
    const list = q ? rows.filter((r) => `${r.full_no} ${dig(r.full_no)} ${r.subject} ${r.party}`.toLowerCase().includes(q)) : rows;
    $('#l').innerHTML = list.length ? table(list, { who: true, actions: isClerk() ? clerkActions : null }) : '<div class="empty">ไม่มีรายการ</div>';
  };
  const load = async () => {
    rows = await run(sb.from('sb_numbers_list').select('*')
      .eq('register_id', +$('#r').value).eq('year', +$('#y').value).eq('is_test', isTest()).order('seq'));
    show();
  };
  $('#r').onchange = load; $('#y').onchange = load; $('#q').oninput = show;
  if ($('#xl')) $('#xl').onclick = () => exportXlsx(regName(+$('#r').value), $('#y').value, rows);
  bindActions($('#l'), load);
  load();
}
const clerkActions = (r) => (r.status === 'spare' ? `<button type="button" class="btn btn-sm" data-a="void" data-id="${r.id}">ปิดไม่ใช้</button>` : ownActions(r));

function exportXlsx(name, year, rows) {
  const data = [['เลขที่', 'เรื่อง', 'ถึง/จาก', 'วันที่หนังสือ', 'สถานะ', 'ชั้นความลับ', 'ไฟล์', 'ผู้ออก', 'เหตุผลย้อนหลัง', 'เหตุผลยกเลิก']]
    .concat(rows.map((r) => {   // หนังสือลับ: ไม่ใส่เรื่อง ถึง/จาก และเหตุผลลงไฟล์ Excel (ดูได้ในระบบเท่านั้น)
      const h = r.secrecy && r.secrecy !== 'normal';
      return [dig(r.full_no), h ? 'หนังสือลับ' : r.subject, h ? '' : r.party, thDate(r.doc_date), STATUS[r.status], SECRECY[r.secrecy] ?? '', r.files || '', r.profiles?.full_name ?? '', h ? '' : r.reason, h ? '' : r.cancel_reason];
    }));
  const ws = XLSX.utils.aoa_to_sheet(data);
  ws['!cols'] = [18, 40, 24, 14, 12, 12, 6, 22, 24, 24].map((w) => ({ wch: w }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'ทะเบียน');
  XLSX.writeFile(wb, `ทะเบียน${name} ${year}${isTest() ? ' (ทดสอบ)' : ''}.xlsx`);
}

// ---------- ส่วนที่ 2 หนังสือรับ · ส่งถึงครู · รับทราบ ----------
const URGENCY = { normal: 'ปกติ', urgent: 'ด่วน', very_urgent: 'ด่วนมาก', most_urgent: 'ด่วนที่สุด' };
const urgOptions = (sel = 'normal') => Object.entries(URGENCY)
  .map(([k, t]) => `<option value="${k}" ${k === sel ? 'selected' : ''}>${t}</option>`).join('');
const urgChip = (u) => (u && u !== 'normal' ? `<span class="chip chip-bad">${URGENCY[u]}</span>` : '');
const dueChip = (d, done = false) => (!d ? '' : !done && d < today()
  ? `<span class="chip chip-bad">เลยกำหนด ${thDate(d)}</span>` : `<span class="chip chip-warn">กำหนด ${thDate(d)}</span>`);
const one = (x) => (Array.isArray(x) ? x[0] : x) ?? null;   // ความสัมพันธ์ 1 ต่อ 1 อาจมาเป็นอาร์เรย์
const incomingRegs = () => S.registers.filter((r) => r.active && r.incoming);
const thTime = (t) => (t ? `${thDate(new Date(new Date(t).getTime() + 7 * 3600e3).toISOString().slice(0, 10))} ${dig(new Date(t).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bangkok' }))}` : '');
let staffCache = null;
const staffList = async () => (staffCache ??= await run(sb.from('profiles').select('id, full_name').in('role', ['teacher', 'admin']).order('full_name')));

// รายละเอียดหนังสือรับแบบการ์ด (ใช้ทั้งสองหน้า)
function inCard(n, b, { top = '', foot = '', done = false } = {}) {
  return `<div class="rem-card in-card ${b?.urgency && b.urgency !== 'normal' && !done ? 'is-urgent' : ''}">
    <div class="in-top">${top}<b class="no">${esc(dig(n.full_no))}</b>${n.is_test ? testChip : ''}${urgChip(b?.urgency)}${secChip(n.secrecy)}${dueChip(b?.due_date, done)}${n.status === 'cancelled' ? badge('cancelled') : ''}</div>
    <h3>${esc(n.subject)}</h3>
    <dl>${n.party ? `<dt>จาก</dt><dd>${esc(n.party)}</dd>` : ''}
      ${b?.ref_no ? `<dt>ที่</dt><dd>${esc(dig(b.ref_no))}</dd>` : ''}
      ${n.doc_date ? `<dt>ลงวันที่</dt><dd>${thDate(n.doc_date)}</dd>` : ''}
      ${b?.clerk_note ? `<dt>ธุรการเสนอ</dt><dd>${esc(b.clerk_note)}</dd>` : ''}</dl>
    ${b?.order_text ? `<div class="order"><small>เกษียณ ${esc(b.boss?.full_name ?? 'ผอ.')} ${b.ordered_at ? '· ' + thTime(b.ordered_at) : ''}</small>${esc(b.order_text)}</div>` : ''}
    ${foot ? `<div class="acts in-foot">${foot}</div>` : ''}</div>`;
}

// ---------- หนังสือถึงฉัน (ทุกคน) ----------
async function pageInbox() {
  const m = $('#main');
  let tab = 'wait', rows = [];
  m.innerHTML = `${head('หนังสือถึงฉัน', 'หนังสือที่ธุรการหรือ ผอ. ส่งถึงคุณ · เปิดไฟล์อ่านแล้วกดรับทราบ')}
    <div class="tabs" id="it"><button type="button" data-t="wait" class="on">รอรับทราบ</button><button type="button" data-t="done">รับทราบแล้ว</button></div>
    <div id="l" class="stack"><div class="muted">กำลังโหลด…</div></div>`;
  const show = () => {
    const list = rows.filter((r) => (tab === 'wait' ? !r.ack_at && r.n.status === 'used' : r.ack_at || r.n.status !== 'used'));
    $('#l').innerHTML = list.length ? list.map((r) => inCard(r.n, r.b, {
      done: !!r.ack_at,
      top: r.read_at ? '' : '<span class="chip chip-info">ใหม่</span>',
      foot: `<small class="muted grow">ส่งโดย ${esc(r.by?.full_name ?? '')} · ${thTime(r.sent_at)}${r.ack_at ? ` · รับทราบ ${thTime(r.ack_at)}` : ''}</small>
        ${fileBtn(r.n)}
        ${!r.ack_at && r.n.status === 'used' ? `<button type="button" class="btn btn-sm btn-primary" data-a="ack" data-id="${r.n.id}">รับทราบ</button>` : ''}`,
    })).join('') : `<div class="empty">${tab === 'wait' ? 'ไม่มีหนังสือรอรับทราบ' : 'ยังไม่มีรายการ'}</div>`;
  };
  const load = async () => {
    const data = await run(sb.from('sb_recipients')
      .select('*, by:sent_by(full_name), n:sb_numbers(*, b:sb_inbox(*, boss:ordered_by(full_name)))')
      .eq('user_id', S.user.id).order('sent_at', { ascending: false }).limit(300));
    rows = data.map((r) => ({ ...r, n: one(r.n) })).filter((r) => r.n && r.n.is_test === isTest())
      .map((r) => ({ ...r, b: one(r.n.b) }));
    show();
    // เห็นในรายการแล้ว = เปิดอ่าน
    const unread = rows.filter((r) => !r.read_at);
    if (unread.length) Promise.all(unread.map((r) => sb.rpc('sb_read', { p_id: r.n.id }))).then(() => unread.forEach((r) => { r.read_at = new Date().toISOString(); }));
  };
  $('#it').onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return;
    tab = b.dataset.t; $('#it').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); show();
  };
  $('#l').onclick = async (e) => {
    const b = e.target.closest('button[data-a]'); if (!b) return;
    const id = +b.dataset.id;
    if (b.dataset.a === 'files') return filesDialog(id, load);
    if (b.dataset.a === 'ack') {
      b.disabled = true;
      try { await run(sb.rpc('sb_ack', { p_id: id })); toast('รับทราบแล้ว'); refreshCounts(); load(); }
      catch { b.disabled = false; }
    }
  };
  load();
}

// ---------- หนังสือรับ (ธุรการ · ผอ.) ----------
const STATE = { new: 'ลงรับแล้ว', director: 'รอ ผอ.', sent: 'ส่งแล้ว' };
async function pageReceive() {
  const m = $('#main');
  const clerk = isClerk(), boss = isDirector() || isAdmin();
  let tab = clerk ? 'new' : 'director', rows = [];
  const regs = incomingRegs();
  m.innerHTML = `${head('หนังสือรับ', clerk ? 'ลงรับหนังสือ เสนอ ผอ. และส่งถึงครู' : 'หนังสือที่ธุรการเสนอ · เกษียณและส่งถึงครู')}
    ${clerk ? `<div class="card"><h2 class="card-title">${icon('receive')}ลงรับหนังสือ</h2>
      ${regs.length ? `<form id="rf" class="stack">
        ${regs.length > 1 ? field('ทะเบียนรับ', `<select name="reg">${regs.map((r) => `<option value="${r.id}">${esc(r.name)}</option>`).join('')}</select>`) : ''}
        ${field('เรื่อง', '<input type="text" name="subject" required>')}
        <div class="row">${field('จาก (หน่วยงานต้นทาง)', '<input type="text" name="party" required>', 'grow')}
          ${field('ที่ (เลขที่หนังสือต้นทาง)', '<input type="text" name="ref_no" placeholder="เช่น ศธ ๐๔๐๙๙/ว๑๒๓">', 'grow')}</div>
        <div class="row">${field('ลงวันที่', `<input type="date" name="day" max="${today()}">`, 'grow')}
          ${field('ความเร่งด่วน', `<select name="urgency">${urgOptions()}</select>`, 'grow')}
          ${field('กำหนดส่ง/ดำเนินการ (ถ้ามี)', '<input type="date" name="due">', 'grow')}
          ${field('ชั้นความลับ', `<select name="secrecy">${secOptions()}</select>`, 'grow')}</div>
        ${field('แนบไฟล์ (PDF รูป Word ไม่เกิน 100 MB ต่อไฟล์)', `<input type="file" name="files" multiple accept="${ACCEPT}">`)}
        <div><button class="btn btn-primary" type="submit" id="rgo">${icon('receive')}ลงรับ</button></div></form>
        <div id="rout" class="stack"></div>`
        : `<div class="locked">${icon('lock')}ยังไม่ได้ตั้งทะเบียนรับ · ผู้ดูแลติ๊กช่อง "รับ" ของทะเบียนที่ใช้ลงรับในหน้าตั้งค่า</div>`}</div>` : ''}
    <div class="row">
      <div class="tabs grow" id="st">${Object.entries(STATE).map(([k, t]) => `<button type="button" data-t="${k}" class="${k === tab ? 'on' : ''}">${t} <span class="cnt" data-c="${k}"></span></button>`).join('')}</div>
      ${field('ค้นหา', '<input type="text" id="q">', 'grow')}</div>
    <div id="l" class="stack"><div class="muted">กำลังโหลด…</div></div>`;

  const acts = (n, b) => {
    const a = [fileBtn(n)];
    if (b.state !== 'sent' && clerk) a.push(`<button type="button" class="btn btn-sm" data-a="edit" data-id="${n.id}">แก้</button>`);
    if (b.state === 'new' && clerk) a.push(`<button type="button" class="btn btn-sm" data-a="director" data-id="${n.id}">เสนอ ผอ.</button>`);
    if (b.state !== 'sent' && clerk) a.push(`<button type="button" class="btn btn-sm btn-danger" data-a="cancel" data-id="${n.id}">ยกเลิก</button>`);
    if (b.state === 'sent') a.push(`<button type="button" class="btn btn-sm" data-a="who" data-id="${n.id}">ผู้รับ ${dig(n.rc.filter((x) => x.ack_at).length)}/${dig(n.rc.length)}</button>`);
    const sendText = b.state === 'sent' ? 'ส่งเพิ่ม' : boss && b.state === 'director' ? 'เกษียณ/ส่ง' : 'ส่งถึงครู';
    a.push(`<button type="button" class="btn btn-sm ${b.state === 'sent' ? '' : 'btn-primary'}" data-a="send" data-id="${n.id}">${sendText}</button>`);
    return a.join('');
  };
  const show = () => {
    const q = $('#q').value.trim().toLowerCase();
    const list = rows.filter((n) => n.b.state === tab && (!q || `${n.full_no} ${dig(n.full_no)} ${n.subject} ${n.party} ${n.b.ref_no}`.toLowerCase().includes(q)));
    m.querySelectorAll('.cnt').forEach((s) => { const c = rows.filter((n) => n.b.state === s.dataset.c).length; s.textContent = c && s.dataset.c !== 'sent' ? `(${dig(c)})` : ''; });
    $('#l').innerHTML = list.length ? list.map((n) => inCard(n, n.b, {
      done: n.b.state === 'sent' && n.rc.length && n.rc.every((x) => x.ack_at),
      foot: `<small class="muted grow">ลงรับ ${thTime(n.issued_at)}${n.b.sent_at ? ` · ส่ง ${thTime(n.b.sent_at)}` : ''}</small>${acts(n, n.b)}`,
    })).join('') : '<div class="empty">ไม่มีรายการ</div>';
  };
  const load = async () => {
    const data = await run(sb.from('sb_numbers')
      .select('*, b:sb_inbox!inner(*, boss:ordered_by(full_name)), rc:sb_recipients(user_id, read_at, ack_at, u:user_id(full_name))')
      .eq('is_test', isTest()).eq('status', 'used').order('issued_at', { ascending: false }).limit(300));
    rows = data.map((n) => ({ ...n, b: one(n.b), rc: n.rc ?? [] })).filter((n) => n.b);
    show();
  };
  const find = (id) => rows.find((n) => n.id === id);

  $('#st').onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return;
    tab = b.dataset.t; $('#st').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); show();
  };
  $('#q').oninput = show;
  $('#l').onclick = async (e) => {
    const btn = e.target.closest('button[data-a]'); if (!btn) return;
    const id = +btn.dataset.id, n = find(id), a = btn.dataset.a;
    try {
      if (a === 'files') return filesDialog(id, load);
      if (a === 'cancel') {
        const reason = await ask('ยกเลิกเลขรับ', 'เหตุผลที่ยกเลิก (เลขนี้จะไม่ถูกนำกลับมาใช้)'); if (!reason) return;
        await run(sb.rpc('sb_cancel', { p_id: id, p_reason: reason })); toast('ยกเลิกแล้ว');
      } else if (a === 'edit') {
        const f = await modal(`แก้หนังสือรับ ${dig(n.full_no)}`, `
          <label>เรื่อง<input type="text" name="subject" value="${esc(n.subject)}" required></label>
          <label>จาก<input type="text" name="party" value="${esc(n.party)}"></label>
          <label>ที่<input type="text" name="ref_no" value="${esc(n.b.ref_no)}"></label>
          <label>ลงวันที่<input type="date" name="day" value="${n.doc_date ?? ''}"></label>
          <label>ความเร่งด่วน<select name="urgency">${urgOptions(n.b.urgency)}</select></label>
          <label>กำหนดส่ง/ดำเนินการ<input type="date" name="due" value="${n.b.due_date ?? ''}"></label>`);
        if (!f) return;
        await run(sb.rpc('sb_fill', { p_id: id, p_subject: f.subject, p_party: f.party, p_doc_date: f.day || null }));
        await run(sb.rpc('sb_receive_edit', { p_id: id, p_ref_no: f.ref_no, p_urgency: f.urgency, p_due: f.due || null }));
        toast('บันทึกแล้ว');
      } else if (a === 'director') {
        const f = await modal(`เสนอ ผอ. · ${dig(n.full_no)}`, `<p class="muted">${esc(n.subject)}</p>
          <label>ธุรการเสนอ (ไม่บังคับ)<textarea name="note" placeholder="เช่น เห็นควรมอบงานวิชาการดำเนินการ">${esc(n.b.clerk_note)}</textarea></label>`, { okText: 'เสนอ ผอ.' });
        if (!f) return;
        await run(sb.rpc('sb_to_director', { p_id: id, p_note: f.note })); toast('เสนอ ผอ. แล้ว');
      } else if (a === 'send') {
        if (!(await sendDialog(n, boss))) return;
      } else if (a === 'who') {
        return whoDialog(n, load);
      }
      refreshCounts(); load();
    } catch { /* run แจ้งข้อผิดพลาดแล้ว */ }
  };

  const rf = $('#rf');
  if (rf) rf.onsubmit = async (e) => {
    e.preventDefault();
    const files = [...rf.files.files];
    const bad = checkFiles(files); if (bad) return toast(bad, true);
    const btn = $('#rgo'); btn.disabled = true;
    try {
      const row = await run(sb.rpc('sb_receive', { p_subject: rf.subject.value.trim(), p_from: rf.party.value.trim(), p_ref_no: rf.ref_no.value,
        p_doc_date: rf.day.value || null, p_urgency: rf.urgency.value, p_due: rf.due.value || null, p_secrecy: rf.secrecy.value,
        p_register: rf.reg ? +rf.reg.value : null }));
      $('#rout').innerHTML = `<div class="result"><div class="muted">เลขรับ ${row.is_test ? testChip : ''}</div><div class="no">${esc(dig(row.full_no))}</div>
        <div class="muted">${esc(row.subject)}</div><div id="rup" class="stack up-box"></div></div>`;
      rf.reset();
      if (files.length) {
        const ok = await uploadMany(row.id, files, $('#rup'));
        if (ok < files.length) $('#rup').insertAdjacentHTML('beforeend', '<p class="muted">ลงรับแล้ว · แนบไฟล์ที่ไม่สำเร็จใหม่ได้ที่ปุ่มไฟล์</p>');
      }
      tab = 'new'; $('#st').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x.dataset.t === tab));
      refreshCounts(); load();
    } catch { /* run แจ้งแล้ว */ } finally { btn.disabled = false; }
  };
  load();
}
// เลือกผู้รับ (+ ข้อความเกษียณเมื่อเป็น ผอ./ผู้ดูแล) · คืน true ถ้าส่งแล้ว
async function sendDialog(n, boss) {
  const staff = await staffList();
  const sent = new Set(n.rc.map((x) => x.user_id));
  const left = staff.filter((p) => !sent.has(p.id));
  const p = modal(`${n.b.state === 'sent' ? 'ส่งเพิ่ม' : boss ? 'เกษียณและส่ง' : 'ส่งถึงครู'} · ${dig(n.full_no)}`, `
    <p class="muted">${esc(n.subject)}</p>
    ${n.b.clerk_note ? `<div class="notice">ธุรการเสนอ: ${esc(n.b.clerk_note)}</div>` : ''}
    ${boss ? `<label>ข้อความเกษียณ/สั่งการ${n.b.state === 'sent' ? ' (แก้ได้ · ผู้รับเดิมเห็นข้อความใหม่)' : ''}<textarea name="order" placeholder="เช่น ทราบ มอบ ... ดำเนินการ">${esc(n.b.order_text)}</textarea></label>` : ''}
    ${sent.size ? `<div class="muted">ส่งแล้ว ${dig(sent.size)} คน: ${esc(n.rc.map((x) => x.u?.full_name ?? '').join(', '))}</div>` : ''}
    ${left.length ? `<label class="chk-line"><input type="checkbox" data-all> <b>เลือกทุกคน (${dig(left.length)})</b></label>
      <div class="people">${left.map((s) => `<label class="chk-line"><input type="checkbox" name="p_${s.id}"> ${esc(s.full_name)}</label>`).join('')}</div>`
      : '<div class="muted">ส่งครบทุกคนแล้ว</div>'}`, { okText: 'ส่ง' });
  const wrap = [...document.querySelectorAll('.modal-wrap')].pop();
  const all = $('[data-all]', wrap);
  if (all) all.onchange = () => wrap.querySelectorAll('.people input').forEach((c) => { c.checked = all.checked; });
  const f = await p;
  if (!f) return false;
  const ids = Object.keys(f).filter((k) => k.startsWith('p_')).map((k) => k.slice(2));
  const order = boss && f.order.trim() !== (n.b.order_text ?? '') ? f.order : null;
  if (!ids.length && order === null) { toast(n.b.state === 'sent' ? 'ยังไม่ได้เลือกผู้รับใหม่' : 'กรุณาเลือกผู้รับอย่างน้อย 1 คน', true); return false; }
  await run(sb.rpc('sb_send', { p_id: n.id, p_people: ids, p_order: order }));
  toast(ids.length ? `ส่งแล้ว ${ids.length} คน` : 'บันทึกเกษียณแล้ว');
  return true;
}
// สถานะผู้รับ: เปิดอ่าน · รับทราบ · ถอนคนที่ส่งผิด
function whoDialog(n, reload) {
  let changed = false;
  const draw = () => {
    const rc = [...n.rc].sort((a, b) => (!!a.ack_at - !!b.ack_at) || (a.u?.full_name ?? '').localeCompare(b.u?.full_name ?? '', 'th'));
    return `<div class="muted">${esc(n.subject)} · รับทราบ ${dig(rc.filter((x) => x.ack_at).length)} จาก ${dig(rc.length)} คน</div>
      <ul class="file-list">${rc.map((x) => `<li><span>${esc(x.u?.full_name ?? '')}</span><span class="acts">
        ${x.ack_at ? `<span class="chip chip-ok">รับทราบ ${thTime(x.ack_at)}</span>` : x.read_at ? '<span class="chip chip-info">เปิดแล้ว</span>' : '<span class="chip">ยังไม่เปิด</span>'}
        ${!x.ack_at ? `<button type="button" class="btn btn-sm btn-danger" data-un="${x.user_id}">ถอน</button>` : ''}</span></li>`).join('')}</ul>`;
  };
  const p = panel(`ผู้รับ · ${esc(dig(n.full_no))}`, draw(), () => { if (changed) { refreshCounts(); reload(); } });
  const body = $('.modal-body', p.el);
  body.onclick = async (e) => {
    const b = e.target.closest('[data-un]'); if (!b) return;
    const who = n.rc.find((x) => x.user_id === b.dataset.un);
    if (!(await modal('ถอนผู้รับ', `<p>ถอนหนังสือนี้ออกจาก <b>${esc(who?.u?.full_name ?? '')}</b> ?</p>`, { okText: 'ถอน' }))) return;
    try {
      await run(sb.rpc('sb_unsend', { p_id: n.id, p_user: b.dataset.un }));
      n.rc = n.rc.filter((x) => x !== who); changed = true; body.innerHTML = draw(); toast('ถอนแล้ว');
    } catch { /* run แจ้งแล้ว */ }
  };
}

// ---------- จัดการ (ธุรการ) ----------
async function pageManage() {
  const m = $('#main');
  m.innerHTML = `${head('จัดการ', 'งานของธุรการ: เลขจองค้าง และเลขสำรองว่าง')}
    <div class="card"><h2 class="card-title">${icon('period')}เลขจองค้างเกิน 7 วัน</h2><div id="old" class="muted">กำลังโหลด…</div></div>
    <div class="card"><h2 class="card-title">${icon('backdate')}เลขสำรองว่าง</h2><div id="sp" class="muted">กำลังโหลด…</div></div>`;
  const load = async () => {
    const cut = new Date(Date.now() + 7 * 3600e3 - 7 * 864e5).toISOString().slice(0, 10);
    const [old, sp] = await Promise.all([
      run(sb.from('sb_numbers_list').select('*').eq('status', 'reserved').eq('is_test', isTest()).lte('issue_day', cut).order('issue_day')),
      run(sb.from('sb_numbers_list').select('*').eq('status', 'spare').eq('is_test', isTest()).order('spare_for', { ascending: false }).order('seq').limit(100)),
    ]);
    $('#old').innerHTML = old.length ? table(old.map((r) => ({ ...r, subject: `${regName(r.register_id)} · ${r.subject}` })), { who: true, actions: ownActions }) : '<div class="empty">ไม่มี</div>';
    $('#sp').innerHTML = sp.length ? table(sp.map((r) => ({ ...r, subject: regName(r.register_id) })), { actions: clerkActions }) : '<div class="empty">ไม่มี</div>';
  };
  bindActions($('#old'), load); bindActions($('#sp'), load);
  load();
}

// ---------- ตั้งค่า (ผู้ดูแล) ----------
async function pageSettings() {
  const m = $('#main'), st = S.settings;
  const staff = await run(sb.from('profiles').select('id, full_name, role').in('role', ['teacher', 'admin']).order('full_name'));
  const roles = await run(sb.from('sb_roles').select('*'));
  const rules = await run(sb.from('sb_secrecy_rules').select('*'));
  const RULE_COLS = [['everyone', 'ครูทุกคน'], ['issuer', 'ผู้ออกเลข'], ['clerk', 'ธุรการ'], ['director', 'ผอ.'], ['admin', 'ผู้ดูแล'], ['named', 'คนที่มีชื่อ']];
  const has = (u, r) => roles.some((x) => x.user_id === u && x.role === r);
  m.innerHTML = `${head('ตั้งค่า', 'ข้อมูลสถานศึกษา ทะเบียน รูปแบบเลข บทบาท และโหมดการใช้งาน')}
    <div class="card"><h2 class="card-title">${icon('school')}ข้อมูลสถานศึกษา</h2><form id="sf" class="stack">
      ${field('ชื่อโรงเรียน', `<input type="text" name="school_name" value="${esc(st.school_name)}">`)}
      ${field('รหัสหนังสือ (ใช้แทนคำว่า {รหัส})', `<input type="text" name="doc_code" value="${esc(st.doc_code)}">`)}
      <label class="field chk-line"><input type="checkbox" name="thai_digits" ${st.thai_digits ? 'checked' : ''}> แสดงเลขไทย</label>
      <div><button class="btn btn-primary" type="submit">บันทึก</button></div></form></div>
    <div class="card"><h2 class="card-title">${icon('book')}ทะเบียนและรูปแบบเลข</h2>
      <p class="muted">คำแทนที่: {รหัส} {เลข} {ปี} · จำนวนหลัก 0 = ไม่เติม 0 · วันเริ่มปี รูปแบบ เดือน-วัน เช่น 01-01 · ติ๊ก "รับ" = ทะเบียนรับ (ลงรับที่หน้าหนังสือรับ ไม่แสดงในหน้าออกเลข) · แก้แล้วมีผลกับเลขที่ออกหลังจากนี้</p>
      <div class="tbl-wrap"><table class="tbl" id="rt"><thead><tr><th>ลำดับ</th><th>ชื่อ</th><th>รูปแบบ</th><th>หลัก</th><th>เริ่มปี</th><th>สำรอง/วัน</th><th title="ทะเบียนรับ: ลงรับได้เฉพาะธุรการที่หน้าหนังสือรับ">รับ</th><th>เปิด</th></tr></thead><tbody>
      ${S.registers.map((r) => `<tr data-id="${r.id}"><td><input name="sort" type="number" value="${r.sort}" style="width:60px"></td>
        <td><input type="text" name="name" value="${esc(r.name)}"></td><td><input type="text" name="format" value="${esc(r.format)}"></td>
        <td><input name="digits" type="number" min="0" max="6" value="${r.digits}" style="width:60px"></td>
        <td><input type="text" name="year_start_md" value="${r.year_start_md}" style="width:80px"></td>
        <td><input name="reserve_per_day" type="number" min="0" max="10" value="${r.reserve_per_day}" style="width:60px"></td>
        <td><input name="incoming" type="checkbox" ${r.incoming ? 'checked' : ''}></td>
        <td><input name="active" type="checkbox" ${r.active ? 'checked' : ''}></td></tr>`).join('')}</tbody></table></div>
      <div class="row"><button type="button" class="btn btn-primary" id="rs">บันทึกทะเบียน</button><button type="button" class="btn" id="ra">เพิ่มทะเบียน</button></div></div>
    <div class="card"><h2 class="card-title">${icon('students')}บทบาทบุคลากร</h2><p class="muted">ครูทุกคนออกเลขได้อยู่แล้ว · ผู้ดูแลของ WL Admin เป็นผู้ดูแลระบบนี้ด้วย</p>
      <div class="tbl-wrap"><table class="tbl" id="pt"><thead><tr><th>ชื่อ</th><th>ธุรการ</th><th>ผอ./รักษาการ</th><th>ผู้ดูแล</th></tr></thead><tbody>
      ${staff.map((p) => `<tr data-u="${p.id}"><td>${esc(p.full_name)}</td>${['clerk', 'director', 'admin'].map((r) => `<td><input type="checkbox" data-r="${r}" ${has(p.id, r) ? 'checked' : ''}></td>`).join('')}</tr>`).join('')}
      </tbody></table></div></div>
    <div class="card"><h2 class="card-title">${icon('lock')}สิทธิ์เปิดไฟล์ตามชั้นความลับ</h2>
      <p class="muted">ทุกคนเห็นเลขและเรื่องของหนังสือลับ แต่เปิดไฟล์ได้เฉพาะคนที่ติ๊กไว้ · "คนที่มีชื่อ" ธุรการติ๊กชื่อได้ที่ปุ่มไฟล์ของแต่ละเลข</p>
      <div class="tbl-wrap"><table class="tbl" id="sr"><thead><tr><th>ชั้นความลับ</th>${RULE_COLS.map(([, t]) => `<th>${t}</th>`).join('')}</tr></thead><tbody>
      ${Object.entries(SECRECY).map(([k, t]) => { const r = rules.find((x) => x.secrecy === k) || {};
        return `<tr data-s="${k}"><td>${t}</td>${RULE_COLS.map(([c]) => `<td><input type="checkbox" data-c="${c}" ${r[c] ? 'checked' : ''}></td>`).join('')}</tr>`; }).join('')}
      </tbody></table></div></div>
    <div class="card"><h2 class="card-title">${icon('lock')}โหมดการใช้งาน</h2>
      <p>ตอนนี้: <b>${isTest() ? 'ทดสอบ' : 'ใช้จริง'}</b>${st.live_since ? ` (เริ่มใช้จริง ${thDate(st.live_since.slice(0, 10))})` : ''}</p>
      ${isTest() ? '<p class="muted">กดแล้วเลขทดสอบจะถูกซ่อน และเลขจริงทุกทะเบียนเริ่มจาก ๑</p><div><button type="button" class="btn btn-primary" id="live">เริ่มใช้จริง</button></div>'
        : '<div><button type="button" class="btn" id="totest">กลับไปโหมดทดสอบ</button></div>'}</div>`;

  $('#sf').onsubmit = async (e) => {
    e.preventDefault(); const f = e.target;
    await run(sb.from('sb_settings').update({ school_name: f.school_name.value.trim(), doc_code: f.doc_code.value.trim(), thai_digits: f.thai_digits.checked, updated_at: new Date().toISOString() }).eq('id', 1));
    await loadBase(); toast('บันทึกแล้ว'); render();
  };
  $('#rs').onclick = async () => {
    for (const tr of $('#rt').querySelectorAll('tbody tr')) {
      const v = (n) => tr.querySelector(`[name=${n}]`);
      if (!/^[01]\d-[0-3]\d$/.test(v('year_start_md').value)) return toast('วันเริ่มปีต้องเป็น เดือน-วัน เช่น 01-01', true);
      await run(sb.from('sb_registers').update({ sort: +v('sort').value, name: v('name').value.trim(), format: v('format').value.trim(),
        digits: +v('digits').value, year_start_md: v('year_start_md').value, reserve_per_day: +v('reserve_per_day').value, incoming: v('incoming').checked, active: v('active').checked }).eq('id', +tr.dataset.id));
    }
    await loadBase(); toast('บันทึกทะเบียนแล้ว'); render();
  };
  $('#ra').onclick = async () => {
    const name = await ask('เพิ่มทะเบียน', 'ชื่อทะเบียน'); if (!name) return;
    await run(sb.from('sb_registers').insert({ name, sort: S.registers.length + 1 }));
    await loadBase(); render();
  };
  $('#pt').onchange = async (e) => {
    const c = e.target, u = c.closest('tr').dataset.u, role = c.dataset.r;
    if (c.checked) await run(sb.from('sb_roles').insert({ user_id: u, role }));
    else await run(sb.from('sb_roles').delete().eq('user_id', u).eq('role', role));
    toast('บันทึกแล้ว');
  };
  $('#sr').onchange = async (e) => {
    const c = e.target;
    await run(sb.from('sb_secrecy_rules').update({ [c.dataset.c]: c.checked }).eq('secrecy', c.closest('tr').dataset.s));
    toast('บันทึกแล้ว');
  };
  const setMode = async (mode, msg) => {
    if ((await ask(msg, 'พิมพ์คำว่า ยืนยัน')) !== 'ยืนยัน') return;
    await run(sb.from('sb_settings').update({ mode, live_since: mode === 'live' ? new Date().toISOString() : st.live_since }).eq('id', 1));
    await loadBase(); toast('เปลี่ยนโหมดแล้ว'); render();
  };
  if ($('#live')) $('#live').onclick = () => setMode('live', 'เริ่มใช้จริง');
  if ($('#totest')) $('#totest').onclick = () => setMode('test', 'กลับไปโหมดทดสอบ');
}

sb.auth.onAuthStateChange((e) => { if (e === 'SIGNED_OUT') location.reload(); });
boot();
