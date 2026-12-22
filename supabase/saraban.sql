-- =====================================================================
--  WL Saraban · ส่วนที่ 1 ออกเลข
--  รันใน Supabase โปรเจกต์เดียวกับ WL Admin (ใช้ตาราง profiles และฟังก์ชัน is_admin / is_staff ของ WL Admin)
--  รันซ้ำได้ (ไม่ลบข้อมูลเดิม) · รันซ้ำแล้วให้รัน saraban-files.sql ต่อทุกครั้ง
-- =====================================================================

-- 1) ตั้งค่าสถานศึกษา (แถวเดียว)
create table if not exists public.sb_settings (
  id          int primary key default 1 check (id = 1),
  school_name text not null default '',
  doc_code    text not null default 'ศธ 04159.0526',
  thai_digits boolean not null default true,
  mode        text not null default 'test' check (mode in ('test','live')),
  live_since  timestamptz,
  updated_at  timestamptz not null default now()
);
insert into public.sb_settings (id) values (1) on conflict do nothing;

-- 2) ทะเบียน
create table if not exists public.sb_registers (
  id              serial primary key,
  name            text not null,
  format          text not null default '{เลข}/{ปี}',   -- คำแทนที่: {รหัส} {เลข} {ปี}
  digits          int  not null default 0 check (digits between 0 and 6),  -- 0 = ไม่เติม 0 ข้างหน้า
  year_start_md   text not null default '01-01' check (year_start_md ~ '^[0-1][0-9]-[0-3][0-9]$'),
  reserve_per_day int  not null default 0 check (reserve_per_day between 0 and 10),
  active          boolean not null default true,
  sort            int  not null default 0
);
insert into public.sb_registers (name, format, reserve_per_day, sort)
select * from (values
  ('หนังสือรับ',      '{เลข}',         0, 1),
  ('หนังสือส่ง',      '{รหัส}/{เลข}',  2, 2),
  ('คำสั่ง',          '{เลข}/{ปี}',    2, 3),
  ('บันทึกข้อความ',   '{รหัส}/{เลข}',  2, 4),
  ('ประกาศ',          '{เลข}/{ปี}',    0, 5),
  ('เกียรติบัตร',     '{เลข}/{ปี}',    0, 6)
) v(name, format, reserve_per_day, sort)
where not exists (select 1 from public.sb_registers);

-- 3) บทบาทในระบบสารบรรณ (ครูทั่วไปไม่ต้องมีแถว)
create table if not exists public.sb_roles (
  user_id uuid not null references public.profiles(id) on delete cascade,
  role    text not null check (role in ('clerk','director','admin')),
  primary key (user_id, role)
);

-- 4) เลขทุกเลข
create table if not exists public.sb_numbers (
  id            bigserial primary key,
  register_id   int  not null references public.sb_registers(id),
  year          int  not null,                 -- ปี พ.ศ. ของรอบนับเลข
  seq           int  not null,
  is_test       boolean not null default false,
  status        text not null check (status in ('used','reserved','spare','spare_void','cancelled')),
  full_no       text not null,                 -- เลขเต็มตามรูปแบบ ณ เวลาที่ออก (เก็บเลขอารบิก)
  subject       text not null default '',
  party         text not null default '',      -- ถึง / จาก
  doc_date      date,
  issue_day     date not null,                 -- วันที่กดออกเลข (เวลาไทย)
  spare_for     date,                          -- เลขสำรองของวันไหน
  issued_by     uuid references public.profiles(id),
  issued_at     timestamptz not null default now(),
  reason        text not null default '',      -- เหตุผลใช้เลขย้อนหลัง
  cancel_reason text not null default '',
  updated_at    timestamptz not null default now(),
  unique (register_id, year, seq, is_test)
);
create index if not exists sb_numbers_lookup on public.sb_numbers (register_id, year, is_test, status);

