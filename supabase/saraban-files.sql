-- =====================================================================
--  WL Saraban · ส่วนที่ 1.1 แนบไฟล์ลง Drive + ชั้นความลับ
--  + 1.2 ล็อกวันที่หนังสือ · กันเลขสำรองทันที · ซ่อนเรื่องหนังสือลับ
--  + 1.3 เตรียมใช้จริง: นับเลขต่อจากสมุดเดิม · กดซ้ำได้เลขเดิม
--  รันหลัง supabase/saraban.sql · รันซ้ำได้ (ไม่ลบข้อมูลเดิม)
--  ถ้ารัน saraban.sql ซ้ำภายหลัง ให้รันไฟล์นี้ซ้ำด้วยทุกครั้ง
-- =====================================================================

-- 1) ชั้นความลับของแต่ละเลข + จำนวนไฟล์ (นับอัตโนมัติ ให้ทุกคนเห็นว่ามีไฟล์แม้เปิดไม่ได้)
alter table public.sb_numbers add column if not exists secrecy text not null default 'normal'
  check (secrecy in ('normal','secret','very_secret','top_secret'));
alter table public.sb_numbers add column if not exists files int not null default 0;

-- 1.2) ทะเบียนรับ: วันที่หนังสือเป็นวันที่ของผู้ส่ง จึงไม่ล็อกวันที่ (ทะเบียนอื่นล็อกเป็นวันออกเลข)
alter table public.sb_registers add column if not exists incoming boolean not null default false;
update public.sb_registers set incoming = true
 where name = 'หนังสือรับ' and not exists (select 1 from public.sb_registers where incoming);

-- 1.3) รหัสของการกดออกเลขแต่ละครั้ง: ส่งซ้ำ (เน็ตหลุดแล้วกดใหม่) ได้เลขเดิม
alter table public.sb_numbers add column if not exists request_id uuid;
create unique index if not exists sb_numbers_request on public.sb_numbers (request_id);

-- 1.3) เลขล่าสุดในสมุดกระดาษ: เลขจริงของทะเบียน/ปีนั้นนับต่อจากเลขนี้ (เลขทดสอบไม่ใช้)
create table if not exists public.sb_starts (
  register_id int not null references public.sb_registers(id) on delete cascade,
  year        int not null,
  last_no     int not null check (last_no between 0 and 99999),
  set_by      uuid default auth.uid(),
  at          timestamptz not null default now(),
  primary key (register_id, year)
);

-- 2) ไฟล์แนบ (ตัวไฟล์อยู่ใน Drive โรงเรียน ไม่แชร์) · เพิ่ม/ลบผ่าน Edge Function เท่านั้น
create table if not exists public.sb_files (
  id          bigserial primary key,
  number_id   bigint not null references public.sb_numbers(id) on delete cascade,
  drive_id    text   not null unique,
  name        text   not null,
  mime        text   not null default 'application/octet-stream',
  size        bigint not null default 0,
  uploaded_by uuid references public.profiles(id),
  at          timestamptz not null default now()
);
create index if not exists sb_files_number on public.sb_files (number_id);

-- 3) สิทธิ์เปิดไฟล์รายชั้นความลับ (ผู้ดูแลปรับได้ในหน้าตั้งค่า)
create table if not exists public.sb_secrecy_rules (
  secrecy  text primary key check (secrecy in ('normal','secret','very_secret','top_secret')),
  everyone boolean not null default false,   -- ครูทุกคน
  issuer   boolean not null default true,    -- ผู้ออกเลข
  clerk    boolean not null default true,    -- ธุรการ
  director boolean not null default true,    -- ผอ./รักษาการ
  admin    boolean not null default true,    -- ผู้ดูแล
  named    boolean not null default true     -- คนที่มีชื่อในหนังสือ
);
insert into public.sb_secrecy_rules (secrecy, everyone) values
  ('normal', true), ('secret', false), ('very_secret', false), ('top_secret', false)
on conflict do nothing;

