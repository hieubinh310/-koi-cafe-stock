-- KOI KAFE FOLLOW-UP PATCH (additive)
-- Run only AFTER 20261223_koi_operations_additions.sql has been reviewed
-- against the live Supabase schema. This patch does not drop tables or rows.

-- 1) Add the four reconciliation components and handover cash fields.
-- The business has not yet specified the display names of the four components,
-- so keep neutral names rather than guessing their meanings.
alter table public.shift_reports
  add column if not exists revenue_part_1 numeric not null default 0,
  add column if not exists revenue_part_2 numeric not null default 0,
  add column if not exists revenue_part_3 numeric not null default 0,
  add column if not exists revenue_part_4 numeric not null default 0,
  add column if not exists cash_in_till numeric not null default 0,
  add column if not exists change_float numeric not null default 0;

-- AC is derived from revenue / order count; zero orders returns zero.
alter table public.shift_reports
  add column if not exists average_check numeric
  generated always as (case when order_count > 0 then revenue / order_count else 0 end) stored;

-- 2) Preserve effective-dated pay rates so a pay period can cross from
-- probation to official employment without applying one rate to every hour.
create table if not exists public.payroll_rate_periods (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches(id),
  employee_id uuid not null references auth.users(id),
  effective_from date not null,
  employment_type text not null check (employment_type in ('Thử việc','Chính thức')),
  hourly_rate numeric not null check (hourly_rate >= 0),
  note text,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  unique(employee_id, effective_from)
);
alter table public.payroll_rate_periods enable row level security;
drop policy if exists koi_payroll_rates_read on public.payroll_rate_periods;
drop policy if exists koi_payroll_rates_manage on public.payroll_rate_periods;
create policy koi_payroll_rates_read on public.payroll_rate_periods
  for select to authenticated using (
    public.koi_is_manager(branch_id) or employee_id = auth.uid()
  );
create policy koi_payroll_rates_manage on public.payroll_rate_periods
  for all to authenticated using (public.koi_is_manager(branch_id))
  with check (public.koi_is_manager(branch_id));

-- 3) Weekly editing cutoff: a record for a given week is editable until
-- Monday 00:00 (Vietnam time) immediately after that Sunday.
create or replace function public.koi_week_is_open(p_work_date date)
returns boolean
language sql stable security definer set search_path = public, auth as $$
  select timezone('Asia/Ho_Chi_Minh', now()) <
    ((date_trunc('week', p_work_date)::date + 7)::timestamp);
$$;
revoke all on function public.koi_week_is_open(date) from public, anon;
grant execute on function public.koi_week_is_open(date) to authenticated;

-- Replace insert/update policies for staff-entered shift reports.
drop policy if exists koi_shift_reports_insert on public.shift_reports;
drop policy if exists koi_shift_reports_update_weekly on public.shift_reports;
create policy koi_shift_reports_insert on public.shift_reports
  for insert to authenticated with check (
    created_by = auth.uid() and (
      public.koi_is_manager(branch_id) or
      (exists (select 1 from public.profiles p where p.id = auth.uid()
        and p.role = 'staff' and p.branch_id = shift_reports.branch_id)
       and public.koi_week_is_open(report_date))
    )
  );
create policy koi_shift_reports_update_weekly on public.shift_reports
  for update to authenticated using (
    public.koi_is_manager(branch_id) or
    (created_by = auth.uid() and public.koi_week_is_open(report_date))
  ) with check (
    public.koi_is_manager(branch_id) or
    (created_by = auth.uid() and public.koi_week_is_open(report_date)
     and exists (select 1 from public.profiles p where p.id = auth.uid()
       and p.role = 'staff' and p.branch_id = shift_reports.branch_id))
  );

-- Staff can amend shift expenses only within the same weekly window.
drop policy if exists koi_expenses_insert on public.shift_expenses;
drop policy if exists koi_expenses_update_weekly on public.shift_expenses;
create policy koi_expenses_insert on public.shift_expenses
  for insert to authenticated with check (
    created_by = auth.uid() and (
      public.koi_is_manager(branch_id) or
      (exists (select 1 from public.profiles p where p.id = auth.uid()
        and p.role = 'staff' and p.branch_id = shift_expenses.branch_id)
       and public.koi_week_is_open(expense_date))
    )
  );
create policy koi_expenses_update_weekly on public.shift_expenses
  for update to authenticated using (
    public.koi_is_manager(branch_id) or
    (created_by = auth.uid() and public.koi_week_is_open(expense_date))
  ) with check (
    public.koi_is_manager(branch_id) or
    (created_by = auth.uid() and public.koi_week_is_open(expense_date)
     and exists (select 1 from public.profiles p where p.id = auth.uid()
       and p.role = 'staff' and p.branch_id = shift_expenses.branch_id))
  );

-- Add useful indexes for common branch/date and payroll lookups.
create index if not exists idx_shift_reports_branch_date
  on public.shift_reports(branch_id, report_date);
create index if not exists idx_payroll_rate_employee_effective
  on public.payroll_rate_periods(employee_id, effective_from desc);

