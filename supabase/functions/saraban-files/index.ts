// =====================================================================
//  WL Saraban · Edge Function "saraban-files" (รอบทดสอบไฟล์ใหญ่)
//  POST {action:'start', name, type, size}  → ตรวจผู้ใช้ แล้วเปิดช่องอัปโหลดแบบแบ่งส่วนเข้า Drive → { url }
//  GET  ?id=<Drive file id>                 → ตรวจผู้ใช้ แล้วส่งไฟล์จาก Drive ต่อให้ (ไม่แชร์ไฟล์)
//  รอบทดสอบ: ผู้ใช้ที่ is_staff() เป็นจริงทำได้ทุกอย่าง · ยังไม่มีชั้นความลับ
//  Secrets ที่ต้องตั้ง: GAS_URL, GAS_SECRET · (ไม่บังคับ) ALLOWED_ORIGINS คั่นด้วย ,
// =====================================================================
const SB_URL = Deno.env.get('SUPABASE_URL')!;
const SB_ANON = Deno.env.get('SUPABASE_ANON_KEY')!;
const GAS_URL = Deno.env.get('GAS_URL')!;
const GAS_SECRET = Deno.env.get('GAS_SECRET')!;
const ORIGINS = (Deno.env.get('ALLOWED_ORIGINS') || 'https://warakons2537.github.io').split(',').map((s) => s.trim());
const MAX = 100 * 1024 * 1024;   // 100 MB ต่อไฟล์
const DRIVE = 'https://www.googleapis.com';

function cors(origin: string | null) {
  return {
    'Access-Control-Allow-Origin': origin && ORIGINS.includes(origin) ? origin : ORIGINS[0],
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Expose-Headers': 'content-disposition, content-length',
    'Vary': 'Origin',
  };
}
const json = (o: unknown, status: number, h: Record<string, string>) =>
  new Response(JSON.stringify(o), { status, headers: { ...h, 'Content-Type': 'application/json' } });

// ผู้ใช้ต้องล็อกอินและเป็นบุคลากร (is_staff ของ WL Admin)
async function checkStaff(auth: string | null) {
  if (!auth) return false;
  const h = { Authorization: auth, apikey: SB_ANON, 'Content-Type': 'application/json' };
  const u = await fetch(`${SB_URL}/auth/v1/user`, { headers: h });
  if (!u.ok) return false;
  const r = await fetch(`${SB_URL}/rest/v1/rpc/is_staff`, { method: 'POST', headers: h, body: '{}' });
  return r.ok && (await r.json()) === true;
}

// กุญแจ Drive จาก Apps Script · เก็บไว้ใช้ซ้ำ 45 นาที
let cache: { token: string; folder: string; at: number } | null = null;
async function drive() {
  if (cache && Date.now() - cache.at < 45 * 60e3) return cache;
  const r = await fetch(GAS_URL, { method: 'POST', body: JSON.stringify({ secret: GAS_SECRET }), redirect: 'follow' });
  const d = await r.json().catch(() => ({}));
  if (!d.token) throw new Error('Apps Script ไม่ส่งกุญแจ Drive: ' + (d.error || r.status));
  cache = { token: d.token, folder: d.folder, at: Date.now() };
  return cache;
}

Deno.serve(async (req) => {
  const origin = req.headers.get('Origin');
  const h = cors(origin);
  if (req.method === 'OPTIONS') return new Response('ok', { headers: h });
  try {
    if (!(await checkStaff(req.headers.get('Authorization')))) return json({ error: 'ไม่มีสิทธิ์' }, 403, h);
    const g = await drive();

    if (req.method === 'POST') {
      const b = await req.json();
      if (b.action !== 'start') return json({ error: 'action ไม่ถูกต้อง' }, 400, h);
      const size = Number(b.size) || 0;
      if (size <= 0 || size > MAX) return json({ error: 'ไฟล์ต้องไม่เกิน 100 MB' }, 400, h);
      if (!origin || !ORIGINS.includes(origin)) return json({ error: 'origin ไม่ได้รับอนุญาต' }, 403, h);
      // เปิดช่องอัปโหลด · ใส่ Origin เพื่อให้เบราว์เซอร์อัปโหลดตรงเข้า Drive ได้ (CORS)
      const r = await fetch(`${DRIVE}/upload/drive/v3/files?uploadType=resumable&supportsAllDrives=true&fields=id,name,size,mimeType`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${g.token}`, 'Content-Type': 'application/json; charset=UTF-8',
          'X-Upload-Content-Type': String(b.type || 'application/octet-stream'), 'X-Upload-Content-Length': String(size), Origin: origin,
        },
        body: JSON.stringify({ name: String(b.name || 'ไฟล์').slice(0, 200), parents: [g.folder] }),
      });
      const url = r.headers.get('Location');
      if (!r.ok || !url) return json({ error: 'เปิดช่องอัปโหลดไม่สำเร็จ', detail: await r.text() }, 502, h);
      return json({ url }, 200, h);
    }

    // GET ?id= → ส่งไฟล์ต่อ (เฉพาะไฟล์ในโฟลเดอร์ของระบบ)
    const id = new URL(req.url).searchParams.get('id') || '';
    if (!/^[\w-]{10,}$/.test(id)) return json({ error: 'id ไม่ถูกต้อง' }, 400, h);
    const auth = { Authorization: `Bearer ${g.token}` };
    const m = await fetch(`${DRIVE}/drive/v3/files/${id}?fields=name,mimeType,size,parents&supportsAllDrives=true`, { headers: auth });
    if (!m.ok) return json({ error: 'ไม่พบไฟล์' }, 404, h);
    const meta = await m.json();
    if (!(meta.parents || []).includes(g.folder)) return json({ error: 'ไม่มีสิทธิ์เปิดไฟล์นี้' }, 403, h);
    const f = await fetch(`${DRIVE}/drive/v3/files/${id}?alt=media&supportsAllDrives=true`, { headers: auth });
    if (!f.ok || !f.body) return json({ error: 'ดึงไฟล์ไม่สำเร็จ' }, 502, h);
    return new Response(f.body, { headers: { ...h,
      'Content-Type': meta.mimeType || 'application/octet-stream',
      ...(meta.size ? { 'Content-Length': String(meta.size) } : {}),
      'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(meta.name || 'file')}`,
    } });
  } catch (e) {
    return json({ error: String((e as Error).message || e) }, 500, h);
  }
});
