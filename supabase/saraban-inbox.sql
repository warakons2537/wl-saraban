-- =====================================================================
--  WL Saraban · ส่วนที่ 2 รับหนังสือ + ส่งถึงครู + รับทราบ (แจ้งเตือนในแอป · ยังไม่มี LINE)
--  รันหลัง saraban.sql และ saraban-files.sql · รันซ้ำได้ (ไม่ลบข้อมูลเดิม)
--  ถ้ารัน saraban.sql หรือ saraban-files.sql ซ้ำภายหลัง ให้รันไฟล์นี้ซ้ำด้วยทุกครั้ง
-- =====================================================================

-- 1) ทะเบียนรับ: ลงรับได้เฉพาะธุรการผ่านหน้า "หนังสือรับ"
alter table public.sb_registers add column if not exists incoming boolean not null default false;
update public.sb_registers set incoming = true
 where name = 'หนังสือรับ' and not exists (select 1 from public.sb_registers where incoming);

-- 2) ข้อมูลการรับของแต่ละเลขรับ (1 ต่อ 1 กับ sb_numbers)
create table if not exists public.sb_inbox (
  number_id  bigint primary key references public.sb_numbers(id) on delete cascade,
  ref_no     text not null default '',            -- เลขที่หนังสือต้นทาง เช่น ศธ 04xxx/ว123
  urgency    text not null default 'normal' check (urgency in ('normal','urgent','very_urgent','most_urgent')),
  due_date   date,                                -- กำหนดส่ง/ดำเนินการ (ถ้ามี)
  state      text not null default 'new' check (state in ('new','director','sent')),  -- ลงรับแล้ว / รอ ผอ. / ส่งแล้ว
  clerk_note text not null default '',            -- ธุรการเสนอ
  order_text text not null default '',            -- ข้อความเกษียณ/สั่งการของ ผอ.
  ordered_by uuid references public.profiles(id),
  ordered_at timestamptz,
  sent_by    uuid references public.profiles(id),
  sent_at    timestamptz
);
create index if not exists sb_inbox_state on public.sb_inbox (state);

-- 3) ผู้รับแต่ละฉบับ + สถานะเปิด/รับทราบ
create table if not exists public.sb_recipients (
  number_id bigint not null references public.sb_numbers(id) on delete cascade,
  user_id   uuid   not null references public.profiles(id) on delete cascade,
  sent_by   uuid references public.profiles(id),
  sent_at   timestamptz not null default now(),
  read_at   timestamptz,
  ack_at    timestamptz,
  primary key (number_id, user_id)
);
create index if not exists sb_recipients_user on public.sb_recipients (user_id, ack_at);

-- =====================================================================
-- สิทธิ์
-- =====================================================================
-- เปิดไฟล์ได้ไหม: เหมือนส่วน 1.1 + ผู้รับหนังสือนับเป็น "คนที่มีชื่อในหนังสือ"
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
      or (r.named    and (exists (select 1 from public.sb_number_people where number_id = p_id and user_id = auth.uid())
                          or exists (select 1 from public.sb_recipients where number_id = p_id and user_id = auth.uid())));
end $$;

-- เลขในทะเบียนรับ ออกได้เฉพาะธุรการ (กันครูออกเลขรับเองจากหน้าออกเลข)
create or replace function public.sb_incoming_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status in ('used','reserved')
     and exists (select 1 from public.sb_registers where id = new.register_id and incoming)
     and auth.uid() is not null and not public.sb_is_clerk() then
    raise exception 'เลขทะเบียนรับ ธุรการเป็นผู้ลงรับ';
  end if;
  return new;
end $$;
drop trigger if exists sb_incoming_guard on public.sb_numbers;
create trigger sb_incoming_guard before insert or update of status on public.sb_numbers
  for each row execute function public.sb_incoming_guard();

alter table public.sb_inbox      enable row level security;
alter table public.sb_recipients enable row level security;

-- ข้อมูลรับ/ข้อความเกษียณ: ธุรการ ผอ. ผู้รับ และคนที่เปิดหนังสือนั้นได้ · เขียนผ่านฟังก์ชันเท่านั้น
-- (ผู้รับต้องเห็นข้อความเกษียณเสมอ แม้หนังสือลับที่ตั้งไม่ให้ "คนที่มีชื่อ" เปิดไฟล์)
drop policy if exists sb_inbox_read on public.sb_inbox;
create policy sb_inbox_read on public.sb_inbox for select
  using (public.sb_is_clerk() or public.sb_is_director()
         or exists (select 1 from public.sb_recipients r where r.number_id = sb_inbox.number_id and r.user_id = auth.uid())
         or public.sb_can_open(number_id));

-- ผู้รับ: ตัวเอง + ธุรการ + ผอ.
drop policy if exists sb_recipients_read on public.sb_recipients;
create policy sb_recipients_read on public.sb_recipients for select
  using (user_id = auth.uid() or public.sb_is_clerk() or public.sb_is_director());