-- 4) คนที่มีชื่อในหนังสือ (ธุรการติ๊กเอง)
create table if not exists public.sb_number_people (
  number_id bigint not null references public.sb_numbers(id) on delete cascade,
  user_id   uuid   not null references public.profiles(id) on delete cascade,
  primary key (number_id, user_id)
);

-- =====================================================================
-- ฟังก์ชันตรวจสิทธิ์
-- =====================================================================
create or replace function public.sb_is_director() returns boolean
language sql stable security definer set search_path = public as $$
  select public.sb_has_role('director')
$$;

-- เปิดไฟล์ของเลขนี้ได้ไหม
create or replace function public.sb_can_open(p_id bigint) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare n public.sb_numbers; r public.sb_secrecy_rules;
begin
  if auth.uid() is null or not public.is_staff() then return false; end if;
  select * into n from public.sb_numbers where id = p_id;
  if not found then return false; end if;
  select * into r from public.sb_secrecy_rules where secrecy = n.secrecy;
  if not found then return public.sb_is_admin(); end if;
  return r.everyone
      or (r.issuer   and n.issued_by = auth.uid())
      or (r.clerk    and public.sb_has_role('clerk'))
      or (r.director and public.sb_has_role('director'))
      or (r.admin    and public.sb_is_admin())
      or (r.named    and exists (select 1 from public.sb_number_people
                                  where number_id = p_id and user_id = auth.uid()));
end $$;

-- แนบไฟล์ได้ไหม: ผู้ออกเลข + ธุรการ · เฉพาะเลขที่ใช้แล้ว/จอง
create or replace function public.sb_can_attach(p_id bigint) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_staff() and exists (
    select 1 from public.sb_numbers n where n.id = p_id and n.status in ('used','reserved')
       and (n.issued_by = auth.uid() or public.sb_is_clerk()))
$$;

-- =====================================================================
-- RLS
-- =====================================================================
alter table public.sb_files         enable row level security;
alter table public.sb_secrecy_rules enable row level security;
alter table public.sb_number_people enable row level security;
alter table public.sb_starts        enable row level security;

-- ไม่มี policy เขียน (ตั้งผ่าน sb_set_start เท่านั้น)
drop policy if exists sb_starts_read on public.sb_starts;
create policy sb_starts_read on public.sb_starts for select using (public.is_staff());

-- เห็นรายชื่อไฟล์เฉพาะคนที่เปิดไฟล์ได้ · ไม่มี policy เขียน (เขียนผ่านฟังก์ชันเท่านั้น)
drop policy if exists sb_files_read on public.sb_files;
create policy sb_files_read on public.sb_files for select using (public.sb_can_open(number_id));

drop policy if exists sb_rules_read  on public.sb_secrecy_rules;
drop policy if exists sb_rules_write on public.sb_secrecy_rules;
create policy sb_rules_read  on public.sb_secrecy_rules for select using (public.is_staff());
create policy sb_rules_write on public.sb_secrecy_rules for update using (public.sb_is_admin()) with check (public.sb_is_admin());

drop policy if exists sb_people_read on public.sb_number_people;
create policy sb_people_read on public.sb_number_people for select
  using (public.sb_is_clerk() or public.sb_is_director() or user_id = auth.uid());

-- จำนวนไฟล์ใน sb_numbers
create or replace function public.sb_files_count() returns trigger
language plpgsql security definer set search_path = public as $$
declare nid bigint := coalesce(new.number_id, old.number_id);
begin
  update public.sb_numbers set files = (select count(*) from public.sb_files where number_id = nid) where id = nid;
  return null;
end $$;
drop trigger if exists sb_files_count on public.sb_files;
create trigger sb_files_count after insert or delete on public.sb_files
  for each row execute function public.sb_files_count();

-- =====================================================================
-- ไฟล์: บันทึก (เรียกได้เฉพาะ Edge Function ด้วย service role) / ลบ
-- =====================================================================
create or replace function public.sb_add_file(p_number bigint, p_drive_id text, p_name text,
                                              p_mime text, p_size bigint, p_by uuid)
