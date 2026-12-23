-- KOI KAFE SAFE ADDITIVE MIGRATION
-- Replaces the earlier draft migration. Run once in Supabase SQL Editor after backup.
-- Preserves existing users, inventory rows, stock values, movements and counts.
-- IMPORTANT: inventory_items.stock is a legacy shared balance. It is NOT copied
-- into every branch because doing so would multiply the real stock. See README.

create extension if not exists pgcrypto;

-- Keep branch UUIDs and all existing foreign keys.
update public.branches set name = 'CN Bảo Bình' where name = 'Chi nhánh 1';
update public.branches set name = 'CN Bảo Hoà' where name = 'Chi nhánh 2';
update public.branches set name = 'CN Long Giao' where name = 'Chi nhánh 3';

-- Preserve the old shared stock as a one-time snapshot for later manual allocation.
create table if not exists public.koi_legacy_stock_snapshot (
  item_id uuid primary key references public.inventory_items(id) on delete restrict,
  item_name text not null,
  legacy_stock numeric not null,
  captured_at timestamptz not null default now(),
  allocated boolean not null default false,
  allocation_note text
);
insert into public.koi_legacy_stock_snapshot(item_id,item_name,legacy_stock)
select id,name,stock from public.inventory_items
on conflict (item_id) do nothing;

-- New branch balances start empty. Existing shared stock remains untouched above.
create table if not exists public.branch_item_stock (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches(id) on delete cascade,
  item_id uuid not null references public.inventory_items(id) on delete cascade,
  stock numeric not null default 0 check (stock >= 0),
  updated_at timestamptz not null default now(),
  unique(branch_id,item_id)
);

-- Existing operational tables: create only when absent; do not drop/recreate data.
create table if not exists public.shift_reports (
 id uuid primary key default gen_random_uuid(), branch_id uuid not null references public.branches(id),
 report_date date not null, shift_name text not null, revenue numeric not null default 0,
 order_count integer not null default 0, note text, created_by uuid references auth.users(id), created_at timestamptz not null default now()
);
create table if not exists public.work_schedules (
 id uuid primary key default gen_random_uuid(), branch_id uuid not null references public.branches(id),
 employee_id uuid not null references auth.users(id), work_date date not null, start_time time not null, end_time time not null,
 note text, created_by uuid references auth.users(id), created_at timestamptz not null default now()
);
create table if not exists public.attendance (
 id uuid primary key default gen_random_uuid(), branch_id uuid not null references public.branches(id),
 employee_id uuid not null references auth.users(id), work_date date not null, check_in timestamptz, check_out timestamptz,
 note text, edited_by uuid references auth.users(id), created_by uuid references auth.users(id), created_at timestamptz not null default now()
);
create table if not exists public.shift_expenses (
 id uuid primary key default gen_random_uuid(), branch_id uuid not null references public.branches(id),
 expense_date date not null, shift_name text not null, description text not null, amount numeric not null default 0,
 receipt_note text, created_by uuid references auth.users(id), created_at timestamptz not null default now()
);
create table if not exists public.advance_requests (
 id uuid primary key default gen_random_uuid(), branch_id uuid not null references public.branches(id),
 employee_id uuid not null references auth.users(id), amount numeric not null check(amount>0), reason text,
 status text not null default 'pending' check(status in ('pending','approved','rejected')),
 manager_note text, reviewed_by uuid references auth.users(id), reviewed_at timestamptz, created_at timestamptz not null default now()
);
create table if not exists public.schedule_requests (
 id uuid primary key default gen_random_uuid(), branch_id uuid not null references public.branches(id),
 employee_id uuid not null references auth.users(id), request_type text not null,
 requested_date date not null, requested_start time, requested_end time, reason text,
 status text not null default 'pending' check(status in ('pending','approved','rejected')),
 manager_note text, reviewed_by uuid references auth.users(id), reviewed_at timestamptz, created_at timestamptz not null default now()
);
create table if not exists public.availability_requests (
 id uuid primary key default gen_random_uuid(), branch_id uuid not null references public.branches(id),
 employee_id uuid not null references auth.users(id), week_start date not null, weekday text not null,
 availability text not null check(availability in ('Cả ngày','Buổi sáng','Buổi chiều','Buổi tối','Bận cả ngày')),
 note text, created_by uuid references auth.users(id), created_at timestamptz not null default now()
);
create table if not exists public.violations (
 id uuid primary key default gen_random_uuid(), branch_id uuid not null references public.branches(id),
 employee_id uuid not null references auth.users(id), violation_date date not null, category text not null,
 description text, severity text not null default 'minor' check(severity in ('minor','medium','serious')),
 deduction_amount numeric not null default 0, created_by uuid references auth.users(id), created_at timestamptz not null default now()
);
create table if not exists public.payroll_summaries (
 id uuid primary key default gen_random_uuid(), branch_id uuid not null references public.branches(id),
 employee_id uuid not null references auth.users(id), period_start date not null, period_end date not null,
 employment_type text not null check(employment_type in ('Thử việc','Chính thức')),
 probation_start date, official_start date, hours_worked numeric not null default 0,
 hourly_rate numeric not null default 0, bonus_amount numeric not null default 0,
 deduction_amount numeric not null default 0, advance_amount numeric not null default 0,
 net_amount numeric generated always as (hours_worked*hourly_rate+bonus_amount-deduction_amount-advance_amount) stored,
 status text not null default 'draft' check(status in ('draft','confirmed','paid')),
 note text, created_by uuid references auth.users(id), created_at timestamptz not null default now(),
 check(period_end >= period_start)
);
create table if not exists public.payroll_adjustments (
 id uuid primary key default gen_random_uuid(), payroll_id uuid not null references public.payroll_summaries(id) on delete cascade,
 label text not null, amount numeric not null, adjustment_type text not null check(adjustment_type in ('bonus','deduction')),
 created_by uuid references auth.users(id), created_at timestamptz not null default now()
);

