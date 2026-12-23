-- Chạy MỘT lần sau 20261225 (chạy lại cũng an toàn). Không xoá dữ liệu.
alter table profiles add column if not exists code text unique, add column if not exists phone text, add column if not exists position text,
 add column if not exists start_date date, add column if not exists end_date date, add column if not exists active boolean not null default true;
alter table branches add column if not exists phone text;
update branches set phone=case name when 'CN Bảo Bình' then '0896747284' when 'CN Bảo Hoà' then '0986575217' when 'CN Long Giao' then '0979457217' else phone end;

create or replace function koi_active() returns boolean language sql stable security definer set search_path=public as $$
 select exists(select 1 from profiles where id=auth.uid() and active) $$;
create or replace function koi_is_manager(p_branch uuid) returns boolean language sql stable security definer set search_path=public as $$
 select exists(select 1 from profiles p where p.id=auth.uid() and p.active and (p.role='owner' or (p.role='manager' and p.branch_id=p_branch))) $$;

create or replace function koi_save_employee(p_email text, p jsonb) returns void language plpgsql security definer set search_path=public as $$
declare i uuid:=nullif(p->>'id','')::uuid; o boolean:=coalesce(koi_is_manager(null),false); t profiles;
begin
 if i is null then
  if not o then raise exception 'Chỉ Admin được liên kết tài khoản mới'; end if;
  select id into i from auth.users where lower(email)=lower(trim(p_email));
  if i is null then raise exception 'Chưa có tài khoản với email này'; end if;
  if exists(select 1 from profiles where id=i) then raise exception 'Tài khoản đã có hồ sơ'; end if;
  insert into profiles(id,branch_id) values(i,nullif(p->>'branch_id','')::uuid);
 end if;
 select * into t from profiles where id=i for update;
 if not o and not (coalesce(koi_is_manager(t.branch_id),false) and t.role='staff') then raise exception 'Không có quyền'; end if;
 if i=auth.uid() and (p->>'active'='false' or coalesce(p->>'role',t.role)<>t.role) then raise exception 'Không thể tự khoá hoặc đổi quyền của mình'; end if;
 update profiles set full_name=p->>'full_name', code=nullif(p->>'code',''), phone=p->>'phone', position=p->>'position',
  start_date=nullif(p->>'start_date','')::date, end_date=nullif(p->>'end_date','')::date, active=coalesce((p->>'active')::boolean,true),
  role=case when o then coalesce(nullif(p->>'role',''),t.role) else t.role end,
  branch_id=case when o then nullif(p->>'branch_id','')::uuid else t.branch_id end where id=i;
 update employee_pay set branch_id=(select branch_id from profiles where id=i) where employee_id=i and exists(select 1 from profiles where id=i and branch_id is not null);
end $$;

-- Lịch
alter table work_schedules add column if not exists status text not null default 'published' check(status in ('draft','pending','published')), add column if not exists emp_name text;
alter table work_schedules alter column status set default 'draft';
update work_schedules w set emp_name=p.full_name from profiles p where p.id=w.employee_id and w.emp_name is null;
create table if not exists availability(id uuid primary key default gen_random_uuid(), branch_id uuid not null references branches(id),
 employee_id uuid not null references auth.users(id), work_date date not null, from_time time not null, to_time time not null check(to_time>from_time), unique(employee_id,work_date,from_time));
alter table availability enable row level security;
drop policy if exists av_all on availability;
create policy av_all on availability for all to authenticated using(employee_id=auth.uid() or koi_is_manager(branch_id))
 with check(koi_is_manager(branch_id) or (employee_id=auth.uid() and branch_id=(select branch_id from profiles where id=auth.uid())));
drop policy if exists koi_schedules_read on work_schedules;
create policy koi_schedules_read on work_schedules for select to authenticated using(koi_is_manager(branch_id) or (status='published' and (employee_id=auth.uid() or branch_id=(select branch_id from profiles where id=auth.uid()))));
create or replace function koi_sched_check() returns trigger language plpgsql security definer set search_path=public as $$
begin
 if new.end_time<=new.start_time then raise exception 'Giờ kết thúc phải sau giờ bắt đầu'; end if;
 if exists(select 1 from work_schedules where id<>new.id and employee_id=new.employee_id and work_date=new.work_date and start_time<new.end_time and end_time>new.start_time) then raise exception 'Trùng lịch'; end if;
 select full_name into new.emp_name from profiles where id=new.employee_id;
 if coalesce(current_setting('koi.publish',true),'')<>'1' then
  if tg_op='INSERT' and new.status='published' then new.status:='draft'; end if;
  if tg_op='UPDATE' and (new.status='published') and (old.status<>'published' or (new.employee_id,new.work_date,new.start_time,new.end_time) is distinct from (old.employee_id,old.work_date,old.start_time,old.end_time)) then new.status:='draft'; end if;
 end if;
 return new;
