// WL Saraban · ส่วนที่ 1 ออกเลข
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';

const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
const $ = (s, el = document) => el.querySelector(s);
const app = $('#app');
const S = { user: null, profile: null, roles: [], settings: null, registers: [], page: 'issue' };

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
const badge = (st) => `<span class="badge s-${st}">${STATUS[st]}</span>`;
const isClerk = () => S.profile?.role === 'admin' || S.roles.includes('clerk') || S.roles.includes('admin');
const isAdmin = () => S.profile?.role === 'admin' || S.roles.includes('admin');
const isTest = () => S.settings?.mode === 'test';
const regName = (id) => S.registers.find((r) => r.id === id)?.name ?? '';
const yearOf = (reg, day = today()) => {   // ตรงกับ sb_year_of ในฐานข้อมูล
  const y = +day.slice(0, 4);
  return (day.slice(5) < reg.year_start_md ? y - 1 : y) + 543;
};

function toast(msg, err = false) {
  const t = $('#toast');
  t.textContent = msg; t.className = 'on' + (err ? ' err' : '');
  clearTimeout(t._h); t._h = setTimeout(() => (t.className = ''), 2600);
}
async function run(p) {
  const { data, error } = await p;
  if (error) { toast(error.message, true); throw error; }
  return data;
}
// กล่องถามข้อความ (แทน prompt ที่ใช้ไม่สะดวกบนมือถือ)
function ask(title, label) {
  return new Promise((resolve) => {
    const d = $('#dlg'), f = $('#dlg-form');
    f.innerHTML = `<h2>${esc(title)}</h2><label>${esc(label)}</label><input name="v" required>
      <div class="row" style="margin-top:14px"><button class="btn ghost" value="no" formnovalidate>ยกเลิก</button><button class="btn" value="ok">ตกลง</button></div>`;
    d.onclose = () => resolve(d.returnValue === 'ok' ? f.v.value.trim() : null);
    d.returnValue = ''; d.showModal(); f.v.focus();
  });
}

