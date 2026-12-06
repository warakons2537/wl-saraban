// =====================================================================
//  WL Saraban · Apps Script "ผู้ให้กุญแจ Drive"
//  ติดตั้งในบัญชี Google ของโรงเรียน · ทำหน้าที่เดียว: ส่งกุญแจ Drive ชั่วคราว (อายุ ~1 ชม.)
//  และรหัสโฟลเดอร์ปลายทางให้ Edge Function ที่รู้รหัสลับ (SECRET) เท่านั้น
//  ตัวไฟล์ไม่ผ่านสคริปต์นี้ จึงไม่ติดขีดจำกัดขนาดของ Apps Script
// =====================================================================

function doPost(e) {
  const secret = PropertiesService.getScriptProperties().getProperty('SECRET');
  let body = {};
  try { body = JSON.parse((e && e.postData && e.postData.contents) || '{}'); } catch (err) { /* ข้อมูลผิดรูปแบบ */ }
  if (!secret || body.secret !== secret) return out_({ error: 'forbidden' });
  const path = Array.isArray(body.path) && body.path.length ? body.path : ['WL Saraban', '_ทดสอบ'];
  return out_({ token: ScriptApp.getOAuthToken(), folder: folderId_(path) });
}

// หา/สร้างโฟลเดอร์ตามลำดับชื่อ เช่น ['WL Saraban', 'คำสั่ง', '2570']
function folderId_(path) {
  let f = DriveApp.getRootFolder();
  for (const name of path) {
    const it = f.getFoldersByName(String(name));
    f = it.hasNext() ? it.next() : f.createFolder(String(name));
  }
  return f.getId();
}

function out_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// กด Run ฟังก์ชันนี้ 1 ครั้งหลังวางโค้ด เพื่ออนุญาตสิทธิ์ Drive และทดสอบสร้างโฟลเดอร์
function setup() {
  Logger.log('โฟลเดอร์ทดสอบ: ' + folderId_(['WL Saraban', '_ทดสอบ']));
}
