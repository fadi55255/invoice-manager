# Dashboard — design (Member 2)

Screens: [`dashboard.png`](dashboard.png) (desktop, 1440px) and [`dashboard-mobile.png`](dashboard-mobile.png) (mobile, 390px).

Route: `/dashboard` (first item of the sidebar, "Tableau de bord"). Visible to every role
(permission `reports.read`: admin, accountant, viewer). Read-only: no buttons that change data.

## Layout

1. **Header** — title "Tableau de bord", subtitle, time of the last update and an
   "Actualiser" button (reloads the data).
2. **Indicateurs financiers** (current month) — 4 cards in one row:

   | Card | Value | Line under the value | Icon / colour |
   |------|-------|----------------------|---------------|
   | À recevoir | money clients still owe | number of unpaid client invoices | arrow down-left, purple `#897DF9` |
   | À payer | money still owed to suppliers | number of unpaid supplier invoices | arrow up-right, orange `#F28B65` |
   | En retard | unpaid balance past its due date | number of overdue invoices + client part | warning, red `#E57373` |
   | Payé ce mois-ci | payments received this month | number of payments + amount paid to suppliers | check, green `#3C9F91` |

3. **Totaux des factures** (all time, without drafts and void invoices) — 3 cards:
   - **Ventes**: total invoiced to clients, number of invoices, a progress bar (paid / total),
     paid amount and remaining balance.
   - **Achats**: the same for supplier invoices.
   - **Factures par statut**: the 6 statuses, each with a coloured dot, the number of invoices
     and their total (here drafts and void invoices are included).
4. A small note: amounts are in DA and come from the company's invoices and payments.

## Responsive

- ≥ 1100px: 4 metric cards in one row, 3 total cards in one row.
- 640–1100px: 2 cards per row; "Factures par statut" takes the full width.
- < 640px: one card per row, sidebar hidden behind the menu button, "updated at" text hidden.

## States

- **Loading**: grey placeholder cards (same size as the real cards).
- **Error**: red notice with the API message and a "Réessayer" button.
- **No invoices yet**: all amounts at `0,00 DA` and an info notice
  "Aucune facture pour le moment" with a link to the invoices page.

## Style

Design system of the project: Inter, background `#F5F5F7`, white cards radius 12px with border
`#E5E7EB`, title text `#171717`, secondary text `#6B7280`, buttons 40px radius 8px, Lucide icons,
amounts formatted with `formatDZD` (`428 450,00 DA`).

## How each number is calculated

All numbers only use invoices and payments of the logged-in user's company.
Money is added in cents so that the totals are exact.

**Totals** (`GET /api/dashboard` → `totals`)

| Field | Definition |
|-------|------------|
| `invoiceCount` | all invoices of the company (every status) |
| `sales` | invoices with direction `vente` and status not `draft` / `void`: `count`, `total` (sum of `total`), `paid` (sum of `paid_amount`), `balance` (sum of `balance`) |
| `purchases` | the same for direction `achat` |
| `byStatus.<status>` | for each of the 6 statuses: `count` and `total` (sum of `total`) |

So `sales.total = sales.paid + sales.balance`, and the totals of the statuses `sent`,
`partially_paid`, `paid` and `overdue` added together equal `sales.total + purchases.total`.

**Financial metrics** (`GET /api/dashboard` → `metrics`)

An *open* invoice has status `sent`, `partially_paid` or `overdue` and a balance above 0.

| Field | Definition |
|-------|------------|
| `receivable` | open `vente` invoices: `amount` = sum of `balance`, `count` |
| `payable` | open `achat` invoices: `amount` = sum of `balance`, `count` |
| `overdue` | open invoices with status `overdue` **or** a due date before today (in case the daily overdue job has not run yet): `amount`, `count`, and the split `receivable` / `payable` |
| `paidThisMonth` | payments whose `payment_date` is in the current month: `received` (payments on `vente` invoices), `paidOut` (payments on `achat` invoices), `receivedCount` and `paidOutCount` (number of payments), `month` (`YYYY-MM`) |

"Paid this month" uses the **payment date**, not the invoice date: a payment received
in December for a November invoice counts in December.
