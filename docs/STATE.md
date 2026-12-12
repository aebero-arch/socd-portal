# State in the SOCD Portal

Every piece of state that changes over time, what its states are, what moves it
between them, and the one place that owns the rule. Change a rule in its owner
and update this file in the same commit.

## Data (stored or computed by the API)

### Leave request
`backend/main.py` → `update_leave_status`, `add_leave`

```
          ┌──────────► approved
pending ──┤
          └──────────► denied
```

- A request is created `pending`. A SuperAdmin's own entries are created `approved`.
- SuperAdmin/RSSO decide once: `pending → approved` or `pending → denied`.
  Any other change is refused (409). To change a decision, delete the request
  and file it again.
- Deleting is allowed in any state (the owner or a SuperAdmin).

### Staff status
`backend/main.py` → `effective_status`, `statuses_from_leaves`, `leave_status`

```
status shown = the approved leave covering today (Manila date), if any
               otherwise the status set in the directory (default in-office)
```

| Approved leave type | Status shown |
|---|---|
| `wfh` | `wfh` |
| `fieldwork` | `fieldwork` |
| anything else | `on-leave` |

- Worked out each time personnel are read (`/api/personnel`, `/api/me`); never
  written by leave actions. A leave therefore starts and ends on its own dates.
- The directory status dropdown sets the stored status. While an approved leave
  covers today, the leave wins.

### Deliverable (one activity, one office)
`backend/main.py` → `deliverable_state` · `lib/deliverable.ts` → `deliverableState`
(two copies of the same rule, one per language; keep them identical)

```
not submitted:  upcoming ──► due_soon ──► overdue
                (> 30 days)  (≤ 30 days)  (past the deadline)

submitted:      on_time  (on or before the deadline)
                late     (after the deadline)
```

- "Submitted" means the office entered an actual submission date.
- Used by the Dashboard counts, the PAP's All Provinces chips and the
  province tab's Actual Submission column.

### Activity rating (year-end)
Retired in Dec 2026 (Quantity / Quality / Timeliness). The stored Quantity
ratings were erased: the API drops `pap_submissions.rating_quantity` on start
(`retired_columns` in `backend/main.py`). Field Awards ratings replace them;
until their criteria exist, the rating columns stay empty.

### Activity rating type
`backend/main.py` → `_clean_rating_type`, `FA_CATEGORIES` · `lib/types.ts` → `FA_CATEGORIES`, `ratingTypeProblem`

| `rate_ipcr` | `rate_field_awards` | `fa_category` | Meaning |
|---|---|---|---|
| false | false | null | Rating not set |
| true | false | null | IPCR only |
| false | true | one category | Field Awards only |
| true | true | one category | Both |

- Field Awards without a category is refused (400). Turning Field Awards off
  clears the category.
- Set by RSSO/SuperAdmin on the activity forms, the per-PAP import and the
  whole-year import; copied with the activity to the next year.

### Ratings visible to PSO (per year)
`backend/main.py` → `rating_release` table, `_ratings_released`, `set_rating_release` · `lib/nav.ts` → `canOpen("ratings")`

```
hidden (default, no row) ──RSSO switch──► released ──RSSO switch──► hidden
```

- Set with the switch on PAP Monitoring (SuperAdmin/RSSO).
- Released: PSO accounts see the rating columns on PAP Monitoring for that
  year's PAPs. Hidden: they don't.
- The PAP Ratings module is hidden for everyone (`access: "hidden"` in
  `lib/nav.ts`) until the Field Awards ratings are built; it will follow this
  switch again then.

### NR/DF tags and rounds
`backend/main.py` → `pap_monitoring.fa_output` ("NR"/"DF"), `pap_monitoring.monitoring_only`, `pap_rounds` (pap_id, period, weight, domain), `_clean_rating_type`, `_period_of`, `_check_one_output`, `_import_rounds`, `_year_rounds`, GET/PUT `/api/rating-rounds/{year}`