// ---------- เริ่มต้น ----------
async function boot() {
  const { data } = await sb.auth.getSession();
  S.user = data.session?.user ?? null;
  if (!S.user) return renderLogin();
  S.profile = (await run(sb.from('profiles').select('id, full_name, role').eq('id', S.user.id).maybeSingle())) ?? null;
  if (!S.profile || S.profile.role === 'pending') {
    app.innerHTML = `<div class="login card"><p>บัญชียังรออนุมัติจากผู้ดูแลระบบ WL Admin</p><button class="btn ghost" id="out">ออกจากระบบ</button></div>`;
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

function renderLogin() {
  app.innerHTML = `<form class="login card" id="lf">
    <div class="brand"><b>WL <span class="gold">Saraban</span></b><div class="muted">ระบบสารบรรณ · ใช้บัญชีเดียวกับ WL Admin</div></div>
    <label>อีเมล</label><input name="email" type="email" autocomplete="username" required>
    <label>รหัสผ่าน</label><input name="pw" type="password" autocomplete="current-password" required>
    <button class="btn" style="width:100%;margin-top:16px">เข้าสู่ระบบ</button></form>`;
  $('#lf').onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    await run(sb.auth.signInWithPassword({ email: f.email.value.trim(), password: f.pw.value }));
    boot();
  };
}

// ---------- โครงหน้า ----------
const PAGES = [
  { id: 'issue', i: '＋', t: 'ออกเลข' },
  { id: 'mine', i: '☰', t: 'เลขของฉัน' },
  { id: 'book', i: '▤', t: 'ทะเบียน' },
  { id: 'manage', i: '✓', t: 'จัดการ', need: isClerk },
  { id: 'settings', i: '⚙', t: 'ตั้งค่า', need: isAdmin },
];
function render() {
  const pages = PAGES.filter((p) => !p.need || p.need());
  app.innerHTML = `<div class="shell">
    <div class="top"><b>WL <span class="gold">Saraban</span></b><span class="who">${esc(S.profile.full_name)} · <a href="#" id="out" style="color:inherit">ออก</a></span></div>
    ${isTest() ? '<div class="testbar">โหมดทดสอบ · เลขที่ออกตอนนี้เป็นเลขทดสอบ</div>' : ''}
    <nav class="nav">${pages.map((p) => `<button data-p="${p.id}" class="${p.id === S.page ? 'on' : ''}"><span class="i">${p.i}</span>${p.t}</button>`).join('')}</nav>
    <main class="main" id="main"></main></div>`;
  $('#out').onclick = (e) => { e.preventDefault(); signOut(); };
  app.querySelectorAll('.nav button').forEach((b) => (b.onclick = () => { S.page = b.dataset.p; render(); }));
  ({ issue: pageIssue, mine: pageMine, book: pageBook, manage: pageManage, settings: pageSettings })[S.page]();
}
const regOptions = (sel) => S.registers.filter((r) => r.active)
  .map((r) => `<option value="${r.id}" ${r.id === sel ? 'selected' : ''}>${esc(r.name)}</option>`).join('');

// ---------- หน้าออกเลข ----------
function pageIssue() {
  const m = $('#main');
  let mode = 'used';
  m.innerHTML = `<div class="split"><div class="card"><h1>ออกเลข</h1>
    <div class="tabs" id="mt"><button data-m="used" class="on">ออกเลข</button><button data-m="reserved">จองเลข</button><button data-m="spare">เลขสำรองย้อนหลัง</button></div>
    <form id="f"><label>ทะเบียน</label><select name="reg">${regOptions()}</select>
      <label>เรื่อง</label><input name="subject" required placeholder="ชื่อเรื่องหรือเรื่องย่อ">
      <div id="extra"></div>
      <button class="btn" style="width:100%;margin-top:16px" id="go">ออกเลข</button></form>
    <div id="out"></div></div>
    <div class="card"><h2>เลขล่าสุดในทะเบียนนี้</h2><div id="recent"></div></div></div>`;
  const f = $('#f');
  const extra = () => {
    $('#extra').innerHTML = mode === 'reserved' ? '<p class="muted">กรอกรายละเอียดภายหลังได้ที่หน้า "เลขของฉัน"</p>'
      : `<label>ถึง / จาก</label><input name="party">
         <label>${mode === 'spare' ? 'วันที่ของหนังสือ (ย้อนหลัง)' : 'วันที่ของหนังสือ'}</label>
         <input name="day" type="date" value="${mode === 'spare' ? '' : today()}" ${mode === 'spare' ? `max="${yesterday()}" required` : ''}>
         ${mode === 'spare' ? '<label>เหตุผลที่ใช้เลขย้อนหลัง</label><input name="reason" required>' : ''}`;
    $('#go').textContent = { used: 'ออกเลข', reserved: 'จองเลข', spare: 'ขอเลขสำรอง' }[mode];
  };
  $('#mt').onclick = (e) => {
    const b = e.target.closest('button'); if (!b) return;
    mode = b.dataset.m; $('#mt').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); extra();
  };
  f.reg.onchange = () => recent(+f.reg.value);
  f.onsubmit = async (e) => {
    e.preventDefault();
    const btn = $('#go'); btn.disabled = true;
    try {
      const reg = +f.reg.value;
      const row = mode === 'spare'
        ? await run(sb.rpc('sb_use_spare', { p_register: reg, p_day: f.day.value, p_subject: f.subject.value, p_party: f.party.value, p_reason: f.reason.value }))
        : await run(sb.rpc('sb_issue', { p_register: reg, p_kind: mode, p_subject: f.subject.value, p_party: f.party?.value ?? '', p_doc_date: f.day?.value || null }));
      $('#out').innerHTML = `<div class="result"><div class="muted">${esc(regName(row.register_id))} ${row.is_test ? '<span class="badge test">ทดสอบ</span>' : ''}</div>
        <div class="no">${esc(dig(row.full_no))}</div><div class="muted">${esc(row.subject)}</div>
        <button class="btn gold sm" id="cp" style="margin-top:8px">คัดลอกเลข</button></div>`;
      $('#cp').onclick = () => navigator.clipboard.writeText(dig(row.full_no)).then(() => toast('คัดลอกแล้ว'));
      f.subject.value = ''; if (f.party) f.party.value = ''; if (f.reason) f.reason.value = '';
      recent(reg);
    } finally { btn.disabled = false; }
  };
  extra(); recent(+f.reg.value);
}
async function recent(regId) {
  const reg = S.registers.find((r) => r.id === regId); if (!reg) return;
  const rows = await run(sb.from('sb_numbers').select('*, profiles:issued_by(full_name)')
    .eq('register_id', regId).eq('year', yearOf(reg)).eq('is_test', isTest()).order('seq', { ascending: false }).limit(10));
  $('#recent').innerHTML = rows.length ? table(rows, { who: true }) : '<p class="muted">ยังไม่มีเลขในปีนี้</p>';
}