-- Branch-aware manager check. SECURITY DEFINER avoids recursive profile RLS.
create or replace function public.koi_is_manager(p_branch uuid)
returns boolean language sql stable security definer set search_path=public,auth as $$
 select exists (
   select 1 from public.profiles p
   where p.id = auth.uid() and p.role in ('owner','manager')
     and (p.role='owner' or p.branch_id=p_branch)
 );
$$;
revoke all on function public.koi_is_manager(uuid) from public;
grant execute on function public.koi_is_manager(uuid) to authenticated;

-- Stock movements affect only the selected branch balance; legacy shared stock is retained.
create or replace function public.apply_stock_movement()
returns trigger language plpgsql security definer set search_path=public as $$
declare current_stock numeric;
begin
  insert into public.branch_item_stock(branch_id,item_id,stock)
  values(new.branch_id,new.item_id,0) on conflict(branch_id,item_id) do nothing;
  select stock into current_stock from public.branch_item_stock
    where branch_id=new.branch_id and item_id=new.item_id for update;
  if new.type='out' and current_stock < new.quantity then
    raise exception 'Không đủ tồn kho tại chi nhánh';
  end if;
  update public.branch_item_stock
    set stock = case when new.type='in' then stock+new.quantity else stock-new.quantity end,
        updated_at=now()
    where branch_id=new.branch_id and item_id=new.item_id;
  return new;
end; $$;
drop trigger if exists trg_apply_stock_movement on public.stock_movements;
create trigger trg_apply_stock_movement before insert on public.stock_movements
for each row execute function public.apply_stock_movement();

create or replace function public.apply_stock_count()
returns trigger language plpgsql security definer set search_path=public as $$
begin
  insert into public.branch_item_stock(branch_id,item_id,stock)
  values(new.branch_id,new.item_id,new.actual_qty)
  on conflict(branch_id,item_id) do update set stock=excluded.stock,updated_at=now();
  return new;
end; $$;
drop trigger if exists trg_apply_stock_count on public.stock_counts;
create trigger trg_apply_stock_count after insert on public.stock_counts
for each row execute function public.apply_stock_count();

-- Enable RLS on all relevant tables.
alter table public.branches enable row level security;
alter table public.profiles enable row level security;
alter table public.inventory_items enable row level security;
alter table public.stock_movements enable row level security;
alter table public.stock_counts enable row level security;
do $$ declare t text; begin
 foreach t in array array['branch_item_stock','koi_legacy_stock_snapshot','shift_reports','work_schedules','attendance','shift_expenses','advance_requests','schedule_requests','availability_requests','violations','payroll_summaries','payroll_adjustments'] loop
   execute format('alter table public.%I enable row level security',t);
 end loop;
