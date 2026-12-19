# Personal Storage Inventory

A private inventory app for boxes and their contents. The app supports sign-in,
box and item management, item photos, and search. Bulk import and backups are
not implemented yet.
See [the implementation plan](Documentation/IMPLEMENTATION.md) for the full scope.

## Run locally

Install Node.js 22.12 or newer and npm, then:

```sh
npm install
npm run dev
```

Copy `.env.example` to `.env.local` and set `VITE_SUPABASE_URL` and
`VITE_SUPABASE_PUBLISHABLE_KEY` from the Supabase project's Connect/API settings.
Restart the development server after editing the file. Use only a publishable
key (or the legacy anon key), never a secret or service-role key. These browser
settings are public; database policies protect the inventory. `.env.local` is
ignored by Git.

## Supabase setup

Use a new, dedicated Supabase Free project. Do not put personal inventory in
it until the security tests below pass.

1. In Supabase Auth, create the owner's email/password user and confirm it.
   Record the user's UUID from the Auth users page. This is an app user, not
   the GitHub or Supabase dashboard account.
2. Disable public email sign-ups and anonymous sign-ins in Auth settings.
3. Apply the [inventory foundation migration](supabase/migrations/20261219000100_inventory_foundation.sql)
   using the Supabase CLI or dashboard SQL editor. It creates the tables,
   private photo bucket and access policies, and intentionally grants no one
   inventory access until the next step.
4. In the SQL editor, run the following with the actual owner UUID substituted:

   ```sql
   insert into private.inventory_owner (user_id)
   values ('00000000-0000-0000-0000-000000000000');
   ```

5. Test the policies using an isolated local Supabase database. Install the
   Supabase CLI and start Docker, then run `supabase init` once, followed by
   `supabase start` and `supabase test db`. The
   [security test](supabase/tests/inventory_security_test.sql) requires the
   migration and pgTAP. Also verify directly against the actual project that
   signed-out requests and a different authenticated user cannot read or modify
   boxes, items, or photos. Never use a secret/service-role key for these
   checks, because it bypasses RLS.

The photo bucket is private and accepts JPEG, PNG and WebP files up to 10 MiB.

## Using the inventory

Sign in as the configured owner and use the plus tile to add a box. Open a
box to see its contents and use its plus tile to add an item. Use the search
bar to find boxes or items; matching items also make their home boxes appear
in the box list. Edit and delete controls appear beneath each box and item.
Box cards group a small box icon with the centered box name; location, counts
and notes are not shown on the card. Item cards group the uploaded photo with
category (and optional subcategory), item name, packed/in-use quantities and
tags. Notes remain available when editing. The whole search bar highlights
when focused. Use **Top of list** to return to the start of the box or item list.
Editing an item lets you move it, change its quantities, or replace its photo.
Item pictures are required when adding or editing an item; existing items
without a picture remain visible until edited. On a phone,
**Take a photo** requests the rear camera; the browser controls camera access
and may offer a different picker. **Choose a photo** selects an existing image.
The app compresses JPEG, PNG and WebP photos before uploading them; convert
unsupported formats first. A box cannot be deleted while it contains item
records.

Box and item UUIDs are generated automatically and used internally. Search
covers box and item names, box locations, categories, subcategories, tags and notes.
Saves update the displayed inventory without reloading every record or photo.
Reload the page to pick up changes made in another browser or device. Uploading
or replacing a photo still requires a separate storage upload.
Bulk CSV/photo import, backup export and restore are still outstanding; do
not rely on the app as the only copy of your inventory or photos.

## Checks

```sh
npm run build
npm run lint
```

Hosting and deployment are intentionally deferred.