// ---------- ตารางเลข ----------
function table(rows, { who = false, actions = null } = {}) {
  return `<table class="list"><thead><tr><th>เลขที่</th><th>เรื่อง</th><th>ถึง/จาก</th><th>วันที่</th><th>สถานะ</th>${who ? '<th>ผู้ออก</th>' : ''}${actions ? '<th></th>' : ''}</tr></thead><tbody>
    ${rows.map((r) => `<tr><td class="no" data-l="เลขที่">${esc(dig(r.full_no))}${r.is_test ? ' <span class="badge test">ทดสอบ</span>' : ''}</td>
      <td data-l="เรื่อง">${esc(r.subject)}${r.reason ? `<div class="muted">ย้อนหลัง: ${esc(r.reason)}</div>` : ''}${r.cancel_reason ? `<div class="muted">ยกเลิก: ${esc(r.cancel_reason)}</div>` : ''}</td>
      <td data-l="ถึง/จาก">${esc(r.party)}</td>
      <td data-l="วันที่">${r.spare_for && r.status.startsWith('spare') ? 'สำรองของ ' + thDate(r.spare_for) : thDate(r.doc_date)}</td>
      <td data-l="สถานะ">${badge(r.status)}</td>
      ${who ? `<td data-l="ผู้ออก">${esc(r.profiles?.full_name ?? '')}</td>` : ''}
      ${actions ? `<td data-l="">${actions(r)}</td>` : ''}</tr>`).join('')}</tbody></table>`;
}
// ปุ่มในตาราง: แก้ / ยกเลิก / ปิดเลขสำรอง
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
    }
    reload();
  };
}
async function fillForm(id, reload) {
  const r = await run(sb.from('sb_numbers').select('*').eq('id', id).single());
  const d = $('#dlg'), f = $('#dlg-form');
  f.innerHTML = `<h2>รายละเอียดเลข ${esc(dig(r.full_no))}</h2>
    <label>เรื่อง</label><input name="subject" value="${esc(r.subject)}" required>
    <label>ถึง / จาก</label><input name="party" value="${esc(r.party)}">
    <label>วันที่ของหนังสือ</label><input name="day" type="date" value="${r.doc_date ?? ''}">
    <div class="row" style="margin-top:14px"><button class="btn ghost" value="no" formnovalidate>ปิด</button><button class="btn" value="ok">บันทึก</button></div>`;
  d.onclose = async () => {
    if (d.returnValue !== 'ok') return;
    await run(sb.rpc('sb_fill', { p_id: id, p_subject: f.subject.value, p_party: f.party.value, p_doc_date: f.day.value || null }));
    toast('บันทึกแล้ว'); reload();
  };
  d.returnValue = ''; d.showModal();
}
const ownActions = (r) => (['used', 'reserved'].includes(r.status)
  ? `<div class="row" style="flex-wrap:nowrap"><button class="btn ghost sm" data-a="fill" data-id="${r.id}">${r.status === 'reserved' ? 'กรอก' : 'แก้'}</button><button class="btn danger sm" data-a="cancel" data-id="${r.id}">ยกเลิก</button></div>` : '');

// ---------- เลขของฉัน ----------
async function pageMine() {
  const m = $('#main');
  m.innerHTML = '<div class="card"><h1>เลขของฉัน</h1><div id="l" class="muted">กำลังโหลด…</div></div>';
  const load = async () => {
    const rows = await run(sb.from('sb_numbers').select('*').eq('issued_by', S.user.id).eq('is_test', isTest())
      .order('issued_at', { ascending: false }).limit(200));
    $('#l').innerHTML = rows.length
      ? table(rows.map((r) => ({ ...r, subject: `${regName(r.register_id)} · ${r.subject}` })), { actions: ownActions })
      : '<p class="muted">ยังไม่มีเลข</p>';
  };
  bindActions($('#l'), load); load();
}