-- 5) ประวัติการกระทำ
create table if not exists public.sb_log (
  id        bigserial primary key,
  number_id bigint references public.sb_numbers(id) on delete set null,
  action    text not null,
  actor     uuid default auth.uid(),
  at        timestamptz not null default now(),
  detail    jsonb
);

-- =====================================================================
-- ฟังก์ชันตรวจสิทธิ์
-- =====================================================================
create or replace function public.sb_has_role(r text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.sb_roles where user_id = auth.uid() and role = r)
$$;
create or replace function public.sb_is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin() or public.sb_has_role('admin')
$$;
create or replace function public.sb_is_clerk() returns boolean
language sql stable security definer set search_path = public as $$
  select public.sb_is_admin() or public.sb_has_role('clerk')
$$;

-- =====================================================================
-- RLS: ครูอ่านได้ทุกตาราง · เขียนเลขผ่านฟังก์ชันเท่านั้น · ตั้งค่าได้เฉพาะผู้ดูแล
-- =====================================================================
alter table public.sb_settings  enable row level security;
alter table public.sb_registers enable row level security;
alter table public.sb_roles     enable row level security;
alter table public.sb_numbers   enable row level security;
alter table public.sb_log       enable row level security;

drop policy if exists sb_settings_read  on public.sb_settings;
drop policy if exists sb_settings_write on public.sb_settings;
create policy sb_settings_read  on public.sb_settings for select using (public.is_staff());
create policy sb_settings_write on public.sb_settings for update using (public.sb_is_admin()) with check (public.sb_is_admin());

drop policy if exists sb_registers_read  on public.sb_registers;
drop policy if exists sb_registers_write on public.sb_registers;
create policy sb_registers_read  on public.sb_registers for select using (public.is_staff());
create policy sb_registers_write on public.sb_registers for all using (public.sb_is_admin()) with check (public.sb_is_admin());

drop policy if exists sb_roles_read  on public.sb_roles;
drop policy if exists sb_roles_write on public.sb_roles;
create policy sb_roles_read  on public.sb_roles for select using (public.is_staff());
create policy sb_roles_write on public.sb_roles for all using (public.sb_is_admin()) with check (public.sb_is_admin());

drop policy if exists sb_numbers_read on public.sb_numbers;
create policy sb_numbers_read on public.sb_numbers for select using (public.is_staff());

drop policy if exists sb_log_read on public.sb_log;
create policy sb_log_read on public.sb_log for select using (public.sb_is_clerk());

-- =====================================================================
-- ฟังก์ชันช่วย
-- =====================================================================
create or replace function public.sb_today() returns date
language sql stable as $$ select (now() at time zone 'Asia/Bangkok')::date $$;

-- ปี พ.ศ. ของรอบนับเลข = ปีของวันเริ่มรอบที่ครอบวันนั้น
create or replace function public.sb_year_of(p_day date, p_md text) returns int
language sql immutable as $$
  select (extract(year from p_day)::int
          - case when to_char(p_day, 'MM-DD') < p_md then 1 else 0 end) + 543
$$;

create or replace function public.sb_format(p_reg public.sb_registers, p_year int, p_seq int) returns text
language sql stable security definer set search_path = public as $$
  select replace(replace(replace(p_reg.format,
           '{รหัส}', (select doc_code from public.sb_settings where id = 1)),
           '{เลข}',  case when p_reg.digits > 0 then lpad(p_seq::text, p_reg.digits, '0') else p_seq::text end),
           '{ปี}',   p_year::text)
$$;

-- =====================================================================
-- ออกเลข / จองเลข  (p_kind = 'used' หรือ 'reserved')
-- ล็อกแถวทะเบียนก่อน จึงไม่มีเลขซ้ำแม้กดพร้อมกัน
-- =====================================================================
create or replace function public.sb_issue(p_register int, p_kind text, p_subject text,
                                           p_party text default '', p_doc_date date default null)
returns public.sb_numbers
language plpgsql security definer set search_path = public as $$
declare
  reg public.sb_registers;
  t   date := public.sb_today();
  y   int;
  tst boolean := (select mode = 'test' from public.sb_settings where id = 1);
  last_day date;
  next_seq int;
  i   int;
  row public.sb_numbers;
