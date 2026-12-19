-- The owner is deliberately not inserted here: access is denied until an
-- administrator explicitly configures the single allowed Auth user.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to authenticated;

create table private.inventory_owner (
  singleton boolean primary key default true check (singleton),
  user_id uuid not null unique references auth.users(id) on delete restrict
);
revoke all on table private.inventory_owner from public, anon, authenticated;

create function private.is_inventory_owner()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from private.inventory_owner
    where user_id = (select auth.uid())
  );
$$;
revoke all on function private.is_inventory_owner() from public, anon, authenticated;
grant execute on function private.is_inventory_owner() to authenticated;

create table public.boxes (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete restrict,
  name text not null check (length(btrim(name)) > 0),
  location text not null check (length(btrim(location)) > 0),
  notes text,
  unique (id, owner_id)
);

create table public.items (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete restrict,
  box_id uuid not null,
  name text not null check (length(btrim(name)) > 0),
  category text not null check (length(btrim(category)) > 0),
  subcategory text,
  tags text[] not null default '{}',
  quantity_total integer not null check (quantity_total >= 1),
  quantity_in_use integer not null default 0 check (quantity_in_use >= 0 and quantity_in_use <= quantity_total),
  notes text,
  photo_path text,
  foreign key (box_id, owner_id) references public.boxes(id, owner_id) on delete restrict,
  check (photo_path is null or starts_with(photo_path, owner_id::text || '/items/' || id::text || '/'))
);

create index boxes_owner_id_idx on public.boxes(owner_id);
create index items_owner_box_idx on public.items(owner_id, box_id);

alter table public.boxes enable row level security;
alter table public.items enable row level security;
revoke all on table public.boxes, public.items from public, anon, authenticated;
grant select, insert, update, delete on table public.boxes, public.items to authenticated;

create policy "owner reads boxes" on public.boxes for select to authenticated
using ((select private.is_inventory_owner()) and owner_id = (select auth.uid()));
create policy "owner inserts boxes" on public.boxes for insert to authenticated
with check ((select private.is_inventory_owner()) and owner_id = (select auth.uid()));
create policy "owner updates boxes" on public.boxes for update to authenticated
using ((select private.is_inventory_owner()) and owner_id = (select auth.uid()))
with check ((select private.is_inventory_owner()) and owner_id = (select auth.uid()));
create policy "owner deletes boxes" on public.boxes for delete to authenticated
using ((select private.is_inventory_owner()) and owner_id = (select auth.uid()));

create policy "owner reads items" on public.items for select to authenticated
using ((select private.is_inventory_owner()) and owner_id = (select auth.uid()));
create policy "owner inserts items" on public.items for insert to authenticated
with check ((select private.is_inventory_owner()) and owner_id = (select auth.uid()));
create policy "owner updates items" on public.items for update to authenticated
using ((select private.is_inventory_owner()) and owner_id = (select auth.uid()))
with check ((select private.is_inventory_owner()) and owner_id = (select auth.uid()));
create policy "owner deletes items" on public.items for delete to authenticated
using ((select private.is_inventory_owner()) and owner_id = (select auth.uid()));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('inventory-photos', 'inventory-photos', false, 10485760, array['image/jpeg', 'image/png', 'image/webp']);

create policy "owner reads inventory photos" on storage.objects for select to authenticated
using (bucket_id = 'inventory-photos' and (select private.is_inventory_owner())
  and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "owner uploads inventory photos" on storage.objects for insert to authenticated
with check (bucket_id = 'inventory-photos' and (select private.is_inventory_owner())
  and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "owner updates inventory photos" on storage.objects for update to authenticated
using (bucket_id = 'inventory-photos' and (select private.is_inventory_owner())
  and (storage.foldername(name))[1] = (select auth.uid())::text)
with check (bucket_id = 'inventory-photos' and (select private.is_inventory_owner())
  and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "owner deletes inventory photos" on storage.objects for delete to authenticated
using (bucket_id = 'inventory-photos' and (select private.is_inventory_owner())
  and (storage.foldername(name))[1] = (select auth.uid())::text);
