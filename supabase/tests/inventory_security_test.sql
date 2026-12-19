begin;
create extension if not exists pgtap with schema extensions;
select plan(14);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000000001', 'owner@example.test'),
  ('00000000-0000-0000-0000-000000000002', 'other@example.test');

select ok(not has_table_privilege('anon', 'public.boxes', 'select'), 'signed-out users have no box access');
select ok(not has_table_privilege('authenticated', 'private.inventory_owner', 'select'), 'clients cannot read owner configuration');

set local role authenticated;
set local "request.jwt.claim.sub" = '00000000-0000-0000-0000-000000000001';
select is(private.is_inventory_owner(), false, 'access is disabled before an owner is configured');
reset role;

insert into private.inventory_owner (user_id) values ('00000000-0000-0000-0000-000000000001');
set local role authenticated;

select lives_ok(
  $$insert into public.boxes (id, name, location) values ('10000000-0000-0000-0000-000000000001', 'Box', 'Shelf')$$,
  'owner can create a box'
);
select throws_ok(
  $$insert into public.boxes (id, name, location) values ('10000000-0000-0000-0000-000000000001', 'Duplicate', 'Shelf')$$,
  '23505', null, 'duplicate box IDs are rejected'
);
select lives_ok(
  $$insert into public.items (id, box_id, name, category, quantity_total) values ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Item', 'Category', 2)$$,
  'owner can create an item'
);
select throws_ok(
  $$update public.items set quantity_in_use = 3 where id = '20000000-0000-0000-0000-000000000001'$$,
  '23514', null, 'in-use quantity cannot exceed the total'
);
select throws_ok(
  $$delete from public.boxes where id = '10000000-0000-0000-0000-000000000001'$$,
  '23503', null, 'a referenced box cannot be deleted'
);
select lives_ok(
  $$insert into storage.objects (bucket_id, name) values ('inventory-photos', '00000000-0000-0000-0000-000000000001/items/test.jpg')$$,
  'owner can upload under their prefix'
);
select throws_ok(
  $$insert into storage.objects (bucket_id, name) values ('inventory-photos', '00000000-0000-0000-0000-000000000002/items/test.jpg')$$,
  '42501', null, 'owner cannot upload under another prefix'
);

set local "request.jwt.claim.sub" = '00000000-0000-0000-0000-000000000002';
select is((select count(*) from public.boxes), 0::bigint, 'another user cannot read boxes');
select throws_ok(
  $$insert into public.boxes (name, location) values ('Other', 'Shelf')$$,
  '42501', null, 'another user cannot create boxes'
);
select is((select count(*) from storage.objects where bucket_id = 'inventory-photos'), 0::bigint, 'another user cannot read photos');
select throws_ok(
  $$insert into storage.objects (bucket_id, name) values ('inventory-photos', '00000000-0000-0000-0000-000000000002/items/other.jpg')$$,
  '42501', null, 'another user cannot upload photos'
);

reset role;
select * from finish();
rollback;
