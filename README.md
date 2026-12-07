# WL Saraban

ระบบสารบรรณหนังสือ โรงเรียนบ้านวังลึก (ย.น.) · ส่วนที่ 1 ออกเลข · 1.1 แนบไฟล์ + ชั้นความลับ · ส่วนที่ 2 รับหนังสือ + ส่งถึงครู + รับทราบ

## ติดตั้ง
1. เปิด Supabase โปรเจกต์ของ WL Admin > SQL Editor > วางไฟล์ `supabase/saraban.sql` ทั้งไฟล์ แล้วกด Run (รันซ้ำได้)
2. เปิด GitHub Pages ของ repo นี้ (Settings > Pages > Branch: main / root)
3. แนบไฟล์ลง Drive: ทำตาม `gas/ติดตั้ง-แนบไฟล์.md` (Apps Script, Edge Function, `supabase/saraban-files.sql`)
4. รับหนังสือ (ส่วนที่ 2): SQL Editor > วางไฟล์ `supabase/saraban-inbox.sql` แล้วกด Run (รันหลังข้อ 1 และ 3 · รันซ้ำได้)
   ถ้ารัน `saraban.sql` หรือ `saraban-files.sql` ซ้ำภายหลัง ต้องรัน `saraban-inbox.sql` ซ้ำทุกครั้ง
5. เข้าสู่ระบบด้วยบัญชี WL Admin · ผู้ดูแล WL Admin ไปที่หน้า "ตั้งค่า" เพื่อกำหนดรูปแบบเลขและธุรการ
   และติ๊กช่อง "รับ" ของทะเบียนที่ใช้ลงรับหนังสือ (ทะเบียนชื่อ "หนังสือรับ" ถูกติ๊กให้อัตโนมัติถ้ามี)

ใช้ Publishable key เท่านั้น ห้ามใส่ Secret key หรือข้อมูลจริงใน repo