returns public.sb_files
language plpgsql security definer set search_path = public as $$
declare f public.sb_files;
begin
  insert into public.sb_files (number_id, drive_id, name, mime, size, uploaded_by)
  values (p_number, p_drive_id, left(p_name, 200), coalesce(nullif(p_mime, ''), 'application/octet-stream'), p_size, p_by)
  returning * into f;
  insert into public.sb_log (number_id, action, actor, detail)
  values (p_number, 'file_add', p_by, jsonb_build_object('file', f.id, 'name', f.name, 'size', f.size));
  return f;
end $$;

-- ลบไฟล์: ผู้แนบ + ธุรการ · คืน drive_id ให้ Edge Function ย้ายไฟล์ใน Drive ไปถังขยะ
create or replace function public.sb_delete_file(p_id bigint) returns text
language plpgsql security definer set search_path = public as $$
declare f public.sb_files;
begin
  select * into f from public.sb_files where id = p_id for update;
  if not found then raise exception 'ไม่พบไฟล์'; end if;
  if not public.is_staff() or not (f.uploaded_by = auth.uid() or public.sb_is_clerk()) then
    raise exception 'ลบได้เฉพาะผู้แนบไฟล์หรือธุรการ';
  end if;
  delete from public.sb_files where id = p_id;
  insert into public.sb_log (number_id, action, detail)
  values (f.number_id, 'file_delete', jsonb_build_object('file', f.id, 'name', f.name, 'drive_id', f.drive_id));
  return f.drive_id;
end $$;

-- ตั้งชั้นความลับ + รายชื่อคนที่มีชื่อในหนังสือ (ธุรการ ผอ. ผู้ดูแล)
create or replace function public.sb_set_access(p_id bigint, p_secrecy text, p_people uuid[])
returns public.sb_numbers
language plpgsql security definer set search_path = public as $$
declare row public.sb_numbers;
begin
  if not (public.sb_is_clerk() or public.sb_is_director()) then raise exception 'เฉพาะธุรการ ผอ. หรือผู้ดูแล'; end if;
  if p_secrecy not in ('normal','secret','very_secret','top_secret') then raise exception 'ชั้นความลับไม่ถูกต้อง'; end if;
  update public.sb_numbers set secrecy = p_secrecy, updated_at = now() where id = p_id returning * into row;
  if not found then raise exception 'ไม่พบเลขนี้'; end if;
  delete from public.sb_number_people where number_id = p_id;
  insert into public.sb_number_people (number_id, user_id)
  select distinct p_id, u from unnest(coalesce(p_people, '{}')) u
   where exists (select 1 from public.profiles where id = u);
  insert into public.sb_log (number_id, action, detail)
  values (p_id, 'access', jsonb_build_object('secrecy', p_secrecy, 'people', coalesce(p_people, '{}')));
  return row;
end $$;

-- =====================================================================
-- เลขล่าสุดของทะเบียน/ปี: ในระบบ หรือในสมุดกระดาษ (เฉพาะเลขจริง) แล้วแต่เลขไหนมากกว่า
-- =====================================================================
create or replace function public.sb_last_no(p_register int, p_year int, p_test boolean) returns int
language sql stable security definer set search_path = public as $$
  select greatest(
    (select coalesce(max(seq), 0) from public.sb_numbers where register_id = p_register and year = p_year and is_test = p_test),
    case when p_test then 0
         else coalesce((select last_no from public.sb_starts where register_id = p_register and year = p_year), 0) end)
$$;

-- ตั้งเลขล่าสุดในสมุด (ผู้ดูแล) · ต่ำกว่าเลขจริงที่ออกไปแล้วไม่ได้
create or replace function public.sb_set_start(p_register int, p_year int, p_last int) returns int
language plpgsql security definer set search_path = public as $$
declare
  reg public.sb_registers;
  y   int;
  top int;
