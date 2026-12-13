# FinDesk

A business management and client relationship system for small service businesses.
Built as a **Web Development Internship portfolio project** using only HTML5, CSS3,
vanilla JavaScript and MySQL-compatible SQL.

> **Demonstration project.** All people, companies and figures are fictional.
> The login is a front-end demo and is **not secure** (see Known Limitations).

## Main Features

- **Authentication (demo):** login, logout, protected pages, admin and staff roles
- **Dashboard:** key statistics, monthly revenue chart, business summary, recent requests, activity timeline, quick actions
- **Clients:** add, view, edit, delete, search by name or email, filter, sort, enquiry history
- **Services:** add, edit, delete, price, activate or deactivate (admin only)
- **Service requests:** multiple services, priority, six statuses, quick status change
- **Smart Service Recommendation:** rule-based suggestions from selected business needs
- **Smart Quotation Generator:** auto totals, discount, quotation numbers, live preview, print or save as PDF
- **Quotation status tracking:** draft, sent, approved, rejected and expired (calculated)
- **Notifications:** pending requests, overdue requests, quotations nearing expiry, unread count
- **Activity history:** client, request and quotation events

## Technologies Used

HTML5, CSS3 (variables, grid, flexbox), vanilla JavaScript (no frameworks, no libraries),
Canvas API (revenue chart), LocalStorage and SessionStorage, MySQL 8 SQL script.

## Project Structure

```
FinDesk/
├── index.html  login.html  dashboard.html  clients.html
├── services.html  quotations.html  requests.html
├── css/   style.css  login.css  dashboard.css  components.css
├── js/    main.js  auth.js  dashboard.js  clients.js
│          services.js  quotations.js  requests.js
├── database/  findesk.sql
├── assets/images/
└── README.md
```

`main.js` loads on every page and holds the shared code: data storage, business rules,
activity log, session handling, notifications and UI helpers.

## Screenshots

Add screenshots to `assets/images/` and link them here:

- Login: `assets/images/login.png`
- Dashboard: `assets/images/dashboard.png`
- Clients: `assets/images/clients.png`
- Quotation preview: `assets/images/quotation.png`

## Setup: Browser-Only Version

1. Download or clone the project folder.
2. Open `index.html` in a modern browser (Chrome, Edge, Firefox or Safari). No server or install is needed.
3. Click **Sign in** and use a demo account:

| Role  | Email               | Password  |
|-------|---------------------|-----------|
| Admin | admin@findesk.demo  | Admin@123 |
| Staff | staff@findesk.demo  | Staff@123 |

**Roles:** staff can add and edit clients and requests and build quotations. Only admin can
delete records and manage services.

**Where data lives:** demo data is created on first visit and saved in the browser's
LocalStorage, so it survives a refresh. It is **not** connected to MySQL. To reset it, clear
the site's data in the browser developer tools (Application, then Local Storage).

## SQL Database Setup

The SQL file is separate from the website.

1. Install MySQL 8.0.16 or newer.
2. Run `mysql -u root -p < database/findesk.sql`
3. Check it with `USE findesk; SHOW TABLES;`

It creates 9 tables with primary keys, foreign keys, indexes, check constraints, a view that
calculates "expired" quotations, and sample records. The sample password hashes are
placeholders and must be replaced.

## Connecting MySQL (not included)

A browser cannot talk to MySQL directly. A real version needs:

1. A backend (for example Node.js with Express, or PHP) that connects to MySQL.
2. API endpoints such as `/api/clients`, `/api/services`, `/api/requests`, `/api/quotations`.
3. Server-side validation, because browser validation can be bypassed.
4. Real authentication: hashed passwords (bcrypt or argon2), secure session cookies or tokens,
   and role checks on every request.
5. Changing the page scripts to call the API with `fetch()` instead of LocalStorage.

## Known Limitations

- **Login is not secure.** Demo passwords are readable in `js/auth.js`, and roles are enforced in the browser only.
- **Data is per browser.** LocalStorage is not shared between users, browsers or devices, and is limited in size.
- **No MySQL connection** in the browser version.
- Single currency (PKR), no file attachments, no email sending.
- Statuses are changed manually; there is no automated workflow.
- The recommendation feature uses fixed rules, not machine learning.

## Future Improvements

- Node.js or PHP backend with MySQL and real authentication
- Real PDF generation and emailing quotations
- Pagination for large tables
- Editable user accounts and permissions
- Multi-currency and tax support
- Automated tests

## Manual Test Checklist

See the testing section in the project notes. Test as both admin and staff.