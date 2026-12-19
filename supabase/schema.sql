-- CafÃ© Stock: run this script in Supabase SQL Editor.
create extension if not exists pgcrypto;

create table if not exists public.branches (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  created_at timestamptz not null default now()
);

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  role text not null default 'staff' check (role in ('owner','manager','staff')),
  branch_id uuid references public.branches(id),
  created_at timestamptz not null default now()
);

create table if not exists public.inventory_items (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  category text not null default 'NguyÃªn liá»u',
  unit text not null,
  min_stock numeric not null default 0,
  stock numeric not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.stock_movements (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.inventory_items(id),
  branch_id uuid not null references public.branches(id),
  type text not null check (type in ('in','out')),
  quantity numeric not null check (quantity > 0),
  note text,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);

create table if not exists public.stock_counts (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.inventory_items(id),
  branch_id uuid not null references public.branches(id),
  system_qty numeric not null,
  actual_qty numeric not null check (actual_qty >= 0),
  difference numeric generated always as (actual_qty - system_qty) stored,
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);

insert into public.branches(name) values
 ('Chi nhÃ¡nh 1'),('Chi nhÃ¡nh 2'),('Chi nhÃ¡nh 3')
on conflict (name) do nothing;

-- Stock changes are applied transactionally when a movement is created.
create or replace function public.apply_stock_movement()
returns trigger language plpgsql security definer set search_path=public as $$
begin
  if new.type = 'out' then
    update public.inventory_items set stock = stock - new.quantity
    where id = new.item_id and stock >= new.quantity;
    if not found then raise exception 'KhÃ´ng Äá»§ tá»n kho Äá» xuáº¥t'; end if;
  else
    update public.inventory_items set stock = stock + new.quantity where id = new.item_id;
  end if;
  return new;
end; $$;
drop trigger if exists trg_apply_stock_movement on public.stock_movements;
create trigger trg_apply_stock_movement before insert on public.stock_movements
for each row execute function public.apply_stock_movement();

alter table public.branches enable row level security;
alter table public.profiles enable row level security;
alter table public.inventory_items enable row level security;
alter table public.stock_movements enable row level security;
alter table public.stock_counts enable row level security;

-- Authenticated staff can view shared catalogue and branches.
create policy "authenticated read branches" on public.branches for select to authenticated using (true);
create policy "users read own profile" on public.profiles for select to authenticated using (id = auth.uid());
create policy "users update own profile" on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());
create policy "authenticated read items" on public.inventory_items for select to authenticated using (true);
create policy "staff add items" on public.inventory_items for insert to authenticated with check (true);
create policy "staff update items" on public.inventory_items for update to authenticated using (true) with check (true);
create policy "authenticated read movements" on public.stock_movements for select to authenticated using (true);
create policy "staff add movements" on public.stock_movements for insert to authenticated with check (created_by = auth.uid());
create policy "authenticated read counts" on public.stock_counts for select to authenticated using (true);
create policy "staff add counts" on public.stock_counts for insert to authenticated with check (created_by = auth.uid());

-- NOTE: This starter uses a shared catalogue stock value for a simple demo.
-- For production multi-branch stock, create branch_item_stock (branch_id,item_id,stock)
-- and update movement/count logic to use that table. Never expose the service_role key in frontend.