end $$;
drop trigger if exists trg_koi_sched on work_schedules;
create trigger trg_koi_sched before insert or update on work_schedules for each row execute function koi_sched_check();
create or replace function koi_publish(p_branch uuid,p_monday date) returns void language plpgsql security definer set search_path=public as $$
begin
 if not coalesce(koi_is_manager(p_branch),false) then raise exception 'Không có quyền'; end if;
 if exists(select 1 from generate_series(0,6) d, (values('06:00'::time,'12:00'::time),('12:00','22:30')) s(a,b)
  where (select count(distinct employee_id) from work_schedules where branch_id=p_branch and work_date=p_monday+d and start_time<=a and end_time>=b)<2)
 then raise exception 'Còn ca chưa đủ người, chưa thể công bố'; end if;
 perform set_config('koi.publish','1',true);
 update work_schedules set status='published' where branch_id=p_branch and work_date between p_monday and p_monday+6;
 perform set_config('koi.publish','',true);
end $$;

-- Chuyển kho: chỉ ghi qua hàm, mỗi bước khoá dòng phiếu.
create table if not exists transfers(id uuid primary key default gen_random_uuid(), code bigint generated always as identity unique,
 from_branch uuid not null references branches(id), to_branch uuid not null references branches(id) check(to_branch<>from_branch),
 item_id uuid not null references inventory_items(id), qty numeric not null check(qty>0), reason text not null,
 status text not null default 'pending' check(status in ('pending','shipping','received','rejected','cancelled')),
 created_by uuid, created_at timestamptz default now(), sent_by uuid, sent_at timestamptz, closed_by uuid, closed_at timestamptz);
alter table transfers enable row level security;
revoke insert,update,delete on transfers from anon,authenticated;
drop policy if exists tr_read on transfers;
create policy tr_read on transfers for select to authenticated using(koi_is_manager(from_branch) or koi_is_manager(to_branch));
create or replace function koi_transfer(p_action text,p_id uuid default null,p jsonb default '{}') returns void language plpgsql security definer set search_path=public as $$
declare t transfers;
begin
 if p_action='create' then
  if not coalesce(koi_is_manager((p->>'from_branch')::uuid),false) then raise exception 'Không có quyền'; end if;
  if coalesce((select stock from branch_item_stock where branch_id=(p->>'from_branch')::uuid and item_id=(p->>'item_id')::uuid),0) < (p->>'qty')::numeric then raise exception 'Không đủ tồn kho'; end if;
  insert into transfers(from_branch,to_branch,item_id,qty,reason,created_by) values((p->>'from_branch')::uuid,(p->>'to_branch')::uuid,(p->>'item_id')::uuid,(p->>'qty')::numeric,p->>'reason',auth.uid()); return;
 end if;
 select * into t from transfers where id=p_id for update;
 if not coalesce(koi_is_manager(case when p_action in ('ship','cancel') then t.from_branch else t.to_branch end),false) then raise exception 'Không có quyền'; end if;
 if t.status <> (case when p_action in ('ship','cancel') then 'pending' else 'shipping' end) then raise exception 'Phiếu đã đổi trạng thái'; end if;
 if p_action<>'cancel' then
  insert into stock_movements(branch_id,item_id,type,quantity,note,created_by)
  values(case when p_action='receive' then t.to_branch else t.from_branch end, t.item_id, case when p_action='ship' then 'out' else 'in' end, t.qty, 'Chuyển kho #'||t.code||' '||p_action, auth.uid());
 end if;
 if p_action='ship' then update transfers set status='shipping',sent_by=auth.uid(),sent_at=now() where id=t.id;
 else update transfers set status=case p_action when 'receive' then 'received' when 'reject' then 'rejected' when 'cancel' then 'cancelled' end,closed_by=auth.uid(),closed_at=now() where id=t.id; end if;
end $$;
revoke all on function koi_save_employee(text,jsonb), koi_publish(uuid,date), koi_transfer(text,uuid,jsonb) from public,anon;
grant execute on function koi_save_employee(text,jsonb), koi_publish(uuid,date), koi_transfer(text,uuid,jsonb) to authenticated;

create or replace function koi_block_inactive() returns trigger language plpgsql as $$
begin if auth.uid() is not null and not koi_active() then raise exception 'Tài khoản đã bị khoá'; end if; return new; end $$;
drop trigger if exists trg_koi_inactive on attendance;
create trigger trg_koi_inactive before insert or update on attendance for each row execute function koi_block_inactive();
drop trigger if exists trg_koi_audit on profiles;
create trigger trg_koi_audit after insert or update on profiles for each row execute function koi_audit();
drop trigger if exists trg_koi_audit on transfers;
create trigger trg_koi_audit after insert or update on transfers for each row execute function koi_audit();
do $$ declare t text; begin for t in select tablename from pg_tables where schemaname='public' and rowsecurity loop
 execute format('drop policy if exists koi_active_only on %I',t);
 execute format('create policy koi_active_only on %I as restrictive for all to authenticated using(koi_active()) with check(koi_active())',t);
end loop; end $$;