end $$;

-- Remove all prior policies on these tables so permissive starter policies cannot OR-bypass restrictions.
do $$ declare r record; begin
 for r in select schemaname,tablename,policyname from pg_policies
   where schemaname='public' and tablename = any(array[
    'branches','profiles','inventory_items','stock_movements','stock_counts','branch_item_stock','koi_legacy_stock_snapshot',
    'shift_reports','work_schedules','attendance','shift_expenses','advance_requests','schedule_requests','availability_requests',
    'violations','payroll_summaries','payroll_adjustments'])
 loop execute format('drop policy %I on %I.%I',r.policyname,r.schemaname,r.tablename); end loop;
end $$;

-- Profile: user can read own profile only. Restrict column-level updates to full_name;
-- users cannot promote themselves or move to another branch through the client API.
revoke update on public.profiles from anon, authenticated;
grant update(full_name) on public.profiles to authenticated;
create policy koi_profile_read_self on public.profiles for select to authenticated using (id=auth.uid());
create policy koi_profile_update_self on public.profiles for update to authenticated using (id=auth.uid()) with check (id=auth.uid());

create policy koi_branches_read on public.branches for select to authenticated using (true);
create policy koi_items_read on public.inventory_items for select to authenticated using (true);
create policy koi_items_insert_manager on public.inventory_items for insert to authenticated with check (
 exists(select 1 from public.profiles p where p.id=auth.uid() and p.role in ('owner','manager')));
create policy koi_items_update_manager on public.inventory_items for update to authenticated using (
 exists(select 1 from public.profiles p where p.id=auth.uid() and p.role in ('owner','manager')))
 with check (exists(select 1 from public.profiles p where p.id=auth.uid() and p.role in ('owner','manager')));

create policy koi_stock_movements_read on public.stock_movements for select to authenticated using (public.koi_is_manager(branch_id) or exists(select 1 from public.profiles p where p.id=auth.uid() and p.role='staff' and p.branch_id=stock_movements.branch_id));
create policy koi_stock_movements_insert on public.stock_movements for insert to authenticated with check (created_by=auth.uid() and (public.koi_is_manager(branch_id) or exists(select 1 from public.profiles p where p.id=auth.uid() and p.role='staff' and p.branch_id=stock_movements.branch_id)));
create policy koi_stock_counts_read on public.stock_counts for select to authenticated using (public.koi_is_manager(branch_id) or exists(select 1 from public.profiles p where p.id=auth.uid() and p.role='staff' and p.branch_id=stock_counts.branch_id));
create policy koi_stock_counts_insert on public.stock_counts for insert to authenticated with check (created_by=auth.uid() and (public.koi_is_manager(branch_id) or exists(select 1 from public.profiles p where p.id=auth.uid() and p.role='staff' and p.branch_id=stock_counts.branch_id)));

create policy koi_branch_stock_read on public.branch_item_stock for select to authenticated using (
 exists(select 1 from public.profiles p where p.id=auth.uid() and (p.role='owner' or p.branch_id=branch_item_stock.branch_id)));
create policy koi_legacy_snapshot_manager_read on public.koi_legacy_stock_snapshot for select to authenticated using (
 exists(select 1 from public.profiles p where p.id=auth.uid() and p.role in ('owner','manager')));

