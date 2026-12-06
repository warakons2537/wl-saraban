// =====================================================================
//  WL Saraban · Edge Function "saraban-files" (ส่วน 1.1 แนบไฟล์ + ชั้นความลับ)
//  POST {action:'start',  number_id, name, type, size} → ตรวจสิทธิ์แนบ → เปิดช่องอัปโหลดเข้า Drive → { url }
//  POST {action:'finish', number_id, drive_id}         → ตรวจกับ Drive ว่าเป็นไฟล์ที่ระบบเปิดช่องให้ → บันทึก sb_files
//  POST {action:'delete', file_id}                      → ตรวจผู้แนบ/ธุรการ → ลบแถว → ย้ายไฟล์ใน Drive ไปถังขยะ
//  GET  ?file=<sb_files.id>&from=<byte>                 → ตรวจ sb_can_open → ส่งไฟล์ทีละ 8 MB (header X-Total = ขนาดเต็ม)
//  โฟลเดอร์: WL Saraban/<ทะเบียน>/<ปี> (เลขทดสอบ: <ปี> (ทดสอบ)) · ไม่แชร์ไฟล์ · กุญแจ Drive อยู่แค่ในฟังก์ชันนี้
//  Secrets ที่ต้องตั้ง: GAS_URL, GAS_SECRET · (ไม่บังคับ) ALLOWED_ORIGINS คั่นด้วย ,
//  ใช้ SUPABASE_SERVICE_ROLE_KEY ที่ Supabase ใส่ให้อัตโนมัติ (เฉพาะเรียก sb_add_file)
// =====================================================================
const SB_URL = Deno.env.get('SUPABASE_URL')!;
const SB_ANON = Deno.env.get('SUPABASE_ANON_KEY')!;
const SB_SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const GAS_URL = Deno.env.get('GAS_URL')!;
const GAS_SECRET = Deno.env.get('GAS_SECRET')!;
const ORIGINS = (Deno.env.get('ALLOWED_ORIGINS') || 'https://warakons2537.github.io').split(',').map((s) => s.trim());
const MAX = 100 * 1024 * 1024;   // 100 MB ต่อไฟล์
const PART = 8 * 1024 * 1024;    // ส่งไฟล์กลับทีละ 8 MB กันหมดเวลา
const DRIVE = 'https://www.googleapis.com';
// ไม่รับ SVG: เปิดในแท็บใหม่แล้วสคริปต์ในไฟล์ทำงานในเว็บแอปได้
const TYPES = /^(application\/pdf|image\/(jpeg|png|gif|webp|bmp|heic|heif)|application\/msword|application\/vnd\.openxmlformats-officedocument\.wordprocessingml\.document)$/;

class HttpError extends Error { constructor(public status: number, msg: string) { super(msg); } }

function cors(origin: string | null) {
  return {
    'Access-Control-Allow-Origin': origin && ORIGINS.includes(origin) ? origin : ORIGINS[0],
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Expose-Headers': 'x-total, content-type, content-length',
    'Vary': 'Origin',
  };
}
const json = (o: unknown, status: number, h: Record<string, string>) =>
  new Response(JSON.stringify(o), { status, headers: { ...h, 'Content-Type': 'application/json' } });

// เรียก Supabase ในนามผู้ใช้ (RLS/ฟังก์ชันตรวจสิทธิ์ทำงานตามจริง) หรือ service role
async function rest(path: string, auth: string, init: RequestInit = {}, key = SB_ANON) {
  const r = await fetch(`${SB_URL}${path}`, { ...init,
    headers: { apikey: key, Authorization: auth, 'Content-Type': 'application/json', ...(init.headers || {}) } });
  const d = await r.json().catch(() => null);
  if (r.status === 401) throw new HttpError(401, 'กรุณาเข้าสู่ระบบใหม่');
  if (!r.ok) throw new HttpError(400, d?.message || `ฐานข้อมูลตอบ ${r.status}`);
  return d;
}
const rpc = (name: string, args: unknown, auth: string) =>
  rest(`/rest/v1/rpc/${name}`, auth, { method: 'POST', body: JSON.stringify(args) });
const service = (name: string, args: unknown) =>
  rest(`/rest/v1/rpc/${name}`, `Bearer ${SB_SERVICE}`, { method: 'POST', body: JSON.stringify(args) }, SB_SERVICE);

