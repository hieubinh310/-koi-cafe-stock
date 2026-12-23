-- Chạy sau 20261224. Chỉ bổ sung; chạy lại được.
alter table shift_reports add column if not exists status text not null default 'submitted' check(status in ('submitted','approved')), add column if not exists edit_reason text;
alter table attendance add column if not exists edit_reason text;
alter table advance_requests add column if not exists period date, add column if not exists payroll_id uuid;

drop policy if exists koi_sr_ins_status on shift_reports;
create policy koi_sr_ins_status on shift_reports as restrictive for insert to authenticated with check(status='submitted' or koi_is_manager(branch_id));
drop policy if exists koi_sr_upd_status on shift_reports;
create policy koi_sr_upd_status on shift_reports as restrictive for update to authenticated using(status='submitted' or koi_is_manager(branch_id)) with check(status='submitted' or koi_is_manager(branch_id));
drop policy if exists koi_adv_no_self on advance_requests;
create policy koi_adv_no_self on advance_requests as restrictive for update to authenticated using(employee_id<>auth.uid()) with check(employee_id<>auth.uid());

create or replace function koi_need_reason() returns trigger language plpgsql as $$
begin
  if old.check_out is null and new.check_out=now() then return new; end if;
  if coalesce(trim(new.edit_reason),'')='' or new.edit_reason is not distinct from old.edit_reason then raise exception 'Cần nhập lý do điều chỉnh mới'; end if;
  return new;
end $$;
drop trigger if exists trg_koi_reason on attendance;
create trigger trg_koi_reason before update on attendance for each row execute function koi_need_reason();

create table if not exists employee_pay(
  employee_id uuid primary key references auth.users(id), branch_id uuid not null references branches(id),
  probation_rate numeric not null check(probation_rate>=0), official_rate numeric not null check(official_rate>=0),
  probation_start date not null, probation_days int not null default 15 check(probation_days>=0), official_date date);
create table if not exists payslips(
  id uuid primary key default gen_random_uuid(), branch_id uuid not null references branches(id),
  employee_id uuid not null references auth.users(id), month date not null,
  hours_trial numeric not null default 0, hours_official numeric not null default 0, open_records int not null default 0,
  base numeric not null default 0, bonus numeric not null default 0 check(bonus>=0), allowance numeric not null default 0 check(allowance>=0),
  adj_up numeric not null default 0 check(adj_up>=0), adj_down numeric not null default 0 check(adj_down>=0), advance numeric not null default 0,
  net numeric generated always as (base+bonus+allowance+adj_up-adj_down-advance) stored,
  status text not null default 'draft' check(status in ('draft','pending','closed')), note text, unique(employee_id,month));
alter table employee_pay enable row level security; alter table payslips enable row level security;
drop policy if exists ep_read on employee_pay; drop policy if exists ep_manage on employee_pay;
create policy ep_read on employee_pay for select to authenticated using(employee_id=auth.uid() or koi_is_manager(branch_id));
create policy ep_manage on employee_pay for all to authenticated
 using(koi_is_manager(branch_id) and (employee_id<>auth.uid() or koi_is_manager(null)))
 with check(koi_is_manager(branch_id) and (employee_id<>auth.uid() or koi_is_manager(null)) and exists(select 1 from profiles p where p.id=employee_id and p.branch_id=employee_pay.branch_id));
drop policy if exists ps_read on payslips; drop policy if exists ps_edit on payslips;
create policy ps_read on payslips for select to authenticated using(employee_id=auth.uid() or koi_is_manager(branch_id));
create policy ps_edit on payslips for update to authenticated using(status<>'closed' and koi_is_manager(branch_id) and (employee_id<>auth.uid() or koi_is_manager(null))) with check(status<>'closed' and koi_is_manager(branch_id));
revoke insert,update,delete on payslips from anon,authenticated;
grant update(bonus,allowance,adj_up,adj_down,note) on payslips to authenticated;

-- action: calc | pending | closed | reopen
create or replace function koi_payroll(p_emp uuid,p_month date,p_action text default 'calc',p_reason text default null)
returns void language plpgsql security definer set search_path=public as $$
declare c employee_pay; s payslips; m date:=date_trunc('month',p_month)::date; od date;
begin
  select * into c from employee_pay where employee_id=p_emp for update;
  if not found then raise exception 'Chưa thiết lập lương'; end if;
  if not coalesce(koi_is_manager(c.branch_id),false) or (p_emp=auth.uid() and not coalesce(koi_is_manager(null),false)) then raise exception 'Không có quyền'; end if;
  insert into payslips(branch_id,employee_id,month) values(c.branch_id,p_emp,m) on conflict do nothing;
  select * into s from payslips where employee_id=p_emp and month=m for update;
  if not koi_is_manager(s.branch_id) then raise exception 'Không có quyền'; end if;
  if p_action='reopen' then
    if not coalesce(koi_is_manager(null),false) or coalesce(trim(p_reason),'')='' then raise exception 'Chỉ Admin được mở khoá và phải ghi lý do'; end if;
    update payslips set status='draft',note=concat_ws(' | ',note,'Mở khoá: '||p_reason) where id=s.id; return;
  end if;
  if s.status='closed' then raise exception 'Phiếu đã chốt'; end if;
  od:=coalesce(c.official_date,c.probation_start+c.probation_days);
  update payslips set (hours_trial,hours_official,open_records,base)=(
    select round(t,2),round(o,2),n,round(t*c.probation_rate+o*c.official_rate) from (
      select coalesce(sum(extract(epoch from check_out-check_in)/3600) filter(where work_date<od),0)::numeric t,
             coalesce(sum(extract(epoch from check_out-check_in)/3600) filter(where work_date>=od),0)::numeric o,
             (count(*) filter(where check_in is null or check_out is null))::int n
      from attendance where employee_id=p_emp and work_date>=m and work_date<m+interval '1 month') a)
  where id=s.id;
  update advance_requests set payroll_id=s.id where employee_id=p_emp and status='approved' and period=m and payroll_id is null;
  update payslips set advance=(select coalesce(sum(amount),0) from advance_requests where payroll_id=s.id),
    status=case when p_action in ('pending','closed') then p_action else status end where id=s.id;
  if p_action='closed' and exists(select 1 from payslips where id=s.id and open_records>0) then raise exception 'Còn chấm công thiếu giờ vào/ra'; end if;
end $$;
revoke all on function koi_payroll(uuid,date,text,text) from public,anon;
grant execute on function koi_payroll(uuid,date,text,text) to authenticated;

create or replace function koi_adv_period() returns trigger language plpgsql security definer set search_path=public as $$
begin
  new.period:=date_trunc('month',new.period)::date;
  if tg_op='INSERT' then new.payroll_id:=null; end if;
  if new.status='approved' and new.payroll_id is null and exists(select 1 from payslips where employee_id=new.employee_id and month=new.period and status='closed') then raise exception 'Kỳ lương này đã chốt'; end if;
  return new;
end $$;
drop trigger if exists trg_koi_adv_period on advance_requests;
create trigger trg_koi_adv_period before insert or update on advance_requests for each row execute function koi_adv_period();
do $$ declare t text; begin foreach t in array array['employee_pay','payslips'] loop
  execute format('drop trigger if exists trg_koi_audit on %I',t);
  if t='payslips' then execute 'create trigger trg_koi_audit after insert or update or delete on payslips for each row execute function koi_audit()'; end if;
end loop; end $$;
