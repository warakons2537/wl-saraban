// WL Saraban · ส่วนที่ 1 ออกเลข + 1.1 แนบไฟล์/ชั้นความลับ
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';
import { icon } from './icons.js';
import { mountNav, labelHtml } from './navbar.js';

const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
const $ = (s, el = document) => el.querySelector(s);
const app = $('#app');
const S = { user: null, profile: null, roles: [], settings: null, registers: [], page: 'issue', day: '', month: '' };
const VERSION = '2569.12.31-1';
const LIVE_FROM = '2027-01-01';   // เปิดใช้จริงก่อนวันนี้ไม่ได้ (เลขแรกจะเป็นของปี ๒๕๖๙)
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

// ---------- ปฏิทิน: สีประจำวัน ----------
const DAY_NAME = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'], DAY_SHORT = ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส'];
const DAY_COLOR = ['#f49a90', '#ffd95a', '#f7adc8', '#93d5a3', '#ffb876', '#8fcdf3', '#c8adec'];
const MONTH = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
const dow = (d) => new Date(d + 'T00:00:00Z').getUTCDay();
const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const monthName = (ym) => `${MONTH[+ym.slice(5, 7) - 1]} ${dig(+ym.slice(0, 4) + 543)}`;
const addMonth = (ym, n) => { const t = +ym.slice(0, 4) * 12 + +ym.slice(5, 7) - 1 + n; return `${Math.floor(t / 12)}-${String(t % 12 + 1).padStart(2, '0')}`; };
const paintDay = (d) => document.documentElement.style.setProperty('--day', DAY_COLOR[dow(d)]);
// วันที่ใช้วางเอกสารบนปฏิทิน: หนังสือรับ = วันที่รับเข้า · ทะเบียนอื่น = วันที่ของหนังสือ
const isIncoming = (id) => !!S.registers.find((r) => r.id === id)?.incoming;
const dayOf = (r) => (isIncoming(r.register_id) ? r.issue_day : r.doc_date);
// ฐานข้อมูลส่งครั้งละไม่เกิน 1,000 แถว: ดึงต่อจนครบ (make คืนคำสั่งใหม่ทุกครั้ง)
async function allRows(make) {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const part = await run(make().range(from, from + 999));
    out.push(...part);
    if (part.length < 1000) return out;
  }
}
const arabic = (s) => String(s ?? '').replace(/[๐-๙]/g, (d) => TH.indexOf(d));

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
// แผงด้านข้าง (คอม = ชิดขวา · มือถือ = เต็มจอ) · คืน { el, close } · ระหว่างส่งไฟล์ (el.busy) ปิดไม่ได้
function panel(title, html, onClose) {
  const wrap = document.createElement('div');
  wrap.className = 'modal-wrap drawer-wrap';
  wrap.innerHTML = `<div class="modal drawer" role="dialog" aria-modal="true" aria-label="${esc(title)}"><header class="drawer-head"><h3>${esc(title)}</h3>
    <button type="button" class="x" data-x aria-label="ปิด">${icon('close')}</button></header><div class="modal-body">${html}</div></div>`;
  document.body.appendChild(wrap);
  const back = document.activeElement;
  const close = () => {
    if (wrap.busy) return toast('กำลังส่งไฟล์ รอให้เสร็จก่อนปิด', true);
    document.removeEventListener('keydown', key); wrap.remove(); back?.focus?.(); onClose?.();
  };
  const key = (e) => { if (e.key === 'Escape' && !document.querySelector('.viewer') && wrap === [...document.querySelectorAll('.modal-wrap')].pop()) close(); };
  document.addEventListener('keydown', key);
  $('[data-x]', wrap).onclick = close;
  wrap.addEventListener('click', (e) => { if (e.target === wrap) close(); });
  setTimeout(() => $('[data-x]', wrap)?.focus(), 30);
  return { el: wrap, close };
}
// หน้าเอกสารของเลขหนึ่ง: เลข คัดลอก ไฟล์ รายละเอียด แก้ ยกเลิก ชั้นความลับ
// fresh = เพิ่งออกเลข · upload = ไฟล์ที่เลือกไว้ตอนออกเลข
async function detail(id, reload, { fresh = false, upload = [] } = {}) {
  let changed = false;
  const p = panel('เอกสาร', '<div class="muted">กำลังโหลด…</div>', () => { if (changed) reload?.(); });
  const body = $('.modal-body', p.el);
  const send = async (files) => {
    p.el.busy = true;
    try { const ok = await uploadMany(id, files, $('#ap', body)); if (ok) changed = true; return ok; }
    finally { p.el.busy = false; }
  };
  const draw = async () => {
    const [r, files] = await Promise.all([
      run(sb.from('sb_numbers_list').select('*').eq('id', id).single()),
      run(sb.from('sb_files').select('*, profiles:uploaded_by(full_name)').eq('number_id', id).order('at')),
    ]);
    const live = ['used', 'reserved'].includes(r.status), own = r.issued_by === S.user.id || isClerk();
    const canAttach = own && live, locked = r.files > files.length, spare = r.status.startsWith('spare');
    $('h3', p.el).textContent = regName(r.register_id);
    const row = (t, v) => (v ? `<div><dt>${t}</dt><dd>${v}</dd></div>` : '');
    body.innerHTML = `
      ${fresh ? `<p class="ok-line">${icon('manage')}${r.status === 'reserved' ? 'จองเลขแล้ว' : 'ออกเลขแล้ว'}</p>` : ''}
      <div class="doc-no"><b>${esc(dig(r.full_no))}</b> ${r.is_test ? testChip : ''}${secChip(r.secrecy)}</div>
      ${spare ? '' : `<p class="doc-subject">${esc(r.subject)}</p>`}
      ${files.length ? `<ul class="file-list">${files.map((f) => `<li>
          <div class="fl-name">${icon('clip')}<span><b>${esc(f.name)}</b><small class="muted">${mb(f.size)} · ${esc(f.profiles?.full_name ?? '')} · ${thDate(f.at.slice(0, 10))}</small></span></div>
          <div class="acts"><button type="button" class="btn btn-sm btn-primary" data-open="${f.id}">${viewable(f.mime) ? 'เปิด' : 'ดาวน์โหลด'}</button>
          ${f.uploaded_by === S.user.id || isClerk() ? `<button type="button" class="btn btn-sm btn-danger" data-del="${f.id}">ลบ</button>` : ''}</div></li>`).join('')}</ul>` : ''}
      ${locked ? `<div class="locked">${icon('lock')}หนังสือ${SECRECY[r.secrecy]} มีไฟล์ ${dig(r.files)} ไฟล์ · คุณไม่มีสิทธิ์เปิด</div>` : ''}
      <div class="doc-btns">${spare ? '' : `<button type="button" class="btn" id="cp">${icon('copy')}คัดลอกเลข</button>`}
        ${canAttach ? `<label class="btn${files.length ? '' : ' btn-primary'}" for="af">${icon('clip')}แนบไฟล์</label><input type="file" multiple accept="${ACCEPT}" id="af" class="hide-file">` : ''}</div>
      ${canAttach ? '<small class="muted">แนบได้ทั้ง PDF รูป และ Word ไม่เกิน 100 MB ต่อไฟล์</small>' : ''}<div id="ap" class="stack up-box"></div>
      <dl class="doc-dl">${row('ถึง / จาก', esc(r.party))}${row('วันที่ของหนังสือ', thDate(r.doc_date))}${row('เลขสำรองของวันที่', spare ? thDate(r.spare_for) : '')}${row('ผู้ออกเลข', esc(r.profiles?.full_name ?? ''))}
        <div><dt>สถานะ</dt><dd>${badge(r.status)}</dd></div>${row('เหตุผลย้อนหลัง', esc(r.reason))}${row('เหตุผลที่ยกเลิก', esc(r.cancel_reason))}</dl>
      <div class="doc-btns">
        ${own && live && !r.masked ? `<button type="button" class="btn" id="ed">${r.status === 'reserved' ? 'กรอกรายละเอียด' : 'แก้รายละเอียด'}</button>` : ''}
        ${canSetAccess() && !spare ? `<button type="button" class="btn" id="acc">${icon('lock')}ชั้นความลับและผู้มีสิทธิ์</button>` : ''}
        ${own && live ? '<button type="button" class="btn btn-danger" id="cc">ยกเลิกเลข</button>' : ''}
        ${isClerk() && r.status === 'spare' ? '<button type="button" class="btn" id="vo">ปิดไม่ใช้เลขสำรองนี้</button>' : ''}</div>`;
    const on = (sel, fn) => { const b = $(sel, body); if (b) b.onclick = fn; };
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
    on('#cp', () => navigator.clipboard.writeText(dig(r.full_no)).then(() => toast('คัดลอกแล้ว'), () => toast('คัดลอกไม่ได้ กดค้างที่เลขเพื่อคัดลอก', true)));
    on('#ed', () => fillForm(id, () => { changed = true; draw(); }));
    on('#acc', async () => { if (await accessDialog(r)) { changed = true; draw(); } });
    on('#cc', async () => {
      const reason = await ask('ยกเลิกเลข', 'เหตุผลที่ยกเลิก (เลขนี้จะไม่ถูกนำกลับมาใช้)'); if (!reason) return;
      await run(sb.rpc('sb_cancel', { p_id: id, p_reason: reason })); toast('ยกเลิกแล้ว'); changed = true; fresh = false; draw();
    });
    on('#vo', async () => { await run(sb.rpc('sb_void_spare', { p_id: id })); toast('ปิดเลขสำรองแล้ว'); changed = true; draw(); });
    if ($('#af', body)) $('#af', body).onchange = async (e) => {
      const list = [...e.target.files]; if (!list.length) return;
      const bad = checkFiles(list); if (bad) { e.target.value = ''; return toast(bad, true); }
      const ok = await send(list);
      if (ok) toast(`แนบแล้ว ${ok} ไฟล์`);
      if (ok === list.length) draw();
    };
  };
  try { await draw(); } catch (e) { return p.close(); }
  if (upload.length) {
    const ok = await send(upload);
    if (ok === upload.length) draw();
    else $('#ap', body)?.insertAdjacentHTML('beforeend', '<p class="muted">ออกเลขแล้ว · ไฟล์ที่ไม่สำเร็จ กดแนบไฟล์อีกครั้งได้</p>');
  }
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
    <ul><li>ออกเลข จองเลข เลขสำรองย้อนหลัง</li><li>ทะเบียนรับ ส่ง คำสั่ง บันทึกข้อความ ประกาศ เกียรติบัตร</li><li>แนบไฟล์ลง Drive โรงเรียน · ชั้นความลับ</li><li>ส่งออกทะเบียนเป็น Excel</li></ul>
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
  { id: 'issue', icon: 'issue', t: 'ออกเลข' },
  { id: 'mine', icon: 'mine', t: 'เลขของฉัน' },
  { id: 'book', icon: 'book', t: 'ทะเบียน' },
  { id: 'manage', icon: 'manage', t: 'จัดการ', need: isClerk },
  { id: 'settings', icon: 'setup', t: 'ตั้งค่า', need: isAdmin },
];
const VIEWS = { issue: pageIssue, mine: pageMine, book: pageBook, manage: pageManage, settings: pageSettings };
let navCtl = null;
const allowed = () => PAGES.filter((p) => !p.need || p.need());
function render() {
  const pages = allowed();
  const labels = Object.fromEntries(pages.map((p) => [p.id, p.t]));
  const item = (p) => `<a href="#${p.id}" data-v="${p.id}">${icon(p.icon)}<span>${labelHtml(p.t)}</span></a>`;
  const name = S.profile.full_name || S.user.email || '';
  const roleText = isAdmin() ? 'ผู้ดูแลระบบ' : isClerk() ? 'ธุรการ' : 'ครู';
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
          <div class="tb-title"><b id="tb-title"></b><small${isTest() ? ' class="is-test"' : ''}>${isTest() ? 'โหมดทดสอบ' : 'ใช้งานจริง'}</small></div>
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
}
// เปลี่ยนหน้าตาม #hash
function go() {
  const ids = allowed().map((p) => p.id);
  const h = location.hash.slice(1);
  S.page = ids.includes(h) ? h : 'issue';
  app.querySelectorAll('.nav a[data-v]').forEach((a) => a.classList.toggle('on', a.dataset.v === S.page));
  navCtl?.setView(S.page); navCtl?.close();
  const t = $('#tb-title'); if (t) t.textContent = PAGES.find((p) => p.id === S.page).t;
  $('#view').dataset.v = S.page; $('#main').onclick = null;
  if (S.page !== 'issue') paintDay(today());
  VIEWS[S.page]();
}
window.addEventListener('hashchange', () => { if ($('#main')) go(); });