begin
  if not public.is_staff() then raise exception 'ไม่มีสิทธิ์ออกเลข'; end if;
  if p_kind not in ('used','reserved') then raise exception 'ชนิดการออกเลขไม่ถูกต้อง'; end if;
  if coalesce(trim(p_subject), '') = '' then raise exception 'กรุณากรอกเรื่อง'; end if;

  select * into reg from public.sb_registers where id = p_register and active for update;
  if not found then raise exception 'ไม่พบทะเบียนนี้'; end if;
  y := public.sb_year_of(t, reg.year_start_md);

  select coalesce(max(seq), 0) into next_seq from public.sb_numbers
   where register_id = reg.id and year = y and is_test = tst;

  -- เลขแรกของวันใหม่: กันเลขสำรองให้วันทำการก่อนหน้า
  if reg.reserve_per_day > 0 then
    select max(issue_day) into last_day from public.sb_numbers
     where register_id = reg.id and year = y and is_test = tst and status <> 'spare' and status <> 'spare_void';
    if last_day is not null and last_day < t
       and not exists (select 1 from public.sb_numbers where register_id = reg.id and year = y
                       and is_test = tst and spare_for = last_day) then
      for i in 1..reg.reserve_per_day loop
        next_seq := next_seq + 1;
        insert into public.sb_numbers (register_id, year, seq, is_test, status, full_no, issue_day, spare_for)
        values (reg.id, y, next_seq, tst, 'spare', public.sb_format(reg, y, next_seq), last_day, last_day);
      end loop;
    end if;
  end if;

  next_seq := next_seq + 1;
  insert into public.sb_numbers (register_id, year, seq, is_test, status, full_no, subject, party,
                                 doc_date, issue_day, issued_by)
  values (reg.id, y, next_seq, tst, p_kind, public.sb_format(reg, y, next_seq), trim(p_subject),
          coalesce(trim(p_party), ''), coalesce(p_doc_date, t), t, auth.uid())
  returning * into row;

  insert into public.sb_log (number_id, action, detail) values (row.id, p_kind, to_jsonb(row));
  return row;
end $$;

-- =====================================================================
-- ใช้เลขสำรองย้อนหลัง: เลือกวันที่ ระบบให้เลขสำรองว่างที่อยู่ช่วงวันนั้น
-- =====================================================================
create or replace function public.sb_use_spare(p_register int, p_day date, p_subject text,
                                               p_party text, p_reason text)
returns public.sb_numbers
language plpgsql security definer set search_path = public as $$
declare
  reg public.sb_registers;
  tst boolean := (select mode = 'test' from public.sb_settings where id = 1);
  d   date;
  row public.sb_numbers;
begin
  if not public.is_staff() then raise exception 'ไม่มีสิทธิ์ออกเลข'; end if;
  if coalesce(trim(p_subject), '') = '' then raise exception 'กรุณากรอกเรื่อง'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'กรุณาใส่เหตุผลที่ใช้เลขย้อนหลัง'; end if;
  if p_day >= public.sb_today() then raise exception 'เลขสำรองใช้ได้เฉพาะวันที่ผ่านมาแล้ว'; end if;

  select * into reg from public.sb_registers where id = p_register and active for update;
  if not found then raise exception 'ไม่พบทะเบียนนี้'; end if;

  select max(spare_for) into d from public.sb_numbers
   where register_id = reg.id and is_test = tst and spare_for is not null and spare_for <= p_day
     and year = public.sb_year_of(p_day, reg.year_start_md);

  select * into row from public.sb_numbers
   where register_id = reg.id and is_test = tst and spare_for = d and status = 'spare'
   order by seq limit 1 for update;
  if not found then raise exception 'เลขสำรองของวันนั้นหมดแล้ว กรุณาติดต่อธุรการ'; end if;

  update public.sb_numbers set status = 'used', subject = trim(p_subject), party = coalesce(trim(p_party), ''),
         doc_date = p_day, issued_by = auth.uid(), issued_at = now(), reason = trim(p_reason), updated_at = now()
   where id = row.id returning * into row;

  insert into public.sb_log (number_id, action, detail) values (row.id, 'use_spare', to_jsonb(row));
  return row;