-- Operational data policies: staff see their own records; managers see/manage their branch; owner sees all.
create policy koi_shift_reports_read on public.shift_reports for select to authenticated using (public.koi_is_manager(branch_id) or created_by=auth.uid());
create policy koi_shift_reports_insert on public.shift_reports for insert to authenticated with check (created_by=auth.uid() and (public.koi_is_manager(branch_id) or exists(select 1 from public.profiles p where p.id=auth.uid() and p.branch_id=shift_reports.branch_id)));
create policy koi_schedules_read on public.work_schedules for select to authenticated using (public.koi_is_manager(branch_id) or employee_id=auth.uid());
create policy koi_schedules_manage on public.work_schedules for all to authenticated using (public.koi_is_manager(branch_id)) with check (public.koi_is_manager(branch_id));
create policy koi_attendance_read on public.attendance for select to authenticated using (public.koi_is_manager(branch_id) or employee_id=auth.uid());
create policy koi_attendance_insert on public.attendance for insert to authenticated with check ((employee_id=auth.uid() and exists(select 1 from public.profiles p where p.id=auth.uid() and p.branch_id=attendance.branch_id)) or public.koi_is_manager(branch_id));
create policy koi_attendance_update_manager on public.attendance for update to authenticated using (public.koi_is_manager(branch_id)) with check (public.koi_is_manager(branch_id));
create policy koi_expenses_read on public.shift_expenses for select to authenticated using (public.koi_is_manager(branch_id) or created_by=auth.uid());
create policy koi_expenses_insert on public.shift_expenses for insert to authenticated with check (created_by=auth.uid() and (public.koi_is_manager(branch_id) or exists(select 1 from public.profiles p where p.id=auth.uid() and p.branch_id=shift_expenses.branch_id)));
create policy koi_advances_read on public.advance_requests for select to authenticated using (public.koi_is_manager(branch_id) or employee_id=auth.uid());
create policy koi_advances_insert on public.advance_requests for insert to authenticated with check (employee_id=auth.uid() and exists(select 1 from public.profiles p where p.id=auth.uid() and p.branch_id=advance_requests.branch_id));
create policy koi_advances_update_manager on public.advance_requests for update to authenticated using (public.koi_is_manager(branch_id)) with check (public.koi_is_manager(branch_id));
create policy koi_schedule_requests_read on public.schedule_requests for select to authenticated using (public.koi_is_manager(branch_id) or employee_id=auth.uid());
create policy koi_schedule_requests_insert on public.schedule_requests for insert to authenticated with check (employee_id=auth.uid() and exists(select 1 from public.profiles p where p.id=auth.uid() and p.branch_id=schedule_requests.branch_id));
create policy koi_schedule_requests_update_manager on public.schedule_requests for update to authenticated using (public.koi_is_manager(branch_id)) with check (public.koi_is_manager(branch_id));
create policy koi_availability_read on public.availability_requests for select to authenticated using (public.koi_is_manager(branch_id) or employee_id=auth.uid());
create policy koi_availability_insert on public.availability_requests for insert to authenticated with check (employee_id=auth.uid() and exists(select 1 from public.profiles p where p.id=auth.uid() and p.branch_id=availability_requests.branch_id));
create policy koi_violations_read on public.violations for select to authenticated using (public.koi_is_manager(branch_id) or employee_id=auth.uid());
create policy koi_violations_insert on public.violations for insert to authenticated with check (public.koi_is_manager(branch_id));
create policy koi_payroll_read on public.payroll_summaries for select to authenticated using (public.koi_is_manager(branch_id) or employee_id=auth.uid());
create policy koi_payroll_insert on public.payroll_summaries for insert to authenticated with check (public.koi_is_manager(branch_id));
create policy koi_payroll_update on public.payroll_summaries for update to authenticated using (public.koi_is_manager(branch_id)) with check (public.koi_is_manager(branch_id));
create policy koi_payroll_adjustments_read on public.payroll_adjustments for select to authenticated using (exists(select 1 from public.payroll_summaries ps where ps.id=payroll_id and (public.koi_is_manager(ps.branch_id) or ps.employee_id=auth.uid())));
create policy koi_payroll_adjustments_insert on public.payroll_adjustments for insert to authenticated with check (exists(select 1 from public.payroll_summaries ps where ps.id=payroll_id and public.koi_is_manager(ps.branch_id)));
create policy koi_payroll_adjustments_delete on public.payroll_adjustments for delete to authenticated using (exists(select 1 from public.payroll_summaries ps where ps.id=payroll_id and public.koi_is_manager(ps.branch_id)));

-- Do not grant direct client writes to stock balances; only the secured triggers change them.
revoke insert, update, delete on public.branch_item_stock from anon, authenticated;
revoke insert, update, delete on public.koi_legacy_stock_snapshot from anon, authenticated;

-- Trigger functions are not intended as public RPC endpoints.
revoke all on function public.apply_stock_movement() from public, anon, authenticated;
revoke all on function public.apply_stock_count() from public, anon, authenticated;