begin
  if public.sb_is_admin() is not true then raise exception 'เฉพาะผู้ดูแล'; end if;
  if p_last is null or p_last < 0 or p_last > 99999 then raise exception 'เลขล่าสุดในสมุดต้องเป็น 0 ขึ้นไป'; end if;
  select * into reg from public.sb_registers where id = p_register for update;
  if not found then raise exception 'ไม่พบทะเบียนนี้'; end if;
  y := public.sb_year_of(public.sb_today(), reg.year_start_md);
  if p_year is null or p_year not in (y, y + 1) then raise exception 'ตั้งได้เฉพาะปี % หรือ %', y, y + 1; end if;
  select coalesce(max(seq), 0) into top from public.sb_numbers where register_id = reg.id and year = p_year and not is_test;
  if p_last < top and top > 0 then raise exception '% ออกเลขจริงถึง % แล้ว ตั้งต่ำกว่านี้ไม่ได้', reg.name, top; end if;

  insert into public.sb_starts (register_id, year, last_no) values (reg.id, p_year, p_last)
  on conflict (register_id, year) do update set last_no = excluded.last_no, set_by = auth.uid(), at = now();
  insert into public.sb_log (action, detail)
  values ('start_no', jsonb_build_object('register', reg.id, 'year', p_year, 'last_no', p_last));
  return p_last;
end $$;

-- เลขจริงถัดไปของทุกทะเบียนที่เปิดอยู่ ณ วันที่กำหนด (ผู้ดูแลตรวจก่อนเริ่มใช้จริง)
create or replace function public.sb_next_numbers(p_day date)
returns table (register_id int, name text, year int, book_last int, issued_last int, next_full text)
language plpgsql stable security definer set search_path = public as $$
begin
  if public.sb_is_admin() is not true then raise exception 'เฉพาะผู้ดูแล'; end if;
  return query
  select r.id, r.name, y.v,
         coalesce((select s.last_no from public.sb_starts s where s.register_id = r.id and s.year = y.v), 0),
         (select coalesce(max(n.seq), 0) from public.sb_numbers n where n.register_id = r.id and n.year = y.v and not n.is_test),
         public.sb_format(r, y.v, public.sb_last_no(r.id, y.v, false) + 1)
    from public.sb_registers r
    cross join lateral (select public.sb_year_of(p_day, r.year_start_md) as v) y
   where r.active order by r.sort, r.id;
end $$;

-- =====================================================================
-- กันเลขสำรองให้วันทำการก่อนหน้า (ถ้ายังไม่ได้กัน) · เรียกจากการออกเลขและการขอเลขสำรอง
-- ต้องล็อกแถวทะเบียนก่อนเรียก
-- =====================================================================
create or replace function public.sb_make_spares(p_reg public.sb_registers, p_year int, p_test boolean, p_today date)
returns void
language plpgsql security definer set search_path = public as $$
declare last_day date; next_seq int; i int;
begin
  if p_reg.reserve_per_day <= 0 then return; end if;
  select max(issue_day) into last_day from public.sb_numbers
   where register_id = p_reg.id and year = p_year and is_test = p_test and status not in ('spare','spare_void');
  if last_day is null or last_day >= p_today then return; end if;
  if exists (select 1 from public.sb_numbers where register_id = p_reg.id and year = p_year
             and is_test = p_test and spare_for = last_day) then return; end if;
  next_seq := public.sb_last_no(p_reg.id, p_year, p_test);
  for i in 1..p_reg.reserve_per_day loop
    next_seq := next_seq + 1;
    insert into public.sb_numbers (register_id, year, seq, is_test, status, full_no, issue_day, spare_for)
    values (p_reg.id, p_year, next_seq, p_test, 'spare', public.sb_format(p_reg, p_year, next_seq), last_day, last_day);
  end loop;
end $$;

-- =====================================================================
-- ออกเลข / ใช้เลขสำรอง: เพิ่มพารามิเตอร์ชั้นความลับ (ครูผู้ออกเลขเลือกได้)
-- วันที่หนังสือ = วันออกเลขเสมอ (ยกเว้นทะเบียนรับ) · ต้องการวันย้อนหลังให้ใช้เลขสำรอง
-- p_request = รหัสของการกดครั้งนั้น ถ้าส่งรหัสเดิมซ้ำจะได้เลขเดิม
-- ลบ signature เดิมแล้วสร้างใหม่
-- =====================================================================
drop function if exists public.sb_issue(int, text, text, text, date);
drop function if exists public.sb_issue(int, text, text, text, date, text);
drop function if exists public.sb_use_spare(int, date, text, text, text);
drop function if exists public.sb_use_spare(int, date, text, text, text, text);

