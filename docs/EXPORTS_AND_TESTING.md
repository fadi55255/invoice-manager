# Exports & testing (Sprint 4 — Member 2)

## 1. CSV exports

Both exports download **every row that matches the filters on screen** (not only the visible page).

| | Invoices | Payments |
|---|---|---|
| Endpoint | `GET /api/invoices/export` | `GET /api/payments/export` |
| Button | "Exporter CSV" on *Factures* | "Exporter CSV" in *Historique des paiements* (page *Paiements*) |
| Permission | `invoices.export` (all roles) | `payments.export` (all roles) |
| Filters | `status` (comma list), `direction`, `q`, `dateFrom`, `dateTo`, `dateField` (`issueDate`/`dueDate`), `period`, `contactId`, `sortBy`, `sortOrder` (the same filters as `GET /api/invoices`) | `dateFrom`, `dateTo` (payment date), `method`, `direction` (`vente` = client payments, `achat` = supplier payments), `q` (invoice number, contact, reference) (the same filters as `GET /api/payments`) |
| File name | `factures-YYYY-MM-DD.csv` | `paiements-YYYY-MM-DD.csv` |

CSV format (opens correctly in Excel with French settings):

- separator `;`, UTF-8 with BOM, every cell in quotes;
- amounts like `1190,00`, dates like `23/12/2026`;
- a cell that starts with `=`, `+`, `-`, `@` gets a leading `'`, so a contact named `=HYPERLINK(...)` can't run a formula in Excel;
- at most 10 000 rows per export; the response headers `X-Export-Count` and `X-Export-Truncated` tell the button how many rows were exported.

The company always comes from the logged-in user's token: an export never contains another company's data.

New list endpoint: `GET /api/payments` (permission `payments.read`) returns `{ data, pagination, summary }`, with the newest payments first and the same filters plus `page` / `limit`.

## 2. Automated tests

```bash
cd server
npm test
```

New unit/route test files: `invoices.export.test.js`, `payments.export.test.js`, `reminders.manual-log.test.js`, `search.escaping.test.js`, plus a new test in `dashboard.totals.test.js`.

## 3. End-to-end tests (real server + database)

These scripts register new test companies (e-mails `@example.test`) and call the real API. Start the server with **no SMTP settings** in `.env`; e-mails are then only printed in the terminal. Use a local or test database, not production.

```bash
cd server
npm run dev
```

In a second terminal:

```bash
cd server
npm run test:e2e:status
npm run test:e2e:roles
```

Set `E2E_API_URL` if the server is not on `http://localhost:4000/api`.

| Script | What it checks | Result |
|---|---|---|
| `status-reminders-filters-export.e2e.mjs` | status lifecycle (draft → sent → partially paid → paid, overdue), reminders (send, log, refused cases, other company, viewer), invoice filters and sorting, invoice export = list for each filter, more than 100 rows, payment history and export | 76 / 76 |
| `login-roles-users-dashboard.e2e.mjs` | login, wrong password, tokens, register / join request / approval, add users, change role, deactivate / reactivate, what each role may do, isolation between companies, dashboard numbers | 75 / 75 |

The pages were also checked in a browser (Playwright): export buttons (with filters, errors and empty results), payment history (filters, pagination, refresh after recording a payment, mobile), login / logout, and menus per role.

## 4. Bugs found and fixed

| Bug | Fix |
|---|---|
| The invoice export stopped at 100 rows, and the button exported only the 8 invoices of the visible page | The server exports every matching invoice; the button calls the server with the current filters |
| Exported cells could run Excel formulas (`=HYPERLINK(...)` in a contact name) | Formula guard in `server/src/shared/csv.js` |
| Sending a manual reminder failed with a 500 error (`inconsistent types deduced for parameter $5`) | The status parameter gets one explicit type |
| Typing `%` or `_` in a search box matched every invoice / contact | Wildcards are escaped (`server/src/shared/sqlSearch.js`) |
| Dashboard status breakdown still showed late invoices as "sent" | The dashboard refreshes overdue statuses before counting, as the invoice list does |
| Payments page had English labels (Cash, Paid, Remaining…) | French labels and design-system colors |

## 5. Open point for the team

**Purchase invoices cannot receive payments yet.** A purchase invoice is created as `draft`, only sales invoices can be "sent", and a draft can't be paid. So supplier payments cannot be recorded, and the "Paiements fournisseurs" filter stays empty. We need a decision, for example a "Valider la facture d'achat" action (draft → sent, without e-mail) for purchase invoices.