end $$;

-- =====================================================================
-- กรอก/แก้รายละเอียด (เจ้าของเลขหรือธุรการ) · เลขจองจะเปลี่ยนเป็นใช้แล้ว
-- =====================================================================
create or replace function public.sb_fill(p_id bigint, p_subject text, p_party text, p_doc_date date)
returns public.sb_numbers
language plpgsql security definer set search_path = public as $$
declare row public.sb_numbers;
begin
  select * into row from public.sb_numbers where id = p_id for update;
  if not found then raise exception 'ไม่พบเลขนี้'; end if;
  if (row.issued_by = auth.uid() or public.sb_is_clerk()) is not true then raise exception 'แก้ได้เฉพาะเลขของตัวเอง'; end if;
  if row.status not in ('used','reserved') then raise exception 'เลขนี้แก้ไม่ได้'; end if;
  if coalesce(trim(p_subject), '') = '' then raise exception 'กรุณากรอกเรื่อง'; end if;

  insert into public.sb_log (number_id, action, detail) values (row.id, 'edit', jsonb_build_object('before', to_jsonb(row)));
  update public.sb_numbers set subject = trim(p_subject), party = coalesce(trim(p_party), ''),
         doc_date = coalesce(p_doc_date, doc_date), status = 'used', updated_at = now()
   where id = p_id returning * into row;
  return row;
end $$;

-- =====================================================================
-- ยกเลิกเลข (เจ้าของหรือธุรการ) · เลขที่ยกเลิกไม่ถูกนำกลับมาใช้
-- =====================================================================
create or replace function public.sb_cancel(p_id bigint, p_reason text)
returns public.sb_numbers
language plpgsql security definer set search_path = public as $$
declare row public.sb_numbers;
begin
  select * into row from public.sb_numbers where id = p_id for update;
  if not found then raise exception 'ไม่พบเลขนี้'; end if;
  if (row.issued_by = auth.uid() or public.sb_is_clerk()) is not true then raise exception 'ยกเลิกได้เฉพาะเลขของตัวเอง'; end if;
  if row.status not in ('used','reserved') then raise exception 'เลขนี้ยกเลิกไม่ได้'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'กรุณาใส่เหตุผลที่ยกเลิก'; end if;

  update public.sb_numbers set status = 'cancelled', cancel_reason = trim(p_reason), updated_at = now()
   where id = p_id returning * into row;
  insert into public.sb_log (number_id, action, detail) values (row.id, 'cancel', jsonb_build_object('reason', p_reason));
  return row;
end $$;

-- ปิดเลขสำรองที่ไม่ใช้ (ธุรการ)
create or replace function public.sb_void_spare(p_id bigint)
returns public.sb_numbers
language plpgsql security definer set search_path = public as $$
declare row public.sb_numbers;
begin
  if not public.sb_is_clerk() then raise exception 'เฉพาะธุรการ'; end if;
  update public.sb_numbers set status = 'spare_void', updated_at = now()
   where id = p_id and status = 'spare' returning * into row;
  if not found then raise exception 'ไม่ใช่เลขสำรองว่าง'; end if;
  insert into public.sb_log (number_id, action) values (row.id, 'void_spare');
  return row;
end $$;

grant execute on function public.sb_issue(int, text, text, text, date)            to authenticated;
grant execute on function public.sb_use_spare(int, date, text, text, text)        to authenticated;
grant execute on function public.sb_fill(bigint, text, text, date)                to authenticated;
grant execute on function public.sb_cancel(bigint, text)                          to authenticated;
grant execute on function public.sb_void_spare(bigint)                            to authenticated;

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