-- =====================================================================
-- ลงรับหนังสือ (ธุรการ) · ใช้ sb_issue ออกเลขรับ แล้วบันทึกข้อมูลการรับ
-- =====================================================================
create or replace function public.sb_receive(p_subject text, p_from text, p_ref_no text, p_doc_date date,
                                             p_urgency text default 'normal', p_due date default null,
                                             p_secrecy text default 'normal', p_register int default null)
returns public.sb_numbers
language plpgsql security definer set search_path = public as $$
declare reg int; row public.sb_numbers;
begin
  if not public.sb_is_clerk() then raise exception 'ลงรับหนังสือได้เฉพาะธุรการ'; end if;
  if coalesce(p_urgency, 'normal') not in ('normal','urgent','very_urgent','most_urgent') then raise exception 'ระดับความเร่งด่วนไม่ถูกต้อง'; end if;
  select id into reg from public.sb_registers
   where incoming and active and (p_register is null or id = p_register) order by sort, id limit 1;
  if reg is null then raise exception 'ยังไม่ได้ตั้งทะเบียนรับ (หน้าตั้งค่า)'; end if;

  row := public.sb_issue(reg, 'used', p_subject, p_from, p_doc_date, p_secrecy);
  insert into public.sb_inbox (number_id, ref_no, urgency, due_date)
  values (row.id, coalesce(trim(p_ref_no), ''), coalesce(p_urgency, 'normal'), p_due);
  insert into public.sb_log (number_id, action, detail)
  values (row.id, 'receive', jsonb_build_object('ref_no', p_ref_no, 'urgency', p_urgency, 'due', p_due));
  return row;
end $$;

-- แก้ข้อมูลการรับ (ธุรการ) · เรื่อง/จาก/วันที่ แก้ด้วย sb_fill เดิม
create or replace function public.sb_receive_edit(p_id bigint, p_ref_no text, p_urgency text, p_due date)
returns public.sb_inbox
language plpgsql security definer set search_path = public as $$
declare b public.sb_inbox;
begin
  if not public.sb_is_clerk() then raise exception 'เฉพาะธุรการ'; end if;
  if p_urgency not in ('normal','urgent','very_urgent','most_urgent') then raise exception 'ระดับความเร่งด่วนไม่ถูกต้อง'; end if;
  update public.sb_inbox set ref_no = coalesce(trim(p_ref_no), ''), urgency = p_urgency, due_date = p_due
   where number_id = p_id returning * into b;
  if not found then raise exception 'ไม่ใช่หนังสือรับ'; end if;
  insert into public.sb_log (number_id, action, detail) values (p_id, 'receive_edit', to_jsonb(b));
  return b;
end $$;

-- เสนอ ผอ. เกษียณก่อนส่ง (ธุรการ)
create or replace function public.sb_to_director(p_id bigint, p_note text)
returns public.sb_inbox
language plpgsql security definer set search_path = public as $$
declare b public.sb_inbox;
begin
  if not public.sb_is_clerk() then raise exception 'เฉพาะธุรการ'; end if;
  update public.sb_inbox set state = 'director', clerk_note = coalesce(trim(p_note), '')
   where number_id = p_id and state <> 'sent' returning * into b;
  if not found then raise exception 'หนังสือนี้ส่งแล้วหรือไม่ใช่หนังสือรับ'; end if;
  insert into public.sb_log (number_id, action, detail) values (p_id, 'to_director', jsonb_build_object('note', p_note));
  return b;
end $$;

-- ส่งถึงครู (ธุรการ หรือ ผอ.) · ส่งเพิ่มภายหลังได้ (คนที่ส่งแล้วคงเดิม)
-- p_order: ข้อความเกษียณ บันทึกเฉพาะเมื่อ ผอ./ผู้ดูแลเป็นผู้ส่ง (null = ไม่เปลี่ยน)
create or replace function public.sb_send(p_id bigint, p_people uuid[], p_order text default null)
returns public.sb_inbox
language plpgsql security definer set search_path = public as $$
declare b public.sb_inbox; boss boolean := public.sb_is_director() or public.sb_is_admin(); n int;
begin
  if not (public.sb_is_clerk() or public.sb_is_director()) then raise exception 'ส่งหนังสือได้เฉพาะธุรการหรือ ผอ.'; end if;
  select * into b from public.sb_inbox where number_id = p_id for update;
  if not found then raise exception 'ไม่ใช่หนังสือรับ'; end if;
  if exists (select 1 from public.sb_numbers where id = p_id and status <> 'used') then raise exception 'เลขนี้ถูกยกเลิกแล้ว'; end if;

  insert into public.sb_recipients (number_id, user_id, sent_by)
  select distinct p_id, u, auth.uid() from unnest(coalesce(p_people, '{}')) u
   where exists (select 1 from public.profiles where id = u)
  on conflict do nothing;
  get diagnostics n = row_count;
  if n = 0 and b.state = 'sent' and p_order is null then raise exception 'ยังไม่ได้เลือกผู้รับใหม่'; end if;
  if n = 0 and b.state <> 'sent' and not exists (select 1 from public.sb_recipients where number_id = p_id) then
    raise exception 'กรุณาเลือกผู้รับอย่างน้อย 1 คน';
  end if;

  update public.sb_inbox set state = 'sent',
         sent_by = coalesce(sent_by, auth.uid()), sent_at = coalesce(sent_at, now()),
         order_text = case when boss and p_order is not null then trim(p_order) else order_text end,
         ordered_by = case when boss and p_order is not null then auth.uid() else ordered_by end,
         ordered_at = case when boss and p_order is not null then now() else ordered_at end
   where number_id = p_id returning * into b;
  insert into public.sb_log (number_id, action, detail)
  values (p_id, 'send', jsonb_build_object('people', coalesce(p_people, '{}'), 'order', p_order));
  return b;
