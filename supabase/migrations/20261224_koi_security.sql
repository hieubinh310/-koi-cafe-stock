-- Chạy sau 2 file 20261223. Không xoá bảng/dữ liệu; chạy lại được.
drop policy if exists koi_profile_read_manager on public.profiles;
create policy koi_profile_read_manager on public.profiles for select to authenticated using (public.koi_is_manager(branch_id));

drop policy if exists koi_adv_pending on public.advance_requests;
create policy koi_adv_pending on public.advance_requests as restrictive for insert to authenticated with check (status='pending' and reviewed_by is null);
drop policy if exists koi_req_pending on public.schedule_requests;
create policy koi_req_pending on public.schedule_requests as restrictive for insert to authenticated with check (status='pending' and reviewed_by is null);

-- Nhân viên chỉ chấm công bằng giờ máy chủ.
drop policy if exists koi_attendance_insert on public.attendance;
create policy koi_attendance_insert on public.attendance for insert to authenticated with check (public.koi_is_manager(branch_id));
create or replace function public.koi_clock() returns text language plpgsql security definer set search_path=public as $$
declare b uuid; r uuid;
begin
  select branch_id into b from profiles where id=auth.uid() for update;
  if b is null then raise exception 'Tài khoản chưa được phân chi nhánh'; end if;
  select id into r from attendance where employee_id=auth.uid() and check_out is null and check_in > now()-interval '18 hours' order by check_in desc limit 1;
  if r is null then
    insert into attendance(branch_id,employee_id,work_date,check_in,created_by) values(b,auth.uid(),(now() at time zone 'Asia/Ho_Chi_Minh')::date,now(),auth.uid());
    return 'Đã vào ca';
  end if;
  update attendance set check_out=now() where id=r;
  return 'Đã ra ca';
end $$;
revoke all on function public.koi_clock() from public, anon;
grant execute on function public.koi_clock() to authenticated;

-- Tồn hệ thống do database lấy, không tin số từ trình duyệt.
create or replace function public.koi_set_system_qty() returns trigger language plpgsql security definer set search_path=public as $$
begin
  new.system_qty := coalesce((select stock from branch_item_stock where branch_id=new.branch_id and item_id=new.item_id for update),0);
  return new;
end $$;
drop trigger if exists trg_koi_system_qty on public.stock_counts;
create trigger trg_koi_system_qty before insert on public.stock_counts for each row execute function public.koi_set_system_qty();

create table if not exists public.audit_logs(
  id bigint generated always as identity primary key, table_name text not null, row_id uuid, action text not null,
  branch_id uuid, old_data jsonb, new_data jsonb, actor uuid, created_at timestamptz not null default now());
alter table public.audit_logs enable row level security;
revoke insert, update, delete on public.audit_logs from anon, authenticated;
drop policy if exists koi_audit_read on public.audit_logs;
create policy koi_audit_read on public.audit_logs for select to authenticated using (public.koi_is_manager(branch_id));
create or replace function public.koi_audit() returns trigger language plpgsql security definer set search_path=public as $$
declare o jsonb; n jsonb;
begin
  if tg_op<>'INSERT' then o:=to_jsonb(old); end if;
  if tg_op<>'DELETE' then n:=to_jsonb(new); end if;
  insert into audit_logs(table_name,row_id,action,branch_id,old_data,new_data,actor)
  values(tg_table_name,(coalesce(n,o)->>'id')::uuid,tg_op,(coalesce(n,o)->>'branch_id')::uuid,o,n,auth.uid());
  return null;
end $$;
do $$ declare t text; begin
  foreach t in array array['shift_reports','shift_expenses','attendance','work_schedules','payroll_summaries','advance_requests'] loop
    execute format('drop trigger if exists trg_koi_audit on public.%I',t);
    execute format('create trigger trg_koi_audit after insert or update or delete on public.%I for each row execute function public.koi_audit()',t);
  end loop;
end $$;

-- Phiếu lương đã chốt: chỉ owner được sửa.
create or replace function public.koi_lock_payroll() returns trigger language plpgsql security definer set search_path=public as $$
begin
  if old.status<>'draft' and not exists(select 1 from profiles where id=auth.uid() and role='owner') then raise exception 'Phiếu lương đã chốt'; end if;
  return new;
end $$;
drop trigger if exists trg_koi_lock_payroll on public.payroll_summaries;
create trigger trg_koi_lock_payroll before update on public.payroll_summaries for each row execute function public.koi_lock_payroll();