create or replace function public.sb_issue(p_register int, p_kind text, p_subject text,
                                           p_party text default '', p_doc_date date default null,
                                           p_secrecy text default 'normal',
                                           p_request uuid default null)
returns public.sb_numbers
language plpgsql security definer set search_path = public as $$
declare
  reg public.sb_registers;
  t   date := public.sb_today();
  y   int;
  tst boolean := (select mode = 'test' from public.sb_settings where id = 1);
  next_seq int;
  row public.sb_numbers;
begin
  if not public.is_staff() then raise exception 'ไม่มีสิทธิ์ออกเลข'; end if;
  if p_kind not in ('used','reserved') then raise exception 'ชนิดการออกเลขไม่ถูกต้อง'; end if;
  if coalesce(trim(p_subject), '') = '' then raise exception 'กรุณากรอกเรื่อง'; end if;
  if coalesce(p_secrecy, 'normal') not in ('normal','secret','very_secret','top_secret') then raise exception 'ชั้นความลับไม่ถูกต้อง'; end if;

  select * into reg from public.sb_registers where id = p_register and active for update;
  if not found then raise exception 'ไม่พบทะเบียนนี้'; end if;

  -- กดซ้ำ: คำขอเดิมออกเลขไปแล้ว คืนเลขเดิม (ตรวจหลังล็อกทะเบียน กันสองคำขอมาพร้อมกัน)
  if p_request is not null then
    select * into row from public.sb_numbers where request_id = p_request and issued_by = auth.uid();
    if found then return row; end if;
  end if;

  y := public.sb_year_of(t, reg.year_start_md);

  -- เลขแรกของวันใหม่: กันเลขสำรองให้วันทำการก่อนหน้า
  perform public.sb_make_spares(reg, y, tst, t);

  next_seq := public.sb_last_no(reg.id, y, tst) + 1;

  insert into public.sb_numbers (register_id, year, seq, is_test, status, full_no, subject, party,
                                 doc_date, issue_day, issued_by, secrecy, request_id)
  values (reg.id, y, next_seq, tst, p_kind, public.sb_format(reg, y, next_seq), trim(p_subject),
          coalesce(trim(p_party), ''), case when reg.incoming then coalesce(p_doc_date, t) else t end,
          t, auth.uid(), coalesce(p_secrecy, 'normal'), p_request)
  returning * into row;

  insert into public.sb_log (number_id, action, detail) values (row.id, p_kind, to_jsonb(row));
  return row;
end $$;

create or replace function public.sb_use_spare(p_register int, p_day date, p_subject text,
                                               p_party text, p_reason text,
                                               p_secrecy text default 'normal',
                                               p_request uuid default null)
returns public.sb_numbers
language plpgsql security definer set search_path = public as $$
declare
  reg public.sb_registers;
  t   date := public.sb_today();
  tst boolean := (select mode = 'test' from public.sb_settings where id = 1);
  d   date;
  row public.sb_numbers;