async function userId(auth: string) {
  const r = await fetch(`${SB_URL}/auth/v1/user`, { headers: { Authorization: auth, apikey: SB_ANON } });
  if (!r.ok) throw new HttpError(401, 'กรุณาเข้าสู่ระบบใหม่');
  return (await r.json()).id as string;
}

// ข้อมูลเลข (ผ่าน RLS) → โฟลเดอร์ปลายทาง
async function numberOf(id: number, auth: string) {
  const rows = await rest(`/rest/v1/sb_numbers?id=eq.${id}&select=id,year,is_test,sb_registers(name)`, auth);
  if (!rows?.length) throw new HttpError(404, 'ไม่พบเลขนี้');
  const n = rows[0];
  return ['WL Saraban', String(n.sb_registers?.name || 'ไม่ระบุทะเบียน'), n.is_test ? `${n.year} (ทดสอบ)` : String(n.year)];
}

// กุญแจ Drive + รหัสโฟลเดอร์จาก Apps Script · ใช้ซ้ำ 45 นาที (แยกโฟลเดอร์ตาม path)
const TTL = 45 * 60e3;
let tok: { token: string; at: number } | null = null;
const folders = new Map<string, { id: string; at: number }>();
async function gas(path: string[]) {
  const r = await fetch(GAS_URL, { method: 'POST', body: JSON.stringify({ secret: GAS_SECRET, path }), redirect: 'follow' });
  const d = await r.json().catch(() => ({}));
  if (!d.token) throw new Error('Apps Script ไม่ส่งกุญแจ Drive: ' + (d.error || r.status));
  tok = { token: d.token, at: Date.now() };
  folders.set(path.join('/'), { id: d.folder, at: Date.now() });
  return d.folder as string;
}
async function token() {
  if (!tok || Date.now() - tok.at > TTL) await gas(['WL Saraban']);
  return tok!.token;
}
async function folderOf(path: string[]) {
  const f = folders.get(path.join('/'));
  if (f && Date.now() - f.at < TTL && tok && Date.now() - tok.at < TTL) return f.id;
  return gas(path);
}

