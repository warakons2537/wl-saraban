-- =====================================================================
--  WL Saraban · ส่วนที่ 1.1 แนบไฟล์ลง Drive + ชั้นความลับ
--  รันหลัง supabase/saraban.sql · รันซ้ำได้ (ไม่ลบข้อมูลเดิม)
--  ถ้ารัน saraban.sql ซ้ำภายหลัง ให้รันไฟล์นี้ซ้ำด้วยทุกครั้ง
-- =====================================================================

-- 1) ชั้นความลับของแต่ละเลข + จำนวนไฟล์ (นับอัตโนมัติ ให้ทุกคนเห็นว่ามีไฟล์แม้เปิดไม่ได้)
alter table public.sb_numbers add column if not exists secrecy text not null default 'normal'
  check (secrecy in ('normal','secret','very_secret','top_secret'));
alter table public.sb_numbers add column if not exists files int not null default 0;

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
-- ออกเลข / ใช้เลขสำรอง: เพิ่มพารามิเตอร์ชั้นความลับ (ครูผู้ออกเลขเลือกได้)
-- ลบ signature เดิมแล้วสร้างใหม่
-- =====================================================================
drop function if exists public.sb_issue(int, text, text, text, date);
drop function if exists public.sb_use_spare(int, date, text, text, text);

create or replace function public.sb_issue(p_register int, p_kind text, p_subject text,
                                           p_party text default '', p_doc_date date default null,
                                           p_secrecy text default 'normal')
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
  if coalesce(p_secrecy, 'normal') not in ('normal','secret','very_secret','top_secret') then raise exception 'ชั้นความลับไม่ถูกต้อง'; end if;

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
                                 doc_date, issue_day, issued_by, secrecy)
  values (reg.id, y, next_seq, tst, p_kind, public.sb_format(reg, y, next_seq), trim(p_subject),
          coalesce(trim(p_party), ''), coalesce(p_doc_date, t), t, auth.uid(), coalesce(p_secrecy, 'normal'))
  returning * into row;

  insert into public.sb_log (number_id, action, detail) values (row.id, p_kind, to_jsonb(row));
  return row;
end $$;

create or replace function public.sb_use_spare(p_register int, p_day date, p_subject text,
                                               p_party text, p_reason text,
                                               p_secrecy text default 'normal')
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
  if coalesce(p_secrecy, 'normal') not in ('normal','secret','very_secret','top_secret') then raise exception 'ชั้นความลับไม่ถูกต้อง'; end if;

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
         doc_date = p_day, issued_by = auth.uid(), issued_at = now(), reason = trim(p_reason),
         secrecy = coalesce(p_secrecy, 'normal'), updated_at = now()
   where id = row.id returning * into row;

  insert into public.sb_log (number_id, action, detail) values (row.id, 'use_spare', to_jsonb(row));
  return row;
end $$;

-- =====================================================================
-- สิทธิ์เรียกฟังก์ชัน
-- =====================================================================
grant execute on function public.sb_issue(int, text, text, text, date, text)        to authenticated;
grant execute on function public.sb_use_spare(int, date, text, text, text, text)    to authenticated;
grant execute on function public.sb_is_director()                                   to authenticated;
grant execute on function public.sb_can_open(bigint)                                to authenticated;
grant execute on function public.sb_can_attach(bigint)                              to authenticated;
grant execute on function public.sb_delete_file(bigint)                             to authenticated;
grant execute on function public.sb_set_access(bigint, text, uuid[])                to authenticated;
-- บันทึกไฟล์ได้เฉพาะ Edge Function (ตรวจกับ Drive แล้วเท่านั้น)
revoke execute on function public.sb_add_file(bigint, text, text, text, bigint, uuid) from public, anon, authenticated;
grant  execute on function public.sb_add_file(bigint, text, text, text, bigint, uuid) to service_role;
revoke execute on function public.sb_files_count() from public, anon, authenticated;