begin
  if not public.is_staff() then raise exception 'ไม่มีสิทธิ์ออกเลข'; end if;
  if coalesce(trim(p_subject), '') = '' then raise exception 'กรุณากรอกเรื่อง'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'กรุณาใส่เหตุผลที่ใช้เลขย้อนหลัง'; end if;
  if p_day >= t then raise exception 'เลขสำรองใช้ได้เฉพาะวันที่ผ่านมาแล้ว'; end if;
  if coalesce(p_secrecy, 'normal') not in ('normal','secret','very_secret','top_secret') then raise exception 'ชั้นความลับไม่ถูกต้อง'; end if;

  select * into reg from public.sb_registers where id = p_register and active for update;
  if not found then raise exception 'ไม่พบทะเบียนนี้'; end if;

  -- กดซ้ำ: คำขอเดิมออกเลขไปแล้ว คืนเลขเดิม (ตรวจหลังล็อกทะเบียน กันสองคำขอมาพร้อมกัน)
  if p_request is not null then
    select * into row from public.sb_numbers where request_id = p_request and issued_by = auth.uid();
    if found then return row; end if;
  end if;

  -- ถ้าวันนี้ยังไม่มีใครออกเลข เลขสำรองของวันทำการล่าสุดยังไม่ถูกกัน: กันให้ก่อน
  perform public.sb_make_spares(reg, public.sb_year_of(t, reg.year_start_md), tst, t);

  select max(spare_for) into d from public.sb_numbers
   where register_id = reg.id and is_test = tst and spare_for is not null and spare_for <= p_day
     and year = public.sb_year_of(p_day, reg.year_start_md);

  select * into row from public.sb_numbers
   where register_id = reg.id and is_test = tst and spare_for = d and status = 'spare'
   order by seq limit 1 for update;
  if not found then raise exception 'เลขสำรองของวันนั้นหมดแล้ว กรุณาติดต่อธุรการ'; end if;

  update public.sb_numbers set status = 'used', subject = trim(p_subject), party = coalesce(trim(p_party), ''),
         doc_date = p_day, issued_by = auth.uid(), issued_at = now(), reason = trim(p_reason),
         secrecy = coalesce(p_secrecy, 'normal'), request_id = p_request, updated_at = now()
   where id = row.id returning * into row;

  insert into public.sb_log (number_id, action, detail) values (row.id, 'use_spare', to_jsonb(row));
  return row;
end $$;

-- =====================================================================
-- กรอก/แก้รายละเอียด (เจ้าของเลขหรือธุรการ) · เลขจองจะเปลี่ยนเป็นใช้แล้ว
-- เปลี่ยนวันที่หนังสือ: เฉพาะธุรการ ต้องใส่เหตุผล (ทะเบียนรับแก้ได้ตามปกติ)
-- =====================================================================
drop function if exists public.sb_fill(bigint, text, text, date);
create or replace function public.sb_fill(p_id bigint, p_subject text, p_party text,
                                          p_doc_date date default null, p_reason text default '')
returns public.sb_numbers
language plpgsql security definer set search_path = public as $$
declare
  row public.sb_numbers;
  inc boolean;
  d   date;
  why text := coalesce(trim(p_reason), '');
begin
  select * into row from public.sb_numbers where id = p_id for update;
  if not found then raise exception 'ไม่พบเลขนี้'; end if;
  if (row.issued_by = auth.uid() or public.sb_is_clerk()) is not true then raise exception 'แก้ได้เฉพาะเลขของตัวเอง'; end if;
  if row.status not in ('used','reserved') then raise exception 'เลขนี้แก้ไม่ได้'; end if;
  if row.secrecy <> 'normal' and not public.sb_can_open(row.id) then raise exception 'คุณไม่มีสิทธิ์ดูหนังสือลับนี้'; end if;
  if coalesce(trim(p_subject), '') = '' then raise exception 'กรุณากรอกเรื่อง'; end if;

  select incoming into inc from public.sb_registers where id = row.register_id;
  d := coalesce(p_doc_date, row.doc_date);
  if d is distinct from row.doc_date and not coalesce(inc, false) then
    if not public.sb_is_clerk() then
      raise exception 'เปลี่ยนวันที่หนังสือได้เฉพาะธุรการ · ถ้าต้องการวันที่ย้อนหลังให้ใช้เลขสำรอง';
    end if;
    if why = '' then raise exception 'กรุณาใส่เหตุผลที่เปลี่ยนวันที่หนังสือ'; end if;
    if d > public.sb_today() then raise exception 'วันที่หนังสือต้องไม่เกินวันนี้'; end if;
  else
    why := '';
  end if;

  insert into public.sb_log (number_id, action, detail)
  values (row.id, 'edit', jsonb_build_object('before', to_jsonb(row), 'date_reason', nullif(why, '')));
  update public.sb_numbers set subject = trim(p_subject), party = coalesce(trim(p_party), ''),
         doc_date = d, reason = case when why <> '' then 'แก้วันที่: ' || why else reason end,
         status = 'used', updated_at = now()
   where id = p_id returning * into row;
  return row;