// ---------- หน้าออกเลข = ปฏิทิน ----------
async function pageIssue() {
  const m = $('#main');
  const now = today();
  S.day = S.day && S.day <= now ? S.day : now;
  S.month = S.day.slice(0, 7);
  const got = new Map();   // เดือน → เอกสารของเดือนนั้น
  let rows = [], showMonth = false, ticket = 0;
  const dayBtn = (d) => `<button type="button" data-day="${d}" class="${d === S.day ? 'on' : ''}" aria-pressed="${d === S.day}" aria-label="${thDate(d)}" style="--w:${DAY_COLOR[dow(d)]}" ${d > now ? 'disabled' : ''}>
    <small>${DAY_SHORT[dow(d)]}</small><b>${dig(+d.slice(8))}</b>${rows.some((r) => dayOf(r) === d) ? '<i></i>' : ''}</button>`;
  const monthHtml = () => {
    const n = new Date(Date.UTC(+S.month.slice(0, 4), +S.month.slice(5, 7), 0)).getUTCDate();
    return `<div class="mo-head"><button type="button" data-mo="-1" aria-label="เดือนก่อน">${icon('back')}</button><b>${monthName(S.month)}</b>
        <button type="button" data-mo="1" aria-label="เดือนถัดไป" ${S.month >= now.slice(0, 7) ? 'disabled' : ''}>${icon('arrow')}</button></div>
      <div class="mo-grid">${DAY_SHORT.map((w) => `<small>${w}</small>`).join('')}${'<span></span>'.repeat(dow(S.month + '-01'))}
        ${Array.from({ length: n }, (_, i) => dayBtn(`${S.month}-${String(i + 1).padStart(2, '0')}`)).join('')}</div>
      <p class="muted">จุดใต้วันที่คือวันที่มีเอกสาร</p>`;
  };
  const draw = () => {
    paintDay(S.day);
    const past = S.day < now, end = S.day > addDays(now, -7) ? now : S.day, d = +S.day.slice(8);
    const list = rows.filter((r) => dayOf(r) === S.day && !r.status.startsWith('spare'));
    m.innerHTML = `<section class="leaf"><h1>${past ? '' : 'วันนี้ '}วัน${DAY_NAME[dow(S.day)]} <b>${dig(d)}</b> <span>${monthName(S.day.slice(0, 7))}</span></h1></section>
      <div class="cal"><div class="cal-main">
        <div class="week" role="group" aria-label="เลือกวัน">${[6, 5, 4, 3, 2, 1, 0].map((x) => dayBtn(addDays(end, -x))).join('')}</div>
        <button type="button" class="mo-toggle" aria-expanded="${showMonth}">${icon('daily')}${showMonth ? 'ซ่อนปฏิทินทั้งเดือน' : 'ดูทั้งเดือน'}</button>
        <div class="month month-sm" ${showMonth ? '' : 'hidden'}>${monthHtml()}</div>
        <h2>${past ? `ขอเลขย้อนหลังของวันที่ ${dig(d)}` : 'ออกเลขใหม่'}</h2>
        <div class="types">${S.registers.filter((r) => r.active).map((r) => `<button type="button" data-reg="${r.id}">${esc(r.name)}</button>`).join('')}</div>
        <h2>${past ? `เอกสารวันที่ ${dig(d)}` : 'เอกสารวันนี้'}</h2><div id="l">${list.length ? table(list, { who: true, reg: true }) : `<div class="empty">${!got.has(S.day.slice(0, 7)) ? 'กำลังโหลด…' : past ? 'ไม่มีเอกสารของวันนั้น' : 'วันนี้ยังไม่มีเอกสาร'}</div>`}</div>
      </div><aside class="month month-lg">${monthHtml()}</aside></div>`;
    bindActions($('#l'), refresh);
  };
  // โหลดเดือนที่ปฏิทินแสดง และเดือนของแถบ 7 วัน (เดือนที่โหลดแล้วไม่โหลดซ้ำ)
  const load = async () => {
    const my = ++ticket;
    for (const ym of new Set([S.month, S.day.slice(0, 7), addDays(S.day, -6).slice(0, 7), addDays(now, -6).slice(0, 7), now.slice(0, 7)])) {
      if (got.has(ym)) continue;
      const a = `${ym}-01`, b = `${addMonth(ym, 1)}-01`;
      const part = await allRows(() => sb.from('sb_numbers_list').select('*').eq('is_test', isTest())
        .or(`and(doc_date.gte.${a},doc_date.lt.${b}),and(issue_day.gte.${a},issue_day.lt.${b})`).order('id', { ascending: false }));
      if (my !== ticket || S.page !== 'issue') return;   // เปลี่ยนเดือนหรือหน้าไปแล้ว
      got.set(ym, part);
    }
    rows = [...new Map([...got.values()].flat().map((r) => [r.id, r])).values()].sort((x, y) => y.id - x.id);
    draw();
  };
  const refresh = () => { got.clear(); load(); };
  m.onclick = (e) => {
    const day = e.target.closest('[data-day]'), mo = e.target.closest('[data-mo]'), reg = e.target.closest('[data-reg]');
    if (day) { S.day = day.dataset.day; const nm = S.day.slice(0, 7); S.month = nm; draw(); return load(); }
    if (mo) { S.month = addMonth(S.month, +mo.dataset.mo); draw(); return load(); }
    if (e.target.closest('.mo-toggle')) { showMonth = !showMonth; return draw(); }
    if (reg) issueForm(+reg.dataset.reg, S.day, () => pageIssue());
  };
  draw(); load();
}
// แผงออกเลข: เลือกทะเบียนมาแล้ว · วันก่อนหน้า = เลขสำรองย้อนหลัง
function issueForm(regId, day, reload) {
  const past = day < today(), incoming = isIncoming(regId);
  let mode = past ? 'spare' : 'used';
  let req = crypto.randomUUID();   // รหัสประจำการกด: กดซ้ำด้วยรหัสเดิมได้เลขเดิม
  const MODES = [['used', 'ออกเลข'], ['reserved', 'จองเลข'], ['spare', 'ย้อนหลัง']];
  const p = panel(regName(regId), `<div class="seg3" role="group" aria-label="วิธีออกเลข">${MODES.map(([k, t]) => `<button type="button" data-m="${k}">${t}</button>`).join('')}</div>
    <form id="f" class="stack">${field('เรื่อง', '<input type="text" name="subject" required placeholder="ชื่อเรื่องหรือเรื่องย่อ">')}
      <div id="extra" class="stack"></div>
      ${field('ชั้นความลับ', `<select name="secrecy">${secOptions()}</select>`)}
      ${field('แนบไฟล์ (ไม่บังคับ)', `<input type="file" name="files" multiple accept="${ACCEPT}">`)}
      <button class="btn btn-primary btn-big" type="submit" id="go"></button></form>`);
  const el = p.el, f = $('#f', el);
  const extra = () => {
    const party = f.party?.value ?? '';
    el.querySelectorAll('[data-m]').forEach((b) => { b.classList.toggle('on', b.dataset.m === mode); b.setAttribute('aria-pressed', b.dataset.m === mode); });
    $('#extra', el).innerHTML = mode === 'reserved' ? '<p class="muted">กรอกรายละเอียดที่เหลือภายหลังได้ที่หน้าเลขของฉัน</p>'
      : `${field('ถึง / จาก', `<input type="text" name="party" value="${esc(party)}">`)}
         ${mode === 'spare' ? `${field('วันที่ของหนังสือ', `<input name="day" type="date" max="${yesterday()}" value="${past ? day : yesterday()}" required>`)}
             ${field('เหตุผลที่ใช้เลขย้อนหลัง', '<input type="text" name="reason" required>')}`
           : incoming ? field('วันที่ของหนังสือ (ตามหนังสือที่รับ)', `<input name="day" type="date" value="${today()}">`)
           : `<p class="muted">วันที่ของหนังสือ ${thDate(today())} (วันที่ออกเลข)</p>`}`;
    $('#go', el).textContent = `${{ used: 'ออกเลข', reserved: 'จองเลข', spare: 'ขอเลขย้อนหลัง' }[mode]} ${regName(regId)}`;
  };
  $('.seg3', el).onclick = (e) => { const b = e.target.closest('button'); if (b && b.dataset.m !== mode) { mode = b.dataset.m; req = crypto.randomUUID(); extra(); } };
  f.onchange = (e) => { if (mode === 'spare' && e.target.name === 'day') req = crypto.randomUUID(); };   // เปลี่ยนวัน = ขอเลขใหม่
  const issue = async (fn, args) => {
    const res = await sb.rpc(fn, { ...args, p_request: req });
    return res.error && !res.error.code   // ไม่มีรหัส = คำตอบมาไม่ถึง ไม่ใช่ฐานข้อมูลปฏิเสธ
      ? { error: { ...res.error, message: 'เน็ตหลุดระหว่างออกเลข กดปุ่มเดิมอีกครั้ง จะไม่ได้เลขซ้ำ' } } : res;
  };
  f.onsubmit = async (e) => {
    e.preventDefault();
    const files = [...f.files.files];
    const bad = checkFiles(files); if (bad) return toast(bad, true);   // ตรวจก่อนออกเลข จะได้ไม่เสียเลข
    const btn = $('#go', el); btn.disabled = true;
    let row;
    try {
      const sec = f.secrecy.value;
      row = mode === 'spare'
        ? await run(issue('sb_use_spare', { p_register: regId, p_day: f.day.value, p_subject: f.subject.value, p_party: f.party.value, p_reason: f.reason.value, p_secrecy: sec }))
        : await run(issue('sb_issue', { p_register: regId, p_kind: mode, p_subject: f.subject.value, p_party: f.party?.value ?? '', p_doc_date: f.day?.value || null, p_secrecy: sec }));
    } finally { btn.disabled = false; }
    S.day = mode === 'spare' ? f.day.value : today();
    p.close(); reload();
    detail(row.id, reload, { fresh: true, upload: files });
  };
  extra(); setTimeout(() => f.subject.focus(), 60);
}