- Rating type: monitoring only XOR (IPCR and/or Field Awards). A Household
  deliverable's NR/DF tag is optional; untagged ones belong to no round.
- Period = month (monthly), quarter (quarterly) or "one-time". One NR and one DF
  per PAP + period (409).
- Rounds are derived from tagged activities. Weights are per PAP: `paps.fa_weight`,
  PUT `/api/rating-pap-weights/{year}`; the year's PAP weights total 100 and rounds
  within a PAP count equally. `pap_rounds` (round weight, domain) is no longer used
  by the UI; domain/regional ratings are out of scope. Rows whose period lost its tags stay but are ignored. Saving is locked
  with the year.

### Notifications
`backend/main.py` → `DUE_SOON_DAYS`, `_open_deliverables(db, [(pap_id, office)], today)`, GET `/api/notifications` (mine = focal/alternate assignments in the current year, provincial only; office = heads). Nothing stored. UI `components/notification-bell.tsx` in `components/topbar.tsx`, data `lib/notifications.ts`.

### Change history
`backend/main.py` → `pap_changes` table, `_log_changes` (same transaction as the change; only real changes), `CHANGE_LABELS`, `_topics_text`, GET `/api/paps/{pap_id}/changes?office=` (PSO forced to own office; office NULL rows = PAP-wide). Logged in `upsert_submission`, `save_pap_workload`, `set_pap_focal_persons`, `patch_activity_template`. UI `monitoring/[papId]/change-history.tsx`.

### Heads of office
`backend/main.py` → `HEAD_POSITIONS`, `_is_office_head` (PSO + position prefix), `/api/me` `is_office_head`, `verify_staff_manager` + `_guard_head_staff_change`, `verify_leave_user` / `_may_use_leave` (SOCD + SuperAdmin), permissions `head` key (deep-merged per input in `_merge_settings`), `_may_edit` head check. Frontend: `lib/nav.ts` `Viewer` + access "socd", `mayEdit(..., isHead)`, `components/position-picker.tsx`.

### Provinces covered, Davao City, province due dates (Establishment step E1)
`backend/main.py` → `paps.offices` (JSON list; NULL = the five provinces), `DOMAIN_OFFICES`, `DOMAIN_PARENT` (Davao City → Davao del Sur), `_pap_coverage`, `_clean_coverage`, `_province_of`, `_user_offices`. PAP create/update take `offices` (change logged as "Provinces covered"). Submissions and workload refuse offices the PAP doesn't cover; PSO accounts write their province and its domains. `pap_submissions.due_start` / `due_end`: a province's own due dates (RSSO only), used by the engine (`_score_activity`), notifications, stats and the extension check. `_fa_compute` skips provinces a PAP doesn't cover (left out, not 0). Frontend: `papCoverage`, `provinceOf`, `dueFor` in `lib/types.ts`; `components/coverage-picker.tsx`; tabs in `monitoring/[papId]/pap-detail-client.tsx` (Davao City shares Davao del Sur's focal persons).

### Davao City as its own domain
Davao City (a domain under Davao del Sur) has its own tab, due dates, submissions and focal persons (`pap_focal_persons.office = "Davao City"`, chosen from Davao del Sur staff, set by RSSO or Davao del Sur accounts). `_fa_compute` scores Household and Establishment for the domains of the provinces asked for; a Davao del Sur PAP score (both categories) is the simple average of its own and Davao City's (`domains` on the PAP entry). `result["domains"][office] = {paps, establishment}` feeds the Davao City tab and Davao City focal persons, who are rated on Davao City's scores.

### Establishment PAPs and weights
`paps.est_included`, `paps.est_weight`; GET/PUT `/api/rating-est-weights/{year}` (PUT: included weights total 100). `EST_PO_WEIGHTS` suggests the 2026 PO weights by PAP name. UI `pap-config/rating-settings/est-weights-section.tsx` under the Establishment tab. Not yet used by the engine (scoring families come in E2+).