Deno.serve(async (req) => {
  const origin = req.headers.get('Origin');
  const h = cors(origin);
  if (req.method === 'OPTIONS') return new Response('ok', { headers: h });
  try {
    const auth = req.headers.get('Authorization');
    if (!auth) throw new HttpError(401, 'กรุณาเข้าสู่ระบบ');

    if (req.method === 'GET') return await open(req, auth, h);
    if (req.method !== 'POST') throw new HttpError(405, 'method ไม่ถูกต้อง');
    const b = await req.json().catch(() => ({}));

    if (b.action === 'start') {
      const id = Number(b.number_id);
      if (!Number.isInteger(id)) throw new HttpError(400, 'number_id ไม่ถูกต้อง');
      if (!(await rpc('sb_can_attach', { p_id: id }, auth))) throw new HttpError(403, 'แนบไฟล์ได้เฉพาะผู้ออกเลขหรือธุรการ');
      const size = Number(b.size) || 0, type = String(b.type || '');
      if (size <= 0 || size > MAX) throw new HttpError(400, 'ไฟล์ต้องไม่เกิน 100 MB');
      if (!TYPES.test(type)) throw new HttpError(400, 'แนบได้เฉพาะ PDF รูปภาพ หรือ Word');
      if (!origin || !ORIGINS.includes(origin)) throw new HttpError(403, 'origin ไม่ได้รับอนุญาต');
      const folder = await folderOf(await numberOf(id, auth));
      // เปิดช่องอัปโหลด · ใส่ Origin ให้เบราว์เซอร์อัปโหลดตรงเข้า Drive ได้ · ติดป้ายเลขไว้ตรวจตอน finish
      const r = await fetch(`${DRIVE}/upload/drive/v3/files?uploadType=resumable&supportsAllDrives=true&fields=id`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${await token()}`, 'Content-Type': 'application/json; charset=UTF-8',
          'X-Upload-Content-Type': type, 'X-Upload-Content-Length': String(size), Origin: origin,
        },
        body: JSON.stringify({ name: String(b.name || 'ไฟล์').slice(0, 200), parents: [folder], appProperties: { wl_number: String(id) } }),
      });
      const url = r.headers.get('Location');
      if (!r.ok || !url) throw new HttpError(502, 'เปิดช่องอัปโหลดไม่สำเร็จ: ' + (await r.text()).slice(0, 300));
      return json({ url }, 200, h);
    }

    if (b.action === 'finish') {
      const id = Number(b.number_id), did = String(b.drive_id || '');
      if (!Number.isInteger(id) || !/^[\w-]{10,}$/.test(did)) throw new HttpError(400, 'ข้อมูลไม่ถูกต้อง');
      if (!(await rpc('sb_can_attach', { p_id: id }, auth))) throw new HttpError(403, 'แนบไฟล์ได้เฉพาะผู้ออกเลขหรือธุรการ');
      const [uid, folder] = await Promise.all([userId(auth), numberOf(id, auth).then(folderOf)]);
      // กันผูกไฟล์อื่นใน Drive: ต้องอยู่ในโฟลเดอร์ของเลขนี้ และมีป้ายเลขที่ระบบติดไว้ตอน start
      const m = await fetch(`${DRIVE}/drive/v3/files/${did}?fields=id,name,mimeType,size,parents,trashed,appProperties&supportsAllDrives=true`,
        { headers: { Authorization: `Bearer ${await token()}` } });
      if (!m.ok) throw new HttpError(404, 'ไม่พบไฟล์ใน Drive');
      const meta = await m.json();
      if (meta.trashed || !(meta.parents || []).includes(folder) || meta.appProperties?.wl_number !== String(id))
        throw new HttpError(403, 'ไฟล์นี้ไม่ได้อัปโหลดผ่านระบบสำหรับเลขนี้');
      const row = await service('sb_add_file', { p_number: id, p_drive_id: did, p_name: meta.name, p_mime: meta.mimeType, p_size: Number(meta.size) || 0, p_by: uid });
      return json(row, 200, h);
    }

    if (b.action === 'delete') {
      const fid = Number(b.file_id);
      if (!Number.isInteger(fid)) throw new HttpError(400, 'file_id ไม่ถูกต้อง');
      const did = await rpc('sb_delete_file', { p_id: fid }, auth);   // ตรวจสิทธิ์ + ลบแถว + บันทึกประวัติ
      const r = await fetch(`${DRIVE}/drive/v3/files/${did}?supportsAllDrives=true`, {
        method: 'PATCH', headers: { Authorization: `Bearer ${await token()}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ trashed: true }),
      });
      return json({ ok: true, trashed: r.ok }, 200, h);
    }

    throw new HttpError(400, 'action ไม่ถูกต้อง');
  } catch (e) {
    const s = e instanceof HttpError ? e.status : 500;
    return json({ error: String((e as Error).message || e) }, s, h);
  }
});

// ส่งไฟล์ทีละส่วน: RLS ของ sb_files ใช้ sb_can_open จึงเห็นแถวเฉพาะคนที่มีสิทธิ์
async function open(req: Request, auth: string, h: Record<string, string>) {
  const q = new URL(req.url).searchParams;
  const fid = Number(q.get('file')), from = Math.max(0, Number(q.get('from')) || 0);
  if (!Number.isInteger(fid)) throw new HttpError(400, 'file ไม่ถูกต้อง');
  const rows = await rest(`/rest/v1/sb_files?id=eq.${fid}&select=drive_id,mime,size`, auth);
  if (!rows?.length) throw new HttpError(403, 'ไม่มีสิทธิ์เปิดไฟล์นี้ หรือไม่พบไฟล์');
  const f = rows[0], size = Number(f.size) || 0;
  if (size && from >= size) throw new HttpError(416, 'ตำแหน่งเกินขนาดไฟล์');
  const range = size ? { Range: `bytes=${from}-${Math.min(from + PART, size) - 1}` } : {};
  const r = await fetch(`${DRIVE}/drive/v3/files/${f.drive_id}?alt=media&supportsAllDrives=true`,
    { headers: { Authorization: `Bearer ${await token()}`, ...range } });
  if (!r.ok || !r.body) throw new HttpError(502, `ดึงไฟล์จาก Drive ไม่สำเร็จ (${r.status})`);
  return new Response(r.body, { headers: { ...h, 'Content-Type': f.mime || 'application/octet-stream', 'X-Total': String(size), 'Cache-Control': 'no-store' } });
}
