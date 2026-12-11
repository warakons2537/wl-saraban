// =====================================================================
//  WL Saraban · Apps Script "ผู้ให้กุญแจ Drive"
//  ติดตั้งในบัญชี Google ของโรงเรียน · ทำหน้าที่เดียว: ส่งกุญแจ Drive ชั่วคราว (อายุ ~1 ชม.)
//  และรหัสโฟลเดอร์ปลายทางให้ Edge Function ที่รู้รหัสลับ (SECRET) เท่านั้น
//  ตัวไฟล์ไม่ผ่านสคริปต์นี้ จึงไม่ติดขีดจำกัดขนาดของ Apps Script
//  สิทธิ์ drive.file: กุญแจเปิดได้เฉพาะโฟลเดอร์/ไฟล์ที่ WL Saraban สร้างเอง ไม่ใช่ทั้ง Drive
// =====================================================================
const DRIVE_FILES = 'https://www.googleapis.com/drive/v3/files';
const FOLDER = 'application/vnd.google-apps.folder';

function doPost(e) {
  const secret = PropertiesService.getScriptProperties().getProperty('SECRET');
  let body = {};
  try { body = JSON.parse((e && e.postData && e.postData.contents) || '{}'); } catch (err) { /* ข้อมูลผิดรูปแบบ */ }
  // รหัสสั้นเกินไปถือว่ายังไม่ได้ตั้ง (ให้รัน newSecret)
  if (!secret || secret.length < 32 || body.secret !== secret) return out_({ error: 'forbidden' });
  const path = Array.isArray(body.path) && body.path.length ? body.path : ['WL Saraban', '_ทดสอบ'];
  return out_({ token: ScriptApp.getOAuthToken(), folder: folderId_(path) });
}

// หา/สร้างโฟลเดอร์ตามลำดับชื่อ เช่น ['WL Saraban', 'คำสั่ง', '2570'] · ใช้ Drive API (DriveApp ต้องใช้สิทธิ์ทั้ง Drive)
function folderId_(path) {
  let parent = 'root';
  for (const name of path) parent = child_(String(name), parent);
  return parent;
}

function child_(name, parent) {
  const headers = { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() };
  const q = "name = '" + name.replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "' and '" + parent +
            "' in parents and mimeType = '" + FOLDER + "' and trashed = false";
  const r = UrlFetchApp.fetch(DRIVE_FILES + '?pageSize=1&fields=files(id)&q=' + encodeURIComponent(q),
                              { headers: headers, muteHttpExceptions: true });
  if (r.getResponseCode() !== 200) throw new Error('ค้นโฟลเดอร์ไม่สำเร็จ: ' + r.getContentText());
  const found = JSON.parse(r.getContentText()).files || [];
  if (found.length) return found[0].id;
  const c = UrlFetchApp.fetch(DRIVE_FILES + '?fields=id', {
    method: 'post', contentType: 'application/json', headers: headers, muteHttpExceptions: true,
    payload: JSON.stringify({ name: name, mimeType: FOLDER, parents: [parent] }),
  });
  if (c.getResponseCode() !== 200) throw new Error('สร้างโฟลเดอร์ไม่สำเร็จ: ' + c.getContentText());
  return JSON.parse(c.getContentText()).id;
}

function out_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// กด Run 1 ครั้ง: สร้างรหัส SECRET ใหม่แบบสุ่ม 64 ตัว เก็บใน Script Properties แล้วแสดงใน Execution log
// คัดลอกไปใส่ GAS_SECRET ใน Supabase · ห้ามส่งรหัสนี้ทางแชตหรืออีเมล
function newSecret() {
  const s = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  PropertiesService.getScriptProperties().setProperty('SECRET', s);
  Logger.log('SECRET ใหม่ (คัดลอกไปใส่ GAS_SECRET ใน Supabase): ' + s);
}

// กด Run ฟังก์ชันนี้ 1 ครั้งหลังวางโค้ด เพื่ออนุญาตสิทธิ์ Drive และทดสอบสร้างโฟลเดอร์
function setup() {
  Logger.log('โฟลเดอร์ทดสอบ: ' + folderId_(['WL Saraban', '_ทดสอบ']));
}