// ---------- รายการเลข: แตะทั้งแถวเพื่อเปิดเอกสาร ----------
function table(rows, { who = false, reg = false } = {}) {
  return `<div class="docs">${rows.map((r) => `<button type="button" class="doc${r.status === 'cancelled' ? ' off' : ''}" data-id="${r.id}">
      <span class="d-top"><b>${esc(dig(r.full_no))}</b>${secChip(r.secrecy)}
        <span class="d-end">${r.files ? `<span class="d-clip">${icon(r.secrecy !== 'normal' ? 'lock' : 'clip')}${dig(r.files)}</span>` : ''}${r.status === 'used' ? '' : badge(r.status)}</span></span>
      ${r.subject ? `<span class="d-sub">${esc(r.subject)}</span>` : ''}
      <span class="d-meta">${reg ? `<em>${esc(regName(r.register_id))}</em>` : ''}<span>${r.status.startsWith('spare') ? 'สำรองของ ' + thDate(r.spare_for) : thDate(r.doc_date)}</span>${r.party ? `<span>${esc(r.party)}</span>` : ''}${who ? `<span>${esc(r.profiles?.full_name ?? '')}</span>` : ''}</span>
    </button>`).join('')}</div>`;
}
function bindActions(el, reload) {
  el.onclick = (e) => { const b = e.target.closest('[data-id]'); if (b) detail(+b.dataset.id, reload); };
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
// ---------- เลขของฉัน ----------
async function pageMine() {
  const m = $('#main');
  m.innerHTML = `${head('เลขของฉัน', 'แตะที่รายการเพื่อกรอกรายละเอียด แนบไฟล์ หรือยกเลิก')}<div id="l" class="muted">กำลังโหลด…</div>`;
  const load = async () => {
    const rows = await run(sb.from('sb_numbers_list').select('*').eq('issued_by', S.user.id).eq('is_test', isTest())
      .order('issued_at', { ascending: false }).limit(200));
    $('#l').innerHTML = rows.length
      ? table(rows, { reg: true })
      : '<div class="empty">ยังไม่มีเลข</div>';
  };
  bindActions($('#l'), load); load();
}

// ---------- ทะเบียน ----------
async function pageBook() {
  const m = $('#main');
  const regs = S.registers.filter((r) => r.active);
  const thisYear = Math.max(...regs.map((r) => yearOf(r)), +today().slice(0, 4) + 543);
  let reg = 0, rows = [], shown = 100, ticket = 0;   // reg 0 = ทุกทะเบียน
  m.innerHTML = `${head('ทะเบียน')}
    <div class="book-bar"><label class="find">${icon('search')}<input type="search" id="q" placeholder="ค้นเลข ชื่อเรื่อง หรือถึง/จาก" aria-label="ค้นหา"></label>
      <select id="y" aria-label="ปี พ.ศ.">${Array.from({ length: thisYear - 2568 }, (_, i) => thisYear - i).map((y) => `<option value="${y}">ปี ${dig(y)}</option>`).join('')}</select></div>
    <div class="chips" id="rg">${[{ id: 0, name: 'ทั้งหมด' }, ...regs].map((r) => `<button type="button" data-r="${r.id}">${esc(r.name)}</button>`).join('')}</div>
    ${isClerk() ? `<button type="button" class="btn" id="xl"></button>` : ''}
    <div id="l" class="muted">กำลังโหลด…</div><button type="button" class="btn" id="more" hidden>แสดงเพิ่ม</button>`;
  const show = () => {
    const q = arabic($('#q').value.trim().toLowerCase());
    let list = q ? rows.filter((r) => arabic(`${r.full_no} ${r.subject} ${r.party} ${regName(r.register_id)}`).toLowerCase().includes(q)) : rows;
    if (q) list = [...list].sort((a, b) => (String(b.seq) === q) - (String(a.seq) === q));   // เลขตรงกับที่พิมพ์ขึ้นก่อน
    $('#l').innerHTML = list.length ? table(list.slice(0, shown), { who: true, reg: !reg }) : `<div class="empty">${q ? 'ไม่พบเอกสาร ลองพิมพ์แค่ตัวเลขหรือคำสั้น ๆ' : 'ยังไม่มีเลขในปีนี้'}</div>`;
    $('#more').hidden = list.length <= shown;
  };
  const load = async () => {
    const my = ++ticket;
    $('#rg').querySelectorAll('button').forEach((b) => { b.classList.toggle('on', +b.dataset.r === reg); b.setAttribute('aria-pressed', +b.dataset.r === reg); });
    if ($('#xl')) $('#xl').innerHTML = `${icon('excel')}${reg ? 'ดาวน์โหลด Excel' : 'ดาวน์โหลดทุกทะเบียน (สำรองข้อมูล)'}`;
    const got = await allRows(() => {
      const q = sb.from('sb_numbers_list').select('*').eq('year', +$('#y').value).eq('is_test', isTest());
      return reg ? q.eq('register_id', reg).order('seq', { ascending: false }) : q.neq('status', 'spare').neq('status', 'spare_void').order('issue_day', { ascending: false }).order('id', { ascending: false });
    });
    if (my !== ticket || S.page !== 'book') return;
    rows = got; show();
  };
  $('#rg').onclick = (e) => { const b = e.target.closest('button'); if (b) { reg = +b.dataset.r; shown = 100; load(); } };
  $('#y').onchange = () => { shown = 100; load(); };
  $('#q').oninput = () => { shown = 100; show(); };
  $('#more').onclick = () => { shown += 200; show(); };
  if ($('#xl')) $('#xl').onclick = async () => {
    if (reg) return exportXlsx(regName(reg), $('#y').value, [...rows].sort((a, b) => a.seq - b.seq));
    const btn = $('#xl'); btn.disabled = true;
    try { await exportAll(); } finally { btn.disabled = false; }
  };
  bindActions($('#l'), load);
  load();
}
function sheetOf(rows, withYear = false) {
  const data = [['เลขที่', 'เรื่อง', 'ถึง/จาก', 'วันที่หนังสือ', 'สถานะ', 'ชั้นความลับ', 'ไฟล์', 'ผู้ออก', 'เหตุผลย้อนหลัง', 'เหตุผลยกเลิก']]
    .concat(rows.map((r) => {   // หนังสือลับ: ไม่ใส่เรื่อง ถึง/จาก และเหตุผลลงไฟล์ Excel (ดูได้ในระบบเท่านั้น)
      const h = r.secrecy && r.secrecy !== 'normal';
      return [dig(r.full_no), h ? 'หนังสือลับ' : r.subject, h ? '' : r.party, thDate(r.doc_date), STATUS[r.status], SECRECY[r.secrecy] ?? '', r.files || '', r.profiles?.full_name ?? '', h ? '' : r.reason, h ? '' : r.cancel_reason];
    }));
  const width = [18, 40, 24, 14, 12, 12, 6, 22, 24, 24];
  if (withYear) { data.forEach((d, i) => d.unshift(i ? dig(rows[i - 1].year) : 'ปี')); width.unshift(8); }
  const ws = XLSX.utils.aoa_to_sheet(data);
  ws['!cols'] = width.map((w) => ({ wch: w }));
  return ws;
}
function exportXlsx(name, year, rows) {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, sheetOf(rows), 'ทะเบียน');
  XLSX.writeFile(wb, `ทะเบียน${name} ${year}${isTest() ? ' (ทดสอบ)' : ''}.xlsx`);
}
// สำรองข้อมูล: ทุกทะเบียน ทุกปี รวมทะเบียนที่ปิดแล้วและเลขสำรอง · ทะเบียนละแผ่น
async function exportAll() {
  const all = await allRows(() => sb.from('sb_numbers_list').select('*').eq('is_test', isTest()).order('id'));
  if (!all.length) return toast('ยังไม่มีเลขให้ดาวน์โหลด', true);
  const wb = XLSX.utils.book_new();
  for (const r of S.registers) {
    const rows = all.filter((x) => x.register_id === r.id).sort((a, b) => a.year - b.year || a.seq - b.seq);
    if (!rows.length) continue;
    let name = r.name.replace(/[\\/?*[\]:']/g, ' ').trim().slice(0, 25) || 'ทะเบียน';   // ชื่อแผ่น Excel ห้ามมีเครื่องหมายเหล่านี้และห้ามซ้ำ
    if (wb.SheetNames.some((n) => n.toLowerCase() === name.toLowerCase())) name += ` ${r.id}`;
    XLSX.utils.book_append_sheet(wb, sheetOf(rows, true), name);
  }
  XLSX.writeFile(wb, `สำรองทะเบียนทั้งหมด ${today()}${isTest() ? ' (ทดสอบ)' : ''}.xlsx`);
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
    $('#old').innerHTML = old.length ? table(old, { who: true, reg: true }) : '<div class="empty">ไม่มี</div>';
    $('#sp').innerHTML = sp.length ? table(sp, { reg: true }) : '<div class="empty">ไม่มี</div>';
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
  const nextNumbers = () => run(sb.rpc('sb_next_numbers', { p_day: today() < LIVE_FROM ? LIVE_FROM : today() }));
  const next = await nextNumbers();
  const RULE_COLS = [['everyone', 'ครูทุกคน'], ['issuer', 'ผู้ออกเลข'], ['clerk', 'ธุรการ'], ['director', 'ผอ.'], ['admin', 'ผู้ดูแล'], ['named', 'คนที่มีชื่อ']];
  const has = (u, r) => roles.some((x) => x.user_id === u && x.role === r);
  m.innerHTML = `${head('ตั้งค่า', 'ข้อมูลสถานศึกษา ทะเบียน รูปแบบเลข บทบาท และโหมดการใช้งาน')}
    <div class="card"><h2 class="card-title">${icon('school')}ข้อมูลสถานศึกษา</h2><form id="sf" class="stack">
      ${field('ชื่อโรงเรียน', `<input type="text" name="school_name" value="${esc(st.school_name)}">`)}
      ${field('รหัสหนังสือ (ใช้แทนคำว่า {รหัส})', `<input type="text" name="doc_code" value="${esc(st.doc_code)}">`)}
      <label class="field chk-line"><input type="checkbox" name="thai_digits" ${st.thai_digits ? 'checked' : ''}> แสดงเลขไทย</label>
      <div><button class="btn btn-primary" type="submit">บันทึก</button></div></form></div>
    <div class="card"><h2 class="card-title">${icon('book')}ทะเบียนและรูปแบบเลข</h2>
      <p class="muted">คำแทนที่: {รหัส} {เลข} {ปี} · จำนวนหลัก 0 = ไม่เติม 0 · วันเริ่มปี รูปแบบ เดือน-วัน เช่น 01-01 · แก้แล้วมีผลกับเลขที่ออกหลังจากนี้</p>
      <div class="tbl-wrap"><table class="tbl" id="rt"><thead><tr><th>ลำดับ</th><th>ชื่อ</th><th>รูปแบบ</th><th>หลัก</th><th>เริ่มปี</th><th>สำรอง/วัน</th><th>เปิด</th></tr></thead><tbody>
      ${S.registers.map((r) => `<tr data-id="${r.id}"><td><input name="sort" type="number" value="${r.sort}" style="width:60px"></td>
        <td><input type="text" name="name" value="${esc(r.name)}"></td><td><input type="text" name="format" value="${esc(r.format)}"></td>
        <td><input name="digits" type="number" min="0" max="6" value="${r.digits}" style="width:60px"></td>
        <td><input type="text" name="year_start_md" value="${r.year_start_md}" style="width:80px"></td>
        <td><input name="reserve_per_day" type="number" min="0" max="10" value="${r.reserve_per_day}" style="width:60px"></td>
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
    <div class="card"><h2 class="card-title">${icon('book')}เลขต่อจากสมุด</h2>
      <p class="muted">ใส่เลขล่าสุดที่ออกไปแล้วในสมุดของปีนั้น ระบบจะออกเลขถัดไป · ใส่ 0 ถ้าเริ่มนับ ๑ ใหม่ · ใช้กับเลขจริงเท่านั้น เลขทดสอบไม่เปลี่ยน</p>
      <form id="bn"><div class="tbl-wrap"><table class="tbl"><thead><tr><th>ทะเบียน</th><th>ปี</th><th>เลขล่าสุดในสมุด</th><th>ออกในระบบถึง</th><th>เลขจริงถัดไป</th></tr></thead><tbody>
      ${next.map((n) => `<tr><td>${esc(n.name)}</td><td>${dig(n.year)}</td><td><input name="s_${n.register_id}" type="number" min="0" max="99999" required value="${n.book_last}" style="width:90px" aria-label="เลขล่าสุดในสมุด ${esc(n.name)}"></td>
        <td>${n.issued_last ? dig(n.issued_last) : '-'}</td><td><b>${esc(dig(n.next_full))}</b></td></tr>`).join('')}</tbody></table></div>
      <div class="row"><button class="btn btn-primary" type="submit">บันทึกเลขล่าสุด</button></div></form></div>
    <div class="card"><h2 class="card-title">${icon('lock')}โหมดการใช้งาน</h2>
      <p>ตอนนี้: <b>${isTest() ? 'ทดสอบ' : 'ใช้จริง'}</b>${st.live_since ? ` (เริ่มใช้จริง ${thDate(st.live_since.slice(0, 10))})` : ''}</p>
      ${isTest() ? '<p class="muted">กดแล้วเลขทดสอบจะถูกซ่อน และเลขจริงเริ่มตามช่อง "เลขจริงถัดไป" ด้านบน · เปิดได้ตั้งแต่ ${thDate(LIVE_FROM)}</p><div><button type="button" class="btn btn-primary" id="live">เริ่มใช้จริง</button></div>'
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
        digits: +v('digits').value, year_start_md: v('year_start_md').value, reserve_per_day: +v('reserve_per_day').value, active: v('active').checked }).eq('id', +tr.dataset.id));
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
  $('#bn').onsubmit = async (e) => {
    e.preventDefault(); const f = e.target;
    const changed = next.filter((n) => +f.elements[`s_${n.register_id}`].value !== n.book_last);
    if (!changed.length) return toast('ไม่มีเลขที่เปลี่ยน');
    for (const n of changed) await run(sb.rpc('sb_set_start', { p_register: n.register_id, p_year: n.year, p_last: +f.elements[`s_${n.register_id}`].value }));
    toast('บันทึกเลขล่าสุดแล้ว'); render();
  };
  const setMode = async (mode, msg, listHtml = '') => {
    const r = await modal(msg, `${listHtml}<label>พิมพ์คำว่า ยืนยัน<input type="text" name="v" required></label>`, { okText: 'ตกลง' });
    if (r?.v.trim() !== 'ยืนยัน') return;
    await run(sb.from('sb_settings').update({ mode, live_since: mode === 'live' ? new Date().toISOString() : st.live_since }).eq('id', 1));
    await loadBase(); toast('เปลี่ยนโหมดแล้ว'); render();
  };
  if ($('#live')) $('#live').onclick = async () => {
    if (today() < LIVE_FROM) return toast(`เริ่มใช้จริงได้ตั้งแต่ ${thDate(LIVE_FROM)}`, true);
    const list = await nextNumbers();
    setMode('live', 'เริ่มใช้จริง', `<p>เลขจริงถัดไปของแต่ละทะเบียน</p><ul>${list.map((n) => `<li>${esc(n.name)} <b>${esc(dig(n.next_full))}</b></li>`).join('')}</ul>
      <p class="muted">ถ้าไม่ตรงกับสมุด กดยกเลิก แล้วแก้ที่การ์ด "เลขต่อจากสมุด"</p>`);
  };
  if ($('#totest')) $('#totest').onclick = () => setMode('test', 'กลับไปโหมดทดสอบ');
}

sb.auth.onAuthStateChange((e) => { if (e === 'SIGNED_OUT') location.reload(); });
boot();