### Establishment crops rubric (step E2)
Tag: Field Awards → Establishment → `fa_output = "CROPS"` (`EST_OUTPUTS`, `_clean_est_output`). Settings `establishment.crops` (signed-day timeliness bands, `quantity_points`, `standards`, `standard_points`), merged per family in `_merge_settings`. Inputs `pap_submissions.est_quantity` ("all"|"half"|"less", NULL = all) and `est_standards` (JSON positions, NULL = all met); permissions `est_quantity`, `est_standards` (RSSO by default). Engine: `_score_crops` (each deliverable = one round, % of the rubric's maximum), `_in_review` (mid-year filter), Establishment block in `_fa_compute` → `provinces[o].establishment` {paps, rating, capped, weights_counted}, `est_rounds`, `domains`; Davao del Sur = simple average with Davao City; weights from `paps.est_weight` (included PAPs only); `categories.Establishment` feeds the overall. UI: `rating-type.tsx` (scoring family select), province tab inputs + `ScoreChips`, `fa-score.tsx` `CropsBreakdown`, Rating Settings → Establishment → Crops rubric, ratings page Establishment table, How page section 5.

### Establishment LPS:E and LaPAD (step E3)
Tag: Field Awards → Establishment → an output, `fa_output = "LPS:EDRW"` etc. (`EST_MULTI`, `_est_family`); at most one deliverable per output per period. Settings `establishment.multi` (rubric like crops: bands −2/−1/0/1 → 30/25/20/15, later 10; quantity 20/10/5; standards 0/15/30/50; `outputs.LPS` / `outputs.LPD` weights). Inputs reuse `est_quantity` / `est_standards` and their permission rows. Engine: each output scored by `_score_crops(..., family)` (`family: "multi"`, `group`, `output`, `output_name`); a PAP's outputs of one period make one `est_rounds` entry (`parts`, `weights_used`, `missing`), scored Σ output % × weight ÷ weights of the outputs present; pending while any output is pending (or 0 under "unfinished rounds: zero"). PAP % = average of rounds, as for crops.

### Workload counts and MISSI / PPS (step E4)
Counts beside the workload: `COUNT_COLUMNS` (received by cut-off ≤ received ≤ workload; good ≤ received), chosen per PAP in `paps.count_columns`, stored per province and period in `pap_workload.counts` (JSON; an empty row is deleted). Entered per period (not on the "same every period" row) in the Workload panel, under the "workload" permission; each change is in the change history by its label. Tag `QNR` (MISSI / PPS questionnaires), settings `establishment.monthly`. Engine: `_score_monthly` per month (status pending until workload and all three counts are in; workload 0 = left out); rounds are months; PAP % = (mean T + Σreceived ÷ Σworkload × QN points + mean QL) ÷ total points × 100 over scored months; months overdue without figures count 0 under "unfinished rounds: zero".

### PAP Ratings page
`app/(portal)/ratings/page.tsx` (GET `/api/fa-ratings/{year}?period=`), `app/(portal)/ratings/how/page.tsx` (from `getRatingSettings`); nav access "ratings".
- `focal_persons`: main provincial focal persons from `pap_focal_persons`, average of
  the PAP scores in their province (equal weights); PAPs with no Household rounds in
  the period are left out.

### General settings added with the tabs
- `general.category_weights` (total 100; Household 100 until other categories have
  rules) → `provinces[o].overall`, categories without a rating left out.
- `general.midyear_end_month` (1–11, default 6): mid-year covers months ≤ it, quarters
  ending by it, one-time deliverables due by the end of it.
- `general.unfinished_rounds`: "leave_out" (default) or "zero" (pending parts score 0, marked `unfinished`).
- `general.extension_cap`: null (full points) or the most timeliness points when
  submitted after the original due date under an extension.

### Calculation
`backend/main.py` → `_fa_compute` (+ `_score_activity`, `_days_late`, `_scale_points`, `_error_points`, `_fa_data`), GET `/api/paps/{pap_id}/fa-scores`, GET `/api/fa-ratings/{year}?period=year|midyear`; UI `monitoring/[papId]/fa-score.tsx`

- Statuses: rated / pending (not due, or quality not entered) / not_submitted (past due).
- Household days late are always calendar days; `general.day_count` is no longer shown
  or used. Holidays stay for CBMS deadlines (N working days after the date of conduct).
- NR `nr_topics` null = all topics covered (default); RSSO unticks to record gaps.
- Points recompute on every request; nothing is stored.
- `general.apply_pcw` (default False) multiplies by the class multiplier.

### Score inputs
`backend/main.py` → `pap_submissions.nr_topics` (JSON list of topic positions), `df_error_pct`, `df_error_count`, `extension_date`; checked in `upsert_submission`

- Sent as null to clear; only a change is checked against the grid
  (`nr_topics`, `error_rate`, `extension`).
- Topics only on Household NR, errors only on Household DF, extensions on any Field
  Awards deliverable and later than its due end date.
- nr_topics null = not checked yet; [] = checked, none covered.

### Workload
`backend/main.py` → `paps.workload_enabled / workload_uniform / sample_label`, `pap_workload` (pap_id, office, period, workload, responded), `_pap_periods`, GET/PUT `/api/workload-settings/{year}`, GET `/api/paps/{pap_id}/workload`, PUT `/api/paps/{pap_id}/workload/{office}`

- Uniform: the workload sits on period "all"; responded stays per period.
- Typed `pap_submissions.response_rate` is kept but not shown or sent while the PAP
  tracks workload; the shown rate = responded ÷ workload (`workloadFor` in lib/types.ts).
- Copy-year copies the three settings, not the figures.

### Rating settings and year lock
`backend/main.py` → `rating_settings` table, `DEFAULT_RATING_SETTINGS`, `_rating_settings`, `_check_rating_settings`, `_refuse_if_locked`, `_may_edit`

```
no row (copy of latest earlier year, or defaults) ──save──► saved
saved ──lock──► locked ──unlock──► saved        (locking with no row saves the settings in force)
```

- Locked: 423 from every change to that year's PAPs, activities, submissions and
  settings; focal persons and activity order stay editable.
- Permissions: SuperAdmin always may. RSSO may switch any permission off; turning
  an RSSO permission on needs SuperAdmin (403).
- Actual dates: only a change is checked against the grid, so a form that sends
  them back unchanged still saves.

### Activity dates
`backend/main.py` → `_insert_activity`, `_check_date_range`, `upsert_submission`

- Due: `start_date` → `deadline` (end). Both required; start ≤ end.
- Actual (per province): `actual_start` → `actual_submission` (end). Both set or
  both empty; start ≤ end.
- Status (`lib/deliverable.ts`) and ratings use the end dates only.
- Rows from before Dec 2026 were filled on API start: start = end.

### Activity order
`backend/main.py` → `reorder_activities` (`PUT /api/paps/{id}/activity-order`) · `components/sortable-list.tsx`

- `pap_monitoring.sort_order`, 0-based per PAP. New activities go last; imports
  keep the file's order; copying a year keeps the order.
- Pages group activities by period, so the order only matters within a month,
  quarter or the one-time group, and the handle only moves an activity within it.

### Focal persons (per PAP, per province)
`backend/main.py` → `set_pap_focal_persons`

- SuperAdmin/RSSO set any province; a PSO account sets only its own.
- The regional pair is stored with office `"Regional"`; only SuperAdmin/RSSO set
  it, from regional-office staff (ORD, CRASD, SOCD).
- Focal and alternate must be different people from that province.

### PAP year
`backend/main.py` → `_pap_years`

- Every PAP has a `year`. Pages open on the current year if it has PAPs,
  otherwise the latest earlier year that does.

### Session
`lib/me.ts` → `getMeResult` · `app/(portal)/layout.tsx` · `app/login/page.tsx`

| `/api/me` result | Where the user goes |
|---|---|
| 200 | the page |
| 401 (no or expired session) | `/login?error=session` |
| 403 (not in the directory) | `/login?error=unauthorized` |
| 503 (maintenance, not a SuperAdmin) | `/login?error=maintenance` |
| anything else | `/login?error=unavailable` |

A token (`backend/main.py` → `verify_session`) is valid until the first of:
its 8 hours run out; sign-out (its id goes into `revoked_tokens`); a password
change, or a role or email change by an admin (`personnel.sessions_valid_after`).

### Sign-in attempts
`backend/main.py` → `_check_login_allowed`, counted from `audit_log`

```
allowed ──10 failures in 15 min (account)──▶ paused 15 min ──▶ allowed
        └─30 failures in 15 min (IP, with INTERNAL_API_KEY)─▶ paused 15 min
```
A successful sign-in with a weak password goes to `/account?required=1`.

### Module access
`lib/nav.ts` → `MODULES`, `canOpen` · `lib/access.ts` → `requireAccess`

| Access | Who |
|---|---|
| `everyone` | every signed-in account |
| `regional` | everyone except PSO accounts |
| `admin` | SuperAdmin and RSSO |
| `superadmin` | SuperAdmin only (Activity Log) |

The sidebar, the Dashboard shortcuts and each page's `requireAccess(href)`
read the same list. Pages a role can't open send it to the Dashboard. The API
enforces its own permissions separately.

## Screens (component state)

### Form status
`lib/form-status.ts` → `useSaveStatus`

```
idle ──submit──▶ saving ──ok──▶ saved (the dialog closes)
                    └──error──▶ failed(message) ──submit──▶ saving
```

- Every form uses it: `run(() => serverAction(...))` returns the result on
  success and `null` on failure; `fail(message)` is for checks before saving.
- While `saving`, the dialog can't be closed and its button shows progress.
- A successful save closes the dialog straight away; the updated list is the
  confirmation (no "Saved!" banners or timed closes).
- Exceptions, kept on purpose: Focal persons keeps one error per province;
  the login form uses React's `useActionState`.

### Dialogs
`components/dialog.tsx` → `Dialog`, `DialogActions`, `FormError`, `EditDialog<T>`

- One shell for every dialog: title, close button, scrolling body, footer.
  Escape and the backdrop close it unless it is busy. `stacked` opens it over
  another dialog (the response rate calculator); Escape closes only the top one.
- Each page keeps a single value for which dialog is open:

| Page | Value |
|---|---|
| Comms, Directory, Links, Trainings | `EditDialog<T>`: `null \| { kind: "new" } \| { kind: "edit", item }` |
| Leave | `bookingOpen` (it has one dialog) |
| PAP Configuration | `PapDialog`: `null \| addPap \| editPap(pap) \| addActivity(pap) \| editActivity(activity) \| focal(pap) \| import(pap) \| copy(years, PAPs)` |
| PAP province tab | `editingAct` (the submission being edited) |

- The form inside a dialog owns its own status, so it starts fresh each time
  it opens.

### Imports

| Import | File | States |
|---|---|---|
| Personnel list | `directory/personnel-directory-client.tsx` → `ImportState` | `idle → running(current, total) → done(added, errors) \| failed(message)` |
| Activities from Excel | `pap-config/pap-config-client.tsx` → `ImportStep` | `empty → reading(file) → ready(file, items) → importing → (closes) \| failed(file, items, message)` |

A failed activity import keeps the parsed rows, so it can be retried without
choosing the file again.

### Lists after a change
- Leave: the list comes from the server; after any change the page refreshes
  (`router.refresh()`). It no longer keeps its own copy.
- Trainings and Directory refresh the same way. Comms, Links and PAP
  Configuration put the saved item straight into the list from the server's
  reply.