end $$;

-- ถอนผู้รับที่ส่งผิด (ธุรการ ผอ.) · ถอนไม่ได้ถ้ารับทราบแล้ว
create or replace function public.sb_unsend(p_id bigint, p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (public.sb_is_clerk() or public.sb_is_director()) then raise exception 'เฉพาะธุรการหรือ ผอ.'; end if;
  delete from public.sb_recipients where number_id = p_id and user_id = p_user and ack_at is null;
  if not found then raise exception 'ถอนไม่ได้ (รับทราบแล้วหรือไม่ได้ส่งถึงคนนี้)'; end if;
  insert into public.sb_log (number_id, action, detail) values (p_id, 'unsend', jsonb_build_object('user', p_user));
end $$;

-- ผู้รับเปิดอ่าน / รับทราบ
create or replace function public.sb_read(p_id bigint) returns void
language sql security definer set search_path = public as $$
  update public.sb_recipients set read_at = now()
   where number_id = p_id and user_id = auth.uid() and read_at is null
$$;
create or replace function public.sb_ack(p_id bigint) returns public.sb_recipients
language plpgsql security definer set search_path = public as $$
declare x public.sb_recipients;
begin
  update public.sb_recipients set ack_at = coalesce(ack_at, now()), read_at = coalesce(read_at, now())
   where number_id = p_id and user_id = auth.uid() returning * into x;
  if not found then raise exception 'หนังสือนี้ไม่ได้ส่งถึงคุณ'; end if;
  insert into public.sb_log (number_id, action) values (p_id, 'ack');
  return x;
end $$;

create or replace function public.sb_test_mode() returns boolean
language sql stable security definer set search_path = public as $$
  select mode = 'test' from public.sb_settings where id = 1
$$;

-- จำนวนงานค้างสำหรับจุดแดงบนเมนู (เฉพาะโหมดปัจจุบัน): หนังสือรอรับทราบของฉัน · หนังสือรอ ผอ. · หนังสือลงรับแล้วยังไม่ส่ง
create or replace function public.sb_counts() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'inbox',    (select count(*) from public.sb_recipients r join public.sb_numbers n on n.id = r.number_id
                  where r.user_id = auth.uid() and r.ack_at is null and n.status = 'used' and n.is_test = public.sb_test_mode()),
    'urgent',   (select count(*) from public.sb_recipients r join public.sb_inbox b using (number_id)
                  join public.sb_numbers n on n.id = r.number_id
                  where r.user_id = auth.uid() and r.ack_at is null and n.status = 'used' and n.is_test = public.sb_test_mode() and b.urgency <> 'normal'),
    'director', case when public.sb_is_director() or public.sb_is_admin() then
                  (select count(*) from public.sb_inbox b join public.sb_numbers n on n.id = b.number_id
                    where b.state = 'director' and n.status = 'used' and n.is_test = public.sb_test_mode()) else 0 end,
    'unsent',   case when public.sb_is_clerk() then
                  (select count(*) from public.sb_inbox b join public.sb_numbers n on n.id = b.number_id
                    where b.state = 'new' and n.status = 'used' and n.is_test = public.sb_test_mode()) else 0 end)
  where public.is_staff()
$$;

-- =====================================================================
-- สิทธิ์เรียกฟังก์ชัน
-- =====================================================================
grant execute on function public.sb_receive(text, text, text, date, text, date, text, int) to authenticated;
grant execute on function public.sb_receive_edit(bigint, text, text, date)               to authenticated;
grant execute on function public.sb_to_director(bigint, text)                            to authenticated;
grant execute on function public.sb_send(bigint, uuid[], text)                           to authenticated;
grant execute on function public.sb_unsend(bigint, uuid)                                 to authenticated;
grant execute on function public.sb_read(bigint)                                         to authenticated;
grant execute on function public.sb_ack(bigint)                                          to authenticated;
grant execute on function public.sb_test_mode()                                         to authenticated;
grant execute on function public.sb_counts()                                             to authenticated;
revoke execute on function public.sb_incoming_guard() from public, anon, authenticated;
