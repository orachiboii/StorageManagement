begin;
create extension if not exists pgtap with schema extensions;
select plan(8);

select hasnt_column('public', 'boxes', 'box_code', 'boxes do not require a separate code');
select hasnt_column('public', 'items', 'item_code', 'items do not require a separate code');
select hasnt_column('public', 'boxes', 'created_at', 'boxes do not retain unused creation timestamps');
select hasnt_column('public', 'boxes', 'updated_at', 'boxes do not retain unused update timestamps');
select hasnt_column('public', 'items', 'created_at', 'items do not retain unused creation timestamps');
select hasnt_column('public', 'items', 'updated_at', 'items do not retain unused update timestamps');

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000000001', 'owner@example.test');
insert into private.inventory_owner (user_id) values ('00000000-0000-0000-0000-000000000001');
set local role authenticated;
set local "request.jwt.claim.sub" = '00000000-0000-0000-0000-000000000001';

insert into public.boxes (name, location) values ('Box', 'Shelf');
insert into public.items (box_id, name, category, quantity_total)
  select id, 'Item', 'Category', 1 from public.boxes where name = 'Box';

select matches((select id::text from public.boxes where name = 'Box'),
  '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$', 'box ID is generated as a UUID');
select matches((select id::text from public.items where name = 'Item'),
  '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$', 'item ID is generated as a UUID');

reset role;
select * from finish();
rollback;
