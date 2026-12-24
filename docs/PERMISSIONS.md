# Role permission table

Invoice Manager has three roles inside a company. A user only ever sees and changes the data of **their own company**, whatever their role.

| Role | Who it is for |
| :--- | :--- |
| **Admin** (`admin`) | The company owner / manager. Full access, manages the team and company details, approves voids. |
| **Accountant** (`accountant`) | Day-to-day invoicing: contacts, invoices, payments and reminders. |
| **Viewer** (`viewer`) | Read-only access to contacts, invoices, payments and reports. |

## Permissions

✅ = allowed · ❌ = refused by the server (HTTP 403) and the button is hidden in the UI

| Area | Action (code) | Admin | Accountant | Viewer |
| :--- | :--- | :---: | :---: | :---: |
| **Company** | View company details (`company.read`) | ✅ | ✅ | ✅ |
| | Edit name, address, logo (`company.update`) | ✅ | ❌ | ❌ |
| **Team** | See members & pending requests (`members.read`) | ✅ | ❌ | ❌ |
| | Approve / reject requests, change roles, remove members (`members.manage`) | ✅ | ❌ | ❌ |
| | Leave the company (`business.leave`) | ✅ * | ✅ | ✅ |
| **Users** (`/users`) | See the users list (`members.read`) | ✅ | ❌ | ❌ |
| | Create a user, change a role, deactivate / reactivate (`members.manage`) | ✅ ** | ❌ | ❌ |
| **Profile** (`/profile`) | View my own profile (`profile.read`) | ✅ | ✅ | ✅ |
| | Edit my name, e-mail, phone and password (`profile.update`) | ✅ | ✅ | ✅ |
| **Contacts** | View contacts (`contacts.read`) | ✅ | ✅ | ✅ |
| | Create a contact (`contacts.create`) | ✅ | ✅ | ❌ |
| | Edit a contact (`contacts.update`) | ✅ | ✅ | ❌ |
| | Archive / restore a contact (`contacts.archive`) | ✅ | ✅ | ❌ |
| **Invoices** | View invoices (`invoices.read`) | ✅ | ✅ | ✅ |
| | Export CSV (`invoices.export`) | ✅ | ✅ | ✅ |
| | Create a draft (`invoices.create`) | ✅ | ✅ | ❌ |
| | Edit a draft (`invoices.update`) | ✅ | ✅ | ❌ |
| | Send an invoice (`invoices.send`) | ✅ | ✅ | ❌ |
| | Request an invoice void (`invoices.void_request`) | ✅ | ✅ | ❌ |
| | Void / archive an invoice (`invoices.void`) | ✅ | ❌ | ❌ |
| **Payments** | View payments (`payments.read`) | ✅ | ✅ | ✅ |
| | Export payments CSV (`payments.export`) | ✅ | ✅ | ✅ |
| | Record a payment (`payments.record`) | ✅ | ✅ | ❌ |
| | Send overdue reminders (`reminders.send`) | ✅ | ✅ | ❌ |
| **Reports** | Dashboard & reports (`reports.read`) | ✅ | ✅ | ✅ |
| | Activity / audit log (`activity_logs.read`) | ✅ | ❌ | ❌ |

\* The last active admin cannot leave, be removed or be demoted, so a company always keeps an admin.

\*\* An admin cannot deactivate their own account, and the last active admin cannot be deactivated or demoted.

## Extra rules that apply to every role

1. **Active membership required.** A user whose request is still `pending` (or was `rejected` / has `left`) cannot call any business endpoint (HTTP 403 `MEMBERSHIP_NOT_ACTIVE`).
2. **Company isolation.** Every query is filtered by the user's `company_id`. A record that belongs to another company answers **404 Not found**, never 403, so its existence is not revealed.
3. **The role is read from the database on every request**, not trusted from the JWT, so a role change or removal takes effect immediately.
4. **Deactivated accounts** cannot log in (403 `ACCOUNT_DEACTIVATED`) and an already-issued token is refused at once (401). The account and its history are kept, and an admin can reactivate it.
5. **Own profile only.** `/api/profile` has no user id in the URL: it always reads and writes the logged-in user. Fields such as `role`, `company_id` or `id` sent in the body are ignored.

## Where this is implemented

| Layer | File |
| :--- | :--- |
| Permission table (server, source of truth) | `server/src/shared/permissions.js` |
| Route check | `requirePermission(action)` in `server/src/middleware/auth.js` |
| Company isolation | `requireCompany` in `server/src/middleware/auth.js` + `company_id` filter in every repository |
| Permission table (frontend copy) | `client/src/utils/permissions.js` |
| Hiding buttons | `useAuth().can(action)` in `client/src/context/AuthContext.jsx` |

### Adding a new action

1. Add the action to **both** `permissions.js` files and to the table above.
2. Protect the route with `requirePermission('your.action')`.
3. Wrap the button with `can('your.action') && (...)`.
