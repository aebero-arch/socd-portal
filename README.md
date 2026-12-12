# SOCD Portal

Internal web portal for the Statistical Operations and Coordination Division
(SOCD): personnel directory, monitoring of PAPs (Programs, Activities and
Projects), year-end ratings, trainings, leave schedule and division links.

- **Website:** Next.js 16 (React 19, Tailwind CSS 4), hosted on Vercel.
- **API:** FastAPI (Python), hosted on Render.
- **Database:** MySQL-compatible, hosted on TiDB Cloud.
- **Sign-in:** email and password, or Google. The session is a signed JWT kept
  in an HTTP-only cookie for 8 hours.

## Modules

| Module | What it does |
|---|---|
| 00 Dashboard | Your assigned projects (a short list linking to My profile), latest announcements, plus staff count, pending leave requests, activities no province has submitted yet, and upcoming trainings. PSO accounts see their own province's staff count and PAP progress instead. |
| 01 Personnel Directory | Office tabs (All personnel, then each office on the records), one search (name, email or position) and filters (role, personnel status, account status), and two views of the same records that keep the tab, search and filters when switched: **List** (a table with account status and actions) and **Profiles** (the list beside a person's profile: details, account status, and the PAPs the person is focal person or alternate for in a chosen year, with totals (past years keep their own focal persons). Who appears is decided by the API (`GET /api/people`): SuperAdmin and RSSO everyone, PSO accounts their own province's staff. Export to CSV. SuperAdmin adds, edits, imports (CSV or Excel) and marks staff inactive; heads of office do the same for their office's PSO staff. Adding or importing never creates a portal account. A record can only be deleted if it has no PAP focal-person history. |
| 02 PAP Monitoring | One year at a time (year dropdown), with PAPs grouped by Service. Each PAP card lists its regional focal person, then its focal person per province (a PSO account sees its own province only). Each PAP has a tab per province where the province records submissions and the province's focal person and alternate are shown; RSSO can set them for any province and a PSO account for its own. RSSO also gets the switch that shows or hides the year's ratings from PSO accounts. |
| 04 Trainings | Upcoming and past trainings, sign-ups, materials links and attendance. |
| 05 Leave Schedule | Leave requests and approvals. A person's status follows their approved leaves, by date. |
| 06 Comms & Announcements | Announcements for everyone or for selected offices, with optional link and pinning. SuperAdmin and RSSO post, edit and delete; everyone else sees the ones meant for them. The latest three show on the Dashboard. |
| 07 Links & Resources | Division links by category. |
| 08 PAP Ratings | Hidden while the Field Awards ratings are built (see Ratings below). |
| My Profile | Every account, from its name in the top bar: its own directory details, role and status, and the PAPs it is focal person or alternate for in a chosen year (primary or alternate, office, partner, deliverables submitted, overdue and next due), with totals. Shows only the signed-in account (`GET /api/me/profile` takes no person id) and grants nothing new. |
| User Accounts | SuperAdmin and RSSO, under the sidebar's admin section; heads of PSO offices also open it to provision PSO accounts for their own office's staff. A portal account is the account part of a personnel record (role, office, sign-in, status), so there is no second record. Totals (accounts, active, deactivated, without an account); a searchable table filterable by office, role, status and sign-in method; **Provision account** for an existing record (role, office that fits the role, Google sign-in with the record's email, optional password, active or deactivated); manage role and office, set or remove a password, deactivate and reactivate. Only a SuperAdmin gives the SuperAdmin role or changes a SuperAdmin account. Deactivated accounts can't sign in (password or Google) and their sessions end; nothing else is deleted. Every change goes to the Activity Log. |
| PAP Configuration | SuperAdmin and RSSO only, one year at a time: create PAPs, set their Service, add activities (or import them from Excel), choose what each activity is rated for, put activities in order within their period (drag the handle, or use its up/down arrows), assign the regional focal person and the focal persons per province, and copy a year's PAPs into the next. |

### Due dates and actual dates

Each activity has a **due** start and end date, and each province's submission an
**actual** start and end date. Start and end are both required and may be the same
day (a report due 3 March 2026 has 3 March 2026 as both). Status, lateness and
ratings use the end dates only. The Excel import takes *Start Date* and *End Date*
columns; a column named *Deadline* still works as the end date.

### Focal persons

Each PAP has a **regional** focal person and alternate, chosen from regional-office
staff (ORD, CRASD, SOCD) and set only by RSSO or SuperAdmin, and a focal person and
alternate **per province**, set by RSSO or SuperAdmin, or by a PSO account for its
own province.

### What each activity is rated for

Each activity counts toward **IPCR**, **Field Awards**, both, or neither yet
("Rating not set"). A Field Awards activity belongs to exactly one category:
Household, Agri, Establishment, Censuses or CBMS. RSSO sets this on the add
and edit activity forms, or in the Excel import (columns *IPCR*, *Field
Awards* and *Field Awards Category*, each Yes/No except the category). The
categories live in `FA_CATEGORIES` in `backend/main.py` and `lib/types.ts`;
keep the two lists the same. The rating criteria for each type are still to
come.

### Importing activities from Excel

- **One PAP:** the **Import** button on a PAP in PAP Configuration. The file
  has no PAP column.
- **Whole year:** **Import for (year)** at the top of PAP Configuration. Every
  row has a *PAP* column with the PAP's exact name in that year; the
  downloaded **(year) Template** lists the names on its *PAPs* sheet. PAPs
  must already exist (add them first). Rows with problems are shown in the
  preview and skipped; the rest go in together.

### Showing ratings to provinces

PSO accounts don't see ratings until RSSO releases them. On PAP Monitoring, the
switch next to the year dropdown shows or hides that year's ratings from PSO
accounts. While a year is released, PSO accounts see the rating columns on that
year's PAPs. When the Field Awards ratings and the PAP Ratings page return, the
same switch will control them.

### Years

Every PAP belongs to one year. PAP Monitoring, PAP Configuration and PAP
Ratings each have a year dropdown, and the year is part of the page address
(e.g. `/monitoring?year=2027`). Pages open on the current year, or on the
latest earlier year if the current year has no PAPs yet.

To set up a new year, open PAP Configuration for the old year and click
**Copy to next year** (or open the new, empty year and click **Copy from**
the previous year), then tick the PAPs to copy (all are ticked to start
with). Each copied PAP keeps its Service, activities and focal persons, and
its deadlines move forward to the new year. Submissions
and ratings stay with the old year. PAPs that already exist in the new year
(same name) are skipped, so it is safe to run again. PAPs that existed before
years were added were given the year they were created.

### Roles

| Role | Who | Can do |
|---|---|---|
| SuperAdmin | Division administrator | Everything. |
| RSSO | Regional office staff | Manage staff, PAPs, focal persons, trainings and links; release each year's ratings to provinces. |
| PSO | Provincial office staff | See only Dashboard (their province's staff count and PAP progress), Personnel Directory (their province's staff, read-only), PAP Monitoring (their province, including setting its focal persons) and Comms & Announcements. Opening any other module's page sends them back to the Dashboard. |

New staff can sign in with Google if their directory email is a Google
account. Password sign-in only works for accounts that have a password set.

### Field Awards Household tags and rounds

On every activity form, **Rated for** offers IPCR, Field Awards (one category) or
**Monitoring only** (tracked, never rated: its rating cells stay blank, with no
"Rating not set" warning). A Field Awards **Household** deliverable can also be tagged
as its round's **Narrative Report** or **Data Files**, or left untagged; each PAP
has at most one of each per month or quarter (the API refuses a second one).

A **round** is a PAP + period with a tagged NR and/or DF. Each province's Household
rating (mid-year and year-end reviews) is the weighted average of its PAP scores:
Rating Settings → **Household PAP weights** gives each PAP with rounds a **weight**
(100 in all), and within a PAP every round counts equally. The same section lists
each PAP's rounds, with amber for a round missing its NR or DF. Survey domain (the
regional side of the PSA matrix) is set aside for now. The import template's FA
Output and Monitoring Only columns set the tags. Copying a year copies the weights.

### Heads of PSO offices

A PSO account whose position starts with **Chief Statistical Specialist** or
**Officer-in-Charge** (e.g. "Officer-in-Charge (Supervising Statistical
Specialist)") heads its office. A head:
- sees their province's ratings (PAP Monitoring points and PAP Ratings) before RSSO
  releases the year to PSO staff;
- edits their province's inputs where the **Head of office** column of Who edits
  what is on, even if PSO is off (defaults: actual dates, error rates, workload);
- adds, edits and marks inactive their own office's PSO staff in the Personnel
  Directory, and provisions their PSO portal accounts in User Accounts (which
  shows them only their office). Changing roles, passwords and activation stays
  with SuperAdmin and RSSO; deleting and importing stay with SuperAdmin.
Positions are chosen from a searchable list of PSO positions (other titles can be
typed). The **Leave Schedule** is for SOCD and SuperAdmin only.

### Notifications

A bell in the top bar counts deliverables that need action: not yet submitted and
**overdue** or **due within 7 days** (an approved extension counts as the due date).
Its panel lists, for focal persons and alternates, the deliverables of the PAPs
they handle for their province; and for heads of PSO offices, a summary of every
PAP in their province (overdue and due-soon counts per PAP). Items link to the PAP
and disappear once submitted. Worked out live from the current year
(`GET /api/notifications`); email digests will use the same data later.

### Change history

Each province tab on a PAP has a **History** button: who changed what, from what to
what, and when (Manila time). It records actual dates, remarks, response rates,
topics, error rates, extensions, workload and responded, focal persons (any PSO
account may set its own province's), and RSSO's changes to deliverables, due dates
and rating types (shown in every province). PSO accounts see their own province's
history; RSSO sees any. Kept for three years.

### PAP Ratings page

**PAP Ratings** (sidebar; RSSO/SuperAdmin always, PSO once RSSO releases the year,
own province only) shows, for **Mid-year** (January to the cut-off month) or
**Year-end**: each province's overall Field Awards rating and category ratings;
per province, each PAP's weight, score, rounds rated and share of the Household
rating; and each provincial focal person's rating, the plain average of the PAP
scores they handle (alternates aren't rated; regional focal persons come later).
**How ratings are computed** (`/ratings/how?year=`) spells out the year's
formulas, scales, bands and weights from its Rating Settings; the breakdown panel
links to it.

### Field Awards points and calculation

PAP Monitoring's province tab shows **FA Timeliness** and **FA Quality** for each
Household Narrative Report and Data Files deliverable: points from 5 down to 0, or
"…" until it can be rated. Hover for a one-line summary; click for the full
computation (due date or extension, days late in calendar or working days, the
band, topics or error rate, then the round's four components, weights and score,
and the PAP's score for that province).

The calculation (`_fa_compute` in `backend/main.py`):
- Timeliness: calendar days late from the due end date (or approved extension) to
  the actual end date → the NR or DF scale. (Working days and holidays are kept for
  deadlines worked out from a date of conduct, e.g. CBMS, coming later.) Past due and not submitted → "not submitted"
  points (0), and quality 0.
- Quality: NR topics covered → topic points (a submitted report counts every topic
  as covered until RSSO unticks the missing ones); DF error rate (or count ÷ workload) →
  error bands, upper limits inclusive.
- Round (PAP + period, per province) = Σ points × weight ÷ (5 × Σ weights) × 100,
  using the NR/DF weights (10/20/20/50). A missing NR or DF scores 0 (strict).
  A round is scored once every component has points.
- PAP score = average of its scored rounds. Province Household rating = weighted
  average of PAP scores by PAP weight; × PCW only if switched on (off by default);
  capped at 100%. Mid-year uses January–June (Q1–Q2, one-time due by June 30).
- `GET /api/paps/{id}/fa-scores` (per deliverable) and `GET /api/fa-ratings/{year}?period=year|midyear`
  (per province). PSO sees only their province, and only once the year is released.

### Field Awards score inputs

In a province's edit form, a deliverable rated for Field Awards has a **Field
Awards** box: **topics covered** (checkboxes, from Rating Settings) for a
Household Narrative Report, the **error rate** (or the number of samples with
errors, if Rating Settings says so, divided by the period's workload) for
Household Data Files, and an **approved
extension** date, from which days late are counted instead of the due end date.
Each follows its row of the permissions grid (by default RSSO checks topics and
approves extensions; PSO and RSSO enter error rates). The table shows them as
small labels (Topics 2/3, Errors 4.5%, Extended to ...).

### Workload

Rating Settings → **Workload** turns workload on per PAP, sets whether it is the
same every period or set per period, and names the samples (households,
establishments, ...). On a PAP's page, each province tab then has a **Workload**
panel: target samples and samples responded per period, with the response rate
worked out (responded ÷ workload). For those PAPs the Response Rate column and the
edit form show that rate instead of a typed one. Who may enter the figures follows
the "workload" row of the permissions grid (PSO only for their own province);
responded can't exceed the workload; a locked year refuses changes.

Each PAP can also turn on **counts per period** (Received by cut-off, Received,
Good). They appear as extra columns in the Workload panel and feed the
Establishment MISSI / PPS rating: a month scores received by the cut-off,
received and good as shares of its workload.

### Rating Settings and the year lock

Rating Settings has six tabs: **General** (every category: permissions, decimals,
100% cap, PCW switch and province classes, category weights for the overall
rating, the mid-year cut-off month, unfinished rounds at review time, the
extension cap, holidays, workload per PAP), **Household** (its scales, topics,
error bands, missing-output rule and PAP weights), **Establishment** (PAPs and weights, the crops rubric, MISSI / PPS points, and the LPS:E / LaPAD rubric with output weights), and **Agri**,
**Censuses** and **CBMS**, which wait for their rules. `?tab=household` opens a tab.

**PAP Configuration → Rating Settings** holds, per year, how ratings are counted:
calendar or working days (with the year's holidays, used for every deadline that
counts working days), decimal places, the 100% cap, and for Field Awards
Household the component weights, the NR and DF timeliness scales, the NR topics
and their points, the error-rate bands, the province classes (XL to XS) and the
rule for a round missing its NR or DF. Defaults follow the 2026 PSA Awards
manual. A year without saved settings uses a copy of the latest earlier year's.

The same page has the **permissions grid**: who besides SuperAdmin may edit each
input (actual dates, NR topics, error rates, extensions, workload). RSSO can
turn switches off; only SuperAdmin can give RSSO a permission it doesn't have.
By default only PSO accounts and SuperAdmin change actual dates.

**Lock (year)** on PAP Monitoring, next to the year dropdown: RSSO or SuperAdmin
locks a year once its ratings are final. While locked, the API refuses changes to
that year's PAPs, activities, submissions and rating settings. Focal persons and
the order of activities can still change. Either role can unlock it.

### Ratings

The old ratings (Quantity entered by RSSO, Quality from the response rate,
Timeliness from the submission date) were retired in December 2026, and the
Quantity ratings stored until then were erased. Field Awards ratings come next;
IPCR ratings follow in a later release.

Until the Field Awards criteria are added:

- The PAP Ratings module is hidden from the sidebar.
- A province tab in PAP Monitoring shows a **Field Awards Rating** column
  (and an **IPCR Rating** column when its switch is on) with a note that
  ratings are under construction. Cells show "—" for activities rated for that
  type and "N/A" for the rest.

## Run it on your computer

You need Node.js 20 or newer and Python 3.11 or newer.

1. Copy `.env.local.example` to `.env.local` and fill it in (see
   [Settings](#settings)). The API reads the same file.
2. Run:

   ```powershell
   start.bat
   ```

   This sets up the Python environment the first time, installs dependencies,
   starts the API on port 8000 in a second window, and starts the website on
   port 3000.

   On a Mac (or Linux), run `./start.sh` instead. It does the same, but runs
   the API in the background of the same terminal; Ctrl+C stops both.
3. Open `http://localhost:3000`.

You don't need to create any tables. The API creates missing tables and adds
new columns every time it starts. `backend/schema.sql` and the `supabase/`
folder are old and are kept for reference only.

> If `.env.local` points at the production TiDB database, everything you do
> locally changes real data.

## Settings

### API (Render, or `.env.local` locally)

| Variable | Required | Purpose |
|---|---|---|
| `DATABASE_URL` | Yes | Database connection, e.g. `mysql://USER:PASSWORD@HOST:4000/DATABASE`. Any `mysql://` form is accepted. TiDB Cloud addresses connect over SSL automatically. |
| `JWT_SECRET` | Yes | Long random value used to sign sessions. Keep it private. Changing it signs everyone out. |
| `GOOGLE_CLIENT_ID` | For Google sign-in | Same value as `NEXT_PUBLIC_GOOGLE_CLIENT_ID`. Google tokens issued for any other app are rejected. |
| `CORS_ORIGINS` | No | Comma-separated website addresses allowed to call the API from a browser. Default: `http://localhost:3000`. |
| `ADMIN_INITIAL_PASSWORD` | Recommended | Password for `admin@socd.gov.ph` when the account is first created, or when it still has the old default password. |
| `ADMIN_RESET_PASSWORD` | Temporary | Set to `true` to reset the admin password to `ADMIN_INITIAL_PASSWORD` on the next start. **Remove it after signing in**, or every restart resets the password again. |
| `INTERNAL_API_KEY` | Recommended | Long random value, the same on Render and Vercel. Lets the API trust the visitor's IP address passed by the website, so sign-in limits apply per person and per address. |
| `MAINTENANCE_MODE` | No | `true` closes the portal to everyone except SuperAdmin accounts (sign-in included). Enforced by the API, so it can't be bypassed from the browser. |
| `ENABLE_API_DOCS` | No | `true` turns on the interactive API docs at `/docs`. Off by default; turn it on only while you need it. |

### Website (Vercel, or `.env.local` locally)

| Variable | Required | Purpose |
|---|---|---|
| `BACKEND_URL` | Yes | Address of the API, as seen from the website server. Locally: `http://127.0.0.1:8000`. On Vercel: the Render service address. |
| `NEXT_PUBLIC_GOOGLE_CLIENT_ID` | For Google sign-in | Google OAuth client ID used by the login page. |
| `INTERNAL_API_KEY` | Recommended | The same value as on Render. |

## Security

- **Sign-in:** Google, or email and password. Sessions last 8 hours and live in
  an HttpOnly cookie that page scripts can't read. Signing out ends the session
  on the server too, and changing a password signs out every other device.
- **Passwords:** stored as bcrypt hashes; at least 10 characters, not a common
  password and not the email name. Signing in with a weak password leads
  straight to Change password (key icon in the top bar). Accounts that only use
  Google have no password; a SuperAdmin or RSSO can set one in the staff dialog.
- **Sign-in limits:** 10 failed attempts on one account in 15 minutes pause that
  account for 15 minutes; with `INTERNAL_API_KEY` set, 30 failures from one IP
  address pause that address too. Google sign-in isn't limited.
- **Who can change accounts:** only a SuperAdmin can give the SuperAdmin role, or
  edit, delete or reset the password of a SuperAdmin account. The last
  SuperAdmin can't be demoted or deleted, and nobody can delete their own
  account. A role or email change signs that person out.
- **Activity Log** (SuperAdmin, in the sidebar): every sign-in, failed sign-in,
  sign-out, password change and administrative change, with time, account and
  IP address, kept for two years. **Download backup** there saves every table
  as JSON (password hashes left out).
- **Backups:** TiDB's free plan keeps its automatic backup for one day only.
  Download a backup at least weekly and keep it somewhere private (a backup
  contains staff emails and phone numbers).
- **Locally:** `npm run dev` only listens on this computer. Use
  `npm run dev:lan` to open it to your network on purpose, and don't expose it
  through a tunnel (`cloudflared`): the development server isn't hardened.

## Deploying

Both services deploy from the `main` branch of
`github.com/aebero-arch/socd-portal`:

```powershell
git add <changed files>
git commit -m "Describe the change"
git push origin main
```

After pushing, check that both services picked up the new commit:

- **Render (API):** in the service's **Events** tab, the latest deploy should
  show the new commit as **Live**. Keep **Settings → Build & Deploy →
  Auto-Deploy** on with branch `main`; otherwise use **Manual Deploy → Deploy
  latest commit**. Saving environment variables only redeploys the build
  Render already has, not new code.
- **Vercel (website):** the **Deployments** tab should show the new commit.

Deploy the API too whenever `backend/main.py` changes. A new website talking
to an old API can fail or quietly ignore new fields.

## Project layout

```text
app/
  (portal)/          Pages behind sign-in, one folder per module
  login/             Login page and sign-in actions
backend/
  main.py            The whole FastAPI app: tables, migrations and endpoints
  add_superadmin.py  Creates or updates an account from the command line (asks for the password)
components/          Sidebar, top bar, page header, year dropdown, dialog shell
docs/STATE.md        Every state machine in the app: states, transitions, owner
lib/
  api/server.ts      Server-side helpers for calling the API, and the session cookie settings
  safe-url.ts        safeHref(): only http(s) and mailto links from the database reach href
  form-status.ts     useSaveStatus(): every form's idle / saving / saved / failed state
  me.ts              The signed-in user, fetched once per page load and shared
  nav.ts             The list of modules and who can open each one
  deliverable.ts     A deliverable's state: not due, due soon, overdue, on time, late
  types.ts           Shared types and constants (offices, services, roles)
  access.ts          requireAccess(): sends accounts that can't open a module to the Dashboard
proxy.ts             Sends signed-out visitors to the login page
start.bat            Starts both servers locally
```

## Known issues

- Focal persons are kept per PAP, and each year has its own copy of a PAP, so
  changes in one year don't affect another. Within a year, though, a focal
  person change moves that PAP's whole rating for the year to the new person.
- `.env.local.example` still lists the old Synology settings. Use the tables
  above instead.
- Sign-in limits pause an account after 10 failures, so someone who knows an
  email can keep that account's password sign-in paused. Google sign-in still
  works for it.