// ---------- ทะเบียน ----------
async function pageBook() {
  const m = $('#main');
  const reg0 = S.registers.find((r) => r.active);
  m.innerHTML = `<div class="card"><h1>ทะเบียน</h1>
    <div class="row"><div><label>ทะเบียน</label><select id="r">${regOptions(reg0?.id)}</select></div>
      <div><label>ปี พ.ศ.</label><input id="y" type="number" value="${reg0 ? yearOf(reg0) : ''}"></div>
      <div style="flex:2"><label>ค้นหา (เรื่อง ถึง/จาก เลขที่)</label><input id="q"></div></div>
    ${isClerk() ? '<div style="margin-top:12px"><button class="btn gold sm" id="xl">ดาวน์โหลด Excel</button></div>' : ''}</div>
    <div class="card" id="l"></div>`;
  let rows = [];
  const show = () => {
    const q = $('#q').value.trim().toLowerCase();
    const list = q ? rows.filter((r) => `${r.full_no} ${dig(r.full_no)} ${r.subject} ${r.party}`.toLowerCase().includes(q)) : rows;
    $('#l').innerHTML = list.length ? table(list, { who: true, actions: isClerk() ? clerkActions : null }) : '<p class="muted">ไม่มีรายการ</p>';
  };
  const load = async () => {
    rows = await run(sb.from('sb_numbers').select('*, profiles:issued_by(full_name)')
      .eq('register_id', +$('#r').value).eq('year', +$('#y').value).eq('is_test', isTest()).order('seq'));
    show();
  };
  $('#r').onchange = load; $('#y').onchange = load; $('#q').oninput = show;
  if ($('#xl')) $('#xl').onclick = () => exportXlsx(regName(+$('#r').value), $('#y').value, rows);
  bindActions($('#l'), load);
  load();
}
const clerkActions = (r) => (r.status === 'spare' ? `<button class="btn ghost sm" data-a="void" data-id="${r.id}">ปิดไม่ใช้</button>` : ownActions(r));

function exportXlsx(name, year, rows) {
  const data = [['เลขที่', 'เรื่อง', 'ถึง/จาก', 'วันที่หนังสือ', 'สถานะ', 'ผู้ออก', 'เหตุผลย้อนหลัง', 'เหตุผลยกเลิก']]
    .concat(rows.map((r) => [dig(r.full_no), r.subject, r.party, thDate(r.doc_date), STATUS[r.status], r.profiles?.full_name ?? '', r.reason, r.cancel_reason]));
  const ws = XLSX.utils.aoa_to_sheet(data);
  ws['!cols'] = [18, 40, 24, 14, 12, 22, 24, 24].map((w) => ({ wch: w }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'ทะเบียน');
  XLSX.writeFile(wb, `ทะเบียน${name} ${year}${isTest() ? ' (ทดสอบ)' : ''}.xlsx`);
}

// ---------- จัดการ (ธุรการ) ----------
async function pageManage() {
  const m = $('#main');
  m.innerHTML = `<div class="card"><h1>เลขจองค้างเกิน 7 วัน</h1><div id="old" class="muted">กำลังโหลด…</div></div>
    <div class="card"><h2>เลขสำรองว่าง</h2><div id="sp" class="muted">กำลังโหลด…</div></div>`;
  const load = async () => {
    const cut = new Date(Date.now() + 7 * 3600e3 - 7 * 864e5).toISOString().slice(0, 10);
    const [old, sp] = await Promise.all([
      run(sb.from('sb_numbers').select('*, profiles:issued_by(full_name)').eq('status', 'reserved').eq('is_test', isTest()).lte('issue_day', cut).order('issue_day')),
      run(sb.from('sb_numbers').select('*').eq('status', 'spare').eq('is_test', isTest()).order('spare_for', { ascending: false }).order('seq').limit(100)),
    ]);
    $('#old').innerHTML = old.length ? table(old.map((r) => ({ ...r, subject: `${regName(r.register_id)} · ${r.subject}` })), { who: true, actions: ownActions }) : '<p class="muted">ไม่มี</p>';
    $('#sp').innerHTML = sp.length ? table(sp.map((r) => ({ ...r, subject: regName(r.register_id) })), { actions: clerkActions }) : '<p class="muted">ไม่มี</p>';
  };
  bindActions($('#old'), load); bindActions($('#sp'), load);
  load();
}

// ---------- ตั้งค่า (ผู้ดูแล) ----------
async function pageSettings() {
  const m = $('#main'), st = S.settings;
  const staff = await run(sb.from('profiles').select('id, full_name, role').in('role', ['teacher', 'admin']).order('full_name'));
  const roles = await run(sb.from('sb_roles').select('*'));
  const has = (u, r) => roles.some((x) => x.user_id === u && x.role === r);
  m.innerHTML = `<div class="card"><h1>ข้อมูลสถานศึกษา</h1><form id="sf">
      <label>ชื่อโรงเรียน</label><input name="school_name" value="${esc(st.school_name)}">
      <label>รหัสหนังสือ (ใช้แทนคำว่า {รหัส})</label><input name="doc_code" value="${esc(st.doc_code)}">
      <label><input type="checkbox" name="thai_digits" ${st.thai_digits ? 'checked' : ''}> แสดงเลขไทย</label>
      <button class="btn" style="margin-top:12px">บันทึก</button></form></div>
    <div class="card"><h2>ทะเบียนและรูปแบบเลข</h2>
      <p class="muted">คำแทนที่: {รหัส} {เลข} {ปี} · จำนวนหลัก 0 = ไม่เติม 0 · วันเริ่มปี รูปแบบ เดือน-วัน เช่น 01-01 · แก้แล้วมีผลกับเลขที่ออกหลังจากนี้</p>
      <div style="overflow-x:auto"><table class="edit" id="rt"><thead><tr><th>ลำดับ</th><th>ชื่อ</th><th>รูปแบบ</th><th>หลัก</th><th>เริ่มปี</th><th>สำรอง/วัน</th><th>เปิด</th></tr></thead><tbody>
      ${S.registers.map((r) => `<tr data-id="${r.id}"><td><input name="sort" type="number" value="${r.sort}" style="width:60px"></td>
        <td><input name="name" value="${esc(r.name)}"></td><td><input name="format" value="${esc(r.format)}"></td>
        <td><input name="digits" type="number" min="0" max="6" value="${r.digits}" style="width:60px"></td>
        <td><input name="year_start_md" value="${r.year_start_md}" style="width:80px"></td>
        <td><input name="reserve_per_day" type="number" min="0" max="10" value="${r.reserve_per_day}" style="width:60px"></td>
        <td><input name="active" type="checkbox" ${r.active ? 'checked' : ''}></td></tr>`).join('')}</tbody></table></div>
      <div class="row" style="margin-top:12px"><button class="btn" id="rs">บันทึกทะเบียน</button><button class="btn ghost" id="ra">เพิ่มทะเบียน</button></div></div>
    <div class="card"><h2>บทบาทบุคลากร</h2><p class="muted">ครูทุกคนออกเลขได้อยู่แล้ว · ผู้ดูแลของ WL Admin เป็นผู้ดูแลระบบนี้ด้วย</p>
      <div style="overflow-x:auto"><table class="edit" id="pt"><thead><tr><th>ชื่อ</th><th>ธุรการ</th><th>ผอ./รักษาการ</th><th>ผู้ดูแล</th></tr></thead><tbody>
      ${staff.map((p) => `<tr data-u="${p.id}"><td>${esc(p.full_name)}</td>${['clerk', 'director', 'admin'].map((r) => `<td><input type="checkbox" data-r="${r}" ${has(p.id, r) ? 'checked' : ''}></td>`).join('')}</tr>`).join('')}
      </tbody></table></div></div>
    <div class="card"><h2>โหมดการใช้งาน</h2>
      <p>ตอนนี้: <b>${isTest() ? 'ทดสอบ' : 'ใช้จริง'}</b>${st.live_since ? ` (เริ่มใช้จริง ${thDate(st.live_since.slice(0, 10))})` : ''}</p>
      ${isTest() ? '<p class="muted">กดแล้วเลขทดสอบจะถูกซ่อน และเลขจริงทุกทะเบียนเริ่มจาก ๑</p><button class="btn gold" id="live">เริ่มใช้จริง</button>'
        : '<button class="btn ghost" id="totest">กลับไปโหมดทดสอบ</button>'}</div>`;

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
