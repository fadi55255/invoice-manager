# Database setup (Supabase)

The database schema lives in `server/databases/sql/`. Each file is a **migration**: run them **once, in order**, in the Supabase SQL editor.

| File | What it does |
| :--- | :--- |
| `001_create_contacts_table.sql` | Contacts table |
| `002_create_invoices_and_audit_tables.sql` | Invoices, line items, payments, activity log |
| `003_seed_data.sql` | Demo contacts and invoices (optional) |
| `004_invoice_counters.sql` | Invoice numbering counters |
| `005_create_companies_and_users.sql` | Companies and users |
| `006_company_ownership.sql` | Every record belongs to a company (company isolation) |
| `007_company_details.sql` | Company address, phone, e-mail, NIF and logo |
| `008_users_profile.sql` | Users: phone, last login, deactivation (**no new table**, only new columns on `users`) |

> Migrations 006, 007 and 008 are safe to run more than once.

## 1. Run the migrations

1. Open your project on **supabase.com** → left menu **SQL Editor** → **New query**.
2. Open the next migration file from `server/databases/sql/`, copy **all** of its content, paste it, click **Run**.
3. You should see `Success. No rows returned`. Repeat for each file, in number order.

Already ran 001–007 earlier? Then only run **008**.

## 2. Check it worked

Run this in the SQL editor:

```sql
SELECT column_name FROM information_schema.columns
WHERE table_name = 'companies' ORDER BY ordinal_position;
```

You should see `owner_id`, `address`, `city`, `postal_code`, `country`, `phone`, `email`, `tax_id`, `logo_url`.

For migration 008:

```sql
SELECT column_name FROM information_schema.columns
WHERE table_name = 'users' AND column_name IN ('phone', 'last_login_at', 'deactivated_at', 'created_by');
```

You should see the 4 columns.

## 3. Connect the server

1. Supabase → **Project Settings** → **Database** → **Connection string** → **URI** (use the *Session pooler* one if you are on IPv4).
2. Put it in `server/.env` (never commit this file):

   ```env
   DATABASE_URL="postgresql://postgres.xxxx:YOUR-PASSWORD@aws-0-xx.pooler.supabase.com:5432/postgres"
   DATABASE_SSL=true
   JWT_SECRET="a-long-random-string"
   ```

3. `cd server && npm install && npm run dev`

## What happened to the demo data?

Migration 006 moves records that had no company (the seed data from 003) into a company called **"Entreprise de démonstration"** (identifier `BIZ-DEMO00`). Real companies do not see it.

To move the demo data into **your** company (for testing), find your company id and run:

```sql
-- 1. Find your company id
SELECT id, name, identifier FROM companies;

-- 2. Move the demo data (replace YOUR-COMPANY-ID)
BEGIN;
ALTER TABLE invoices DROP CONSTRAINT fk_invoices_contact_same_company;
ALTER TABLE payments DROP CONSTRAINT fk_payments_invoice_same_company;
UPDATE contacts         SET company_id = 'YOUR-COMPANY-ID' WHERE company_id = (SELECT id FROM companies WHERE identifier = 'BIZ-DEMO00');
UPDATE invoices         SET company_id = 'YOUR-COMPANY-ID' WHERE company_id = (SELECT id FROM companies WHERE identifier = 'BIZ-DEMO00');
UPDATE payments         SET company_id = 'YOUR-COMPANY-ID' WHERE company_id = (SELECT id FROM companies WHERE identifier = 'BIZ-DEMO00');
UPDATE invoice_counters SET company_id = 'YOUR-COMPANY-ID' WHERE company_id = (SELECT id FROM companies WHERE identifier = 'BIZ-DEMO00');
ALTER TABLE invoices ADD CONSTRAINT fk_invoices_contact_same_company
  FOREIGN KEY (company_id, contact_id) REFERENCES contacts(company_id, id) ON DELETE RESTRICT;
ALTER TABLE payments ADD CONSTRAINT fk_payments_invoice_same_company
  FOREIGN KEY (company_id, invoice_id) REFERENCES invoices(company_id, id) ON DELETE RESTRICT;
COMMIT;
```

(Only do this if your company has no invoices yet, otherwise invoice numbers may collide.)

## Rules for everyone writing new queries

- Every table with business data has a `company_id` column.
- **Always** filter by `company_id = req.user.company_id`. Never take the company from the request body.
- A record from another company must answer **404**, as if it did not exist.
- New routes must use `requireCompany` and `requirePermission('...')` (see `docs/PERMISSIONS.md`).