end $$;

-- =====================================================================
-- หนังสือลับ: ตารางเลขเห็นเฉพาะคนที่เปิดได้ · ทุกคนอ่านทะเบียนผ่าน sb_numbers_list
-- ซึ่งแสดงทุกเลข แต่ซ่อนเรื่อง ถึง/จาก และเหตุผล ของหนังสือลับที่ตัวเองไม่มีสิทธิ์
-- =====================================================================
drop policy if exists sb_numbers_read on public.sb_numbers;
create policy sb_numbers_read on public.sb_numbers for select
  using (public.is_staff() and (secrecy = 'normal' or public.sb_can_open(id)));

drop view if exists public.sb_numbers_list;
create view public.sb_numbers_list with (security_invoker = false) as
select n.id, n.register_id, n.year, n.seq, n.is_test, n.status, n.full_no,
       case when x.ok then n.subject       else 'หนังสือลับ' end as subject,
       case when x.ok then n.party         else ''          end as party,
       n.doc_date, n.issue_day, n.spare_for, n.issued_by, n.issued_at,
       case when x.ok then n.reason        else ''          end as reason,
       case when x.ok then n.cancel_reason else ''          end as cancel_reason,
       n.updated_at, n.secrecy, n.files,
       not x.ok as masked,
       jsonb_build_object('full_name', p.full_name) as profiles
  from public.sb_numbers n
  cross join lateral (select n.secrecy = 'normal' or public.sb_can_open(n.id) as ok) x
  left join public.profiles p on p.id = n.issued_by
 where public.is_staff();
revoke all on public.sb_numbers_list from public, anon;
grant select on public.sb_numbers_list to authenticated;

-- =====================================================================
-- สิทธิ์เรียกฟังก์ชัน
-- =====================================================================
grant execute on function public.sb_issue(int, text, text, text, date, text, uuid)  to authenticated;
grant execute on function public.sb_use_spare(int, date, text, text, text, text, uuid) to authenticated;
grant execute on function public.sb_set_start(int, int, int)                        to authenticated;
grant execute on function public.sb_next_numbers(date)                              to authenticated;
revoke execute on function public.sb_last_no(int, int, boolean) from public, anon, authenticated;
grant execute on function public.sb_fill(bigint, text, text, date, text)            to authenticated;
revoke execute on function public.sb_make_spares(public.sb_registers, int, boolean, date) from public, anon, authenticated;
grant execute on function public.sb_is_director()                                   to authenticated;
grant execute on function public.sb_can_open(bigint)                                to authenticated;
grant execute on function public.sb_can_attach(bigint)                              to authenticated;
grant execute on function public.sb_delete_file(bigint)                             to authenticated;
grant execute on function public.sb_set_access(bigint, text, uuid[])                to authenticated;
-- บันทึกไฟล์ได้เฉพาะ Edge Function (ตรวจกับ Drive แล้วเท่านั้น)
revoke execute on function public.sb_add_file(bigint, text, text, text, bigint, uuid) from public, anon, authenticated;
grant  execute on function public.sb_add_file(bigint, text, text, text, bigint, uuid) to service_role;
revoke execute on function public.sb_files_count() from public, anon, authenticated;

-- =====================================================================
-- ปิดไม่ให้คนที่ไม่ล็อกอิน (anon) เรียกฟังก์ชัน sb_* ได้ · ต้องอยู่ท้ายไฟล์เสมอ
-- (สร้างฟังก์ชันใหม่ทุกครั้ง Supabase จะเปิดสิทธิ์ให้ anon อัตโนมัติ)
-- =====================================================================
do $$
declare f record;
begin
  for f in select p.oid, p.oid::regprocedure as sig from pg_proc p
            where p.pronamespace = 'public'::regnamespace and p.proname like 'sb\_%' loop
    if has_function_privilege('authenticated', f.oid, 'execute') then
      execute format('grant execute on function %s to authenticated', f.sig);   -- คงสิทธิ์ผู้ล็อกอินไว้ตามเดิม
    end if;
    execute format('revoke execute on function %s from public, anon', f.sig);
  end loop;
end $$;
