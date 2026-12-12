# Field Awards — Establishment-Based Surveys & Administrative Data: rating plan

Plan agreed in the claude.ai chat (7–12 Dec 2026). Source: 2026 PSA Awards Manual, Category I
(signed), as summarised in `2026_PSA_Awards_PSO_Rating_Matrix.xlsx`. **PSO (provincial) criteria
only**; regional/RSSO criteria are out of scope.

## 1. How a province is rated
- Each province gets one Establishment rating = weighted average of the **included** PAPs it runs:

  `Establishment % = Σ (PAP % × weight) ÷ Σ weights of included PAPs the province runs` (each PAP capped at 100%).
- Weights: 2026 PO weights, total 100 (82 surveys + 18 admin). Editable in Rating Settings → Establishment
  (Include switch + weight per PAP; included PAPs must total 100). PAPs not run in a province are left out
  (weights re-scale), not counted as 0.
- The Establishment rating feeds the overall Field Awards rating through the category weights
  (Rating Settings → General).
- Mid-year = rounds due January to the cut-off month (default June). Unfinished rounds follow the
  General setting ("left out" or "counted as 0").
- Focal persons' ratings include Establishment PAP scores (plain average of PAPs handled).

## 2. Coverage and weights

| # | PAP | Weight | DDN | DdS | Davao City | DO | DdO | DOcc |
|---|---|---|---|---|---|---|---|---|
| 1 | ASPBI | 10 | ✓ | ✓ | — | ✓ | ✓ | ✓ |
| 2 | STEP | 10 | ✓ | ✓ | — | ✓ | ✓ | ✓ |
| 3 | MISSI | 5 | ✓ | ✓ | — | ✓ | ✓ | ✗ |
| 4 | PPS (Manufacturing) | 5 | ✓ | ✓ | — | ✗ | ✗ | ✗ |
| 5 | QSPBI | 10 | ✓ | ✓ | — | ✓ | ✓ | ✓ |
| 6 | Price Surveys | 15 | ✓ | ✓ | — | ✓ | ✓ | ✓ |
| 7 | RCSS:C | 5 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| 8 | CrPS:E | 5 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| 9 | PPS:E (Palay) | 1 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| 10 | CPS:E (Corn) | 1 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| 11 | MPCSRS:E | 1 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| 12 | LPS:E | 9 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| 13 | CFS | 5 | ✓ | ✓ | — | ✓ | ✓ | ✓ |
| 14 | IMTS (admin) | 3 | ✗ | ✓ | — | ✗ | ✗ | ✗ |
| 15 | DTS (admin) | 5 | ✗ | ✓ | — | ✓ | ✗ | ✗ |
| 16 | BP (admin) | 5 | ✓ | ✓ | — | ✓ | ✓ | ✓ |
| 17 | LaPAD (admin) | 5 | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| | **Weights run** | | **92** | **100** | | **92** | **87** | **82** |

**Davao City** is a separate domain under Davao del Sur: own tab, due dates, submissions and focal
persons (chosen from Davao del Sur staff; set by RSSO or Davao del Sur accounts). Davao del Sur's PAP
score = simple average of Davao del Sur and Davao City (Household too). Davao City is never a sixth
province in the ratings; its focal persons are rated on Davao City's scores.

## 3. Settled decisions
- LaPAD output weights (20 + 20 + 30 + 20 = 90% in the manual) are re-scaled to 100 until LPSD confirms.
- Agricultural rounds follow the due dates (CrPS:E and LPS:E: Apr, Jul, Oct, Dec), not the rating months
  the manual lists (May, Aug, Nov, Feb).
- Agri wholesale price survey split = formula 30 / 30 / 40 (the manual's text says 30 / 25 / 45).
- Administrative data stays under the Establishment category and its category weight.
- Mandays workload adjustment factor: stored per PAP, **off by default** with a switch (like PCW).
- STEP NR/FR: before deadline = 15, on = 10 (manual wording overlaps).
- The Committee's exact final formula isn't stated; the weighted average over PAPs a province runs is
  our assumption (same logic the manual uses for Region IX).

## 4. Groundwork (shared by all families) — E1 ✅ built and tested
1. **Provinces covered per PAP** (checklist incl. Davao City). Uncovered provinces get no tab and are left out.
2. **Davao City domain** (see §2).
3. **Per-province due dates**: RSSO can override a deliverable's regional due dates for one province/domain
   (ASPBI, STEP, CFS use provincial deadlines set at training). Logged in the change history.
4. **Early-aware timeliness**: signed calendar days from the due date (negative = early); extension date
   replaces the due date when set.
5. **Counts table per PAP and period** (✅ built in E4): the Workload panel grows configurable columns
   (received by cut-off, received, good, errors, referrals in/out, …) entered once per period.
6. **Establishment PAPs and weights** in Rating Settings (Include + weight; "Fill from 2026 PO weights"
   matches PAP names).

## 5. Scoring families (10)

| Family | PAPs | Rated | Round score (out of 100) | Inputs per round |
|---|---|---|---|---|
| A. Reports + data production | ASPBI, STEP | Once | NR 15 + FR 15 + QN 20 + T 25 + QL 25 | NR and FR dates; received; received by provincial deadline; additional workload; errors per sector |
| B. Monthly questionnaires | MISSI, PPS | Monthly | T 35 + QN 30 + QL 35 (shares of workload); T and QL averaged over 12 months | Workload, received by cut-off, received, good |
| C. Quarterly | QSPBI | Quarterly | T 45 + QN 15 + QL 30 + NR 10; final = average of quarters with workload | Received within 30 and 90 days, referrals in/out, error cells per section, NR date |
| D. Price surveys | Price Surveys | Weekly–semestral | [0.30·T/10 + 0.30·QN/10 + 0.40·QL/10] × 100; activities weighted by mandays share | Submission date, unreported items, unaccepted items |
| E. Crops rubric | RCSS:C, CrPS:E, PPS:E, CPS:E, MPCSRS:E | Monthly/quarterly | T 30 + QN 25 + QL 45 | Submission date, documents submitted, standards met (0–3) |
| F. Multi-output rubric | LPS:E (7 outputs), LaPAD (4 outputs) | Quarterly | Per output T 30 + QN 20 + QL 50, × output weight, summed | As E, per output |
| G. Commodity Flow | CFS | Once | QN 30 (15 + 15) + T 35 (15 + 20) + QL 35 | Collection and validation counts by provincial deadline; errors per sector |
| H. Document timeliness | IMTS | Monthly | Σ per doc type (ED, COO, IIDE: before 5 / on 3 / after 1 / none 0) ÷ (5 × types collected) × 100 | Upload date per doc type, or Certification of Non-Availability |
| I. Trade data files | DTS | Monthly | QN 30 + T 35 + QL 35; average of 12 months | Collection share, file date, records encoded, records with error |
| J. Building permits | BP | Monthly | T 50 + QL 50; certification-only months score T alone | Municipalities received, receipts, data items with error |

### Family details
**A. ASPBI / STEP**
- NR (15) and FR (15): before deadline 15 / on 10 / after 5 / none 0. NR due 15 calendar days, FR 30 days after the provincial deadline.
- QN (20) = (qnrs received at PO + additional workload) ÷ original workload × 20.
- T (25) = (qnrs received at PO by provincial deadline + additional workload) ÷ original workload × 25.
- QL (25) per sector = [1 − (improperly corrected primary + insufficiently explained secondary errors) ÷ total primary + secondary errors] × 25; province QL = average over sectors (ASPBI 18 sectors; STEP 13 sections: C, G, H, I, J, K, L, M, N, P, Q, R, S).

**B. MISSI / PPS** — ✅ E4 built and tested
- T (35) = qnrs received by cut-off ÷ total workload × 35. QN (30) = qnrs received ÷ total workload × 30.
- QL (35) = good qnrs ÷ total workload × 35 (MISSI good = has value of production and/or net sales; PPS good = a price for each commodity).
- T and QL computed monthly; Jan–Dec summed ÷ 12.
- As built: each month's T and QL are averaged over the months scored, and QN = Σ received ÷ Σ workload × 30 over those months
  (the manual averages only T and QL). Months with workload 0 are left out; the deliverable's due date is the month's cut-off.
- Cut-offs 2026 — MISSI: 26 Jan, 26 Feb, 26 Mar, 27 Apr, 26 May, 26 Jun, 27 Jul, 26 Aug, 25 Sep, 26 Oct, 26 Nov, 23 Dec. PPS: 22 Jan, 23 Feb, 23 Mar, 22 Apr, 22 May, 22 Jun, 22 Jul, 20 Aug, 22 Sep, 22 Oct, 23 Nov, 22 Dec.

**C. QSPBI** (per quarter)
- T (45) = (qnrs received by CO within 30 days after the reference quarter [15 days for Q4 2025] + inbound referrals) ÷ (total workload − outbound referrals) × 45.
- QN (15) = (qnrs received within 90 days + inbound referrals) ÷ (total workload + outbound referrals) × 15.
- QL (30) per section = [1 − cells with errors ÷ (cells per qnr × good qnrs received within 90 days)] × 30; averaged over sections.
- NR (10): before 10 / on 5 / after 1 / none 0; due on/before the 85th day after the reference quarter.
- Final = average of the quarters with workload.
- Dates 2026: data Q4 2025 15 Jan (15 days) / 31 Mar (90 days); Q1 30 Apr / 29 Jun; Q2 30 Jul / 28 Sep; Q3 30 Oct / 29 Dec. NR: Q4 2025 26 Mar; Q1 24 Jun; Q2 23 Sep; Q3 23 Dec.

**D. Price Surveys** (built last)
- T scored 10 / 5 / 1 / 0 against each survey's schedule. QN scored 10/8/6/4/2 by unreported items; QL by unaccepted items (price ±10% off others in group, wrong decimal/unit/specs). Bands depend on the survey and basket size n:

| Survey | 10 | 8 | 6 | 4 | 2 |
|---|---|---|---|---|---|
| Weekly retail – processed food/bev/tobacco; agri (NCR) | 0 | 1–5 | 6–10 | 11–15 | 16+ |
| Monthly retail – house rentals; semestral tuition | 0 | 1–5 | 6–19 | 20–40 | 41+ |
| Bi-weekly retail, n < 300 | 0 | 1–5 | 6–19 | 20–40 | 41+ |
| Bi-weekly retail, 300 < n < 500 | 0 | 1–15 | 16–30 | 31–60 | 61+ |
| Bi-weekly retail, n > 500 | 0 | 1–30 | 31–60 | 61–80 | 81+ |
| Weekly retail – petroleum | 0 | 1 | 2–3 | 4–5 | 6+ |
| Monthly retail – construction materials (QN) | 0 | 1–5 | 6–19 | 20–40 | 41+ |
| Monthly retail – construction materials (QL) | 0 | 1–15 | 16–30 | 31–60 | 61+ |
| Wholesale, n < 300 | 0 | 1–5 | 6–19 | 20–40 | 41+ |
| Wholesale, 300 < n < 500 | 0 | 1–15 | 16–30 | 31–60 | 61+ |

- Agri wholesale (cereals / other commodities): T on due date 10 / 1–5 days late 5 / 6+ days late but in preliminary results 1 / not received 0; QN 2 reports 10 / 1 report 5 / none 0; QL no error 10 / 1–10 errors 8 / 11–20 6 / 21–49 1 / 50+ 0. Cereals due the Monday after the reference week; other commodities on/before the 7th day after the reference month.
- Province final = Σ (activity rating × activity mandays share).

**E. Crops rubric** — ✅ E2 built and tested
- T (30): 2+ days early 30 / 1 day early 25 / on the due date 20 / 1–2 days late 15 / 3+ days late 10 / not submitted 0.
- QN (25): all required documents 25 / 50% or more 15 / less than 50% 5 / not submitted 0.
- QL (45): standards met (correct computation; consistent units; consistent reasons for data behaviour) 3 → 45 / 2 → 30 / 1 → 15 / not submitted 0.
- Defaults once submitted: documents = all; standards = all met (RSSO unticks). RSSO edits QN and QL (permission grid rows "documents submitted", "standards met").
- Each deliverable = one round; PAP % = average of rounds. Round % = (T + QN + QL) ÷ maximum × 100.
- Due dates 2026: RCSS:C 15th of each month (6 outputs: provincial data files, DPS output tables, RCSS:H & RCSS:C compiling systems, narrative report, scanned spot-check forms & supervisor's reports — RSSO counts them and picks the band); CrPS:E 13 Apr, 13 Jul, 12 Oct, 14 Dec; PPS:E and CPS:E 10 Apr, 10 Jul, 10 Oct, 10 Dec; MPCSRS:E 13 Feb, 13 Mar, 13 May, 15 Jun, 13 Aug, 14 Sep, 13 Nov.

**F. LPS:E / LaPAD** — ✅ E3 built and tested
- Per output: T (30): 2+ days early 30 / 1 day early 25 / on 20 / **1 day late 15 / 2+ days late 10** / none 0. QN (20): all 20 / ≥50% 10 / <50% 5 / none 0. QL (50): 3 of 3 → 50 / 2 → 30 / 1 → 15 / none 0.
- Computed rating = Σ (output points × output weight).
- LPS:E outputs (7): Data Files 15% · PSW-E 10% · EDRW 25% · Provincial LPFPAS 25% · FMF 10% · Provincial Narrative Report 10% · Summary Report of Auxiliary Info 5%.
  Due 2026: Data Files, PSW-E, FMF — 10 Apr, 10 Jul, 9 Oct, 11 Dec · EDRW, LPFPAS, Auxiliary Info — 13 Apr, 13 Jul, 12 Oct, 14 Dec · Narrative Report — 24 Apr, 24 Jul, 23 Oct, 29 Dec.
- LaPAD outputs (4): Data Files 20% · Output Tables 20% · EDRW 30% · FMF 20% (= 90%, re-scaled to 100).
  Due 2026: Data Files, Output Tables, FMF — 10 Apr, 10 Jul, 9 Oct, 11 Dec · EDRW — 13 Apr, 13 Jul, 12 Oct, 14 Dec.
- Note: outputs of one round have different due dates, so the round groups several deliverables (by quarter).

**G. CFS**
- QN1 (15) = (qnrs collected + additional collected) ÷ (original + additional workload) × 15.
- QN2 (15) = (qnrs validated at PO "Good" + "Validated & Certified other than Good") ÷ total collected × 15.
- T1 (15) = (qnrs received at PO by provincial deadline + additional workload) ÷ original workload × 15.
- T2 (20) = (Good + certified other-than-good validated by provincial deadline) ÷ original workload × 20.
- QL (35) per sector = [1 − (improperly corrected primary + insufficiently explained secondary errors) ÷ total errors] × 35; average of 4 sectors. No adjustment factor.

**H. IMTS** (Davao del Sur only)
- Each document type (ED with attachments, COO with main ED, IIDE): before deadline 5 / on 3 / after 1 / none 0, by the date scans are uploaded to the CO Google Drive. If documents are unavailable at the BOC port, a signed Certification of Non-Availability on schedule.
- CR = Σ scores ÷ (5 × n types collected) × 100.
- Due 2026: 12 Jan, 10 Feb, 10 Mar, 10 Apr, 11 May, 10 Jun, 10 Jul, 10 Aug, 10 Sep, 12 Oct, 10 Nov, 10 Dec.

**I. DTS** (Davao del Sur, Davao Oriental)
- QN (30) = (score ÷ 5) × 30; collected 100% = 5 / 80–99% = 3 / below 80% = 1 / none 0.
- T (35) = (score ÷ 5) × 35; data files before deadline 5 / on 3 / after 1 / none 0.
- QL (35) = [1 − records with error ÷ total encoded records] × 35 (invalid code, inconsistent or missing entry).
- Monthly; average of 12. Due 2026: 30 Jan, 27 Feb, 31 Mar, 30 Apr, 29 May, 30 Jun, 31 Jul, 31 Aug, 30 Sep, 30 Oct, 27 Nov, 29 Dec.

**J. BP**
- T (50) = municipalities with BP documents / data files / Certification of No Approved BP received by cut-off ÷ total municipalities × 50.
- QL (50) = [1 − data items with error ÷ (9 items × total receipts)] × 50. Items: date of issuance, ownership, location, scope of work, no. of units, use/occupancy, estimated cost, no. of storeys, floor area.
- Only certifications received in the month → T counts alone (no QL).
- Due 2026: 20 Jan, 28 Feb, 31 Mar, 21 Apr, 30 May, 30 Jun, 21 Jul, 29 Aug, 30 Sep, 20 Oct, 28 Nov, 19 Dec.

## 6. Mandays adjustment factors (switch, off by default — E9)
- ASPBI: brackets as printed (gap at 49). STEP (collection + processing): 206+ 1.20 · 92–205 1.15 · 37–91 1.10 · 18–36 1.05 · <18 1.00.
- MISSI, PPS (per month): 150+ 1.20 · 50–149 1.15 · 15–49 1.10 · 7–14 1.05 · <7 1.00.
- Crops group and LPS:E (cumulative share of mandays, %): 81–100 1.20 · 61–80 1.15 · 41–60 1.10 · 21–40 1.05 · 1–20 1.00.
- LaPAD (as printed): 11–12 1.20 · 9–10 1.15 · 7–8 1.10 · 5–6 1.05 · 1–4 1.00.
- DTS: 90+ 1.10 (Davao del Sur) · 40–89 1.05 · <40 1.00 (Davao Oriental). BP: 305+ = 1.11 as printed. CFS, IMTS: none.

## 7. Build order and status
| Step | Scope | Status |
|---|---|---|
| E1 | Groundwork: coverage, Davao City, province due dates, Establishment weights | ✅ built, tested |
| E2 | Family E crops rubric (+ Davao City focal persons, DdS averaging incl. Household) | ✅ built, tested |
| E3 | Family F: LPS:E, LaPAD (outputs grouped per quarter, output weights) | ✅ built, tested |
| E4 | Counts table (configurable Workload columns) + Family B: MISSI, PPS | ✅ built, tested |
| E5 | Family A: ASPBI, STEP | next |
| E6 | Families H, I, J: IMTS, DTS, BP | |
| E7 | Families C, G: QSPBI, CFS | |
| E8 | Family D: Price Surveys | |
| E9 | Mandays adjustment factor switch | |

## 8. Where E1/E2 live in the code (for continuing)
- Backend `backend/main.py`: `DOMAIN_OFFICES`, `DOMAIN_PARENT`, `_pap_coverage`, `_clean_coverage`, `_province_of`,
  `_user_offices`; columns `paps.offices`, `paps.est_included`, `paps.est_weight`, `pap_submissions.due_start/due_end`,
  `pap_submissions.est_quantity` ("all"/"half"/"less"), `est_standards` (JSON list); settings `establishment.crops`;
  permissions `est_quantity`, `est_standards`; tag `fa_category = "Establishment"`, `fa_output = "CROPS"`
  (`EST_OUTPUTS`); engine `_score_crops`, `_in_review`, Establishment block in `_fa_compute`
  (`provinces[o].establishment`, `est_rounds`, `domains`); endpoints `GET/PUT /api/rating-est-weights/{year}`.
- Frontend: `components/coverage-picker.tsx`, `components/rating-type.tsx` (scoring family select),
  `app/(portal)/pap-config/rating-settings/est-weights-section.tsx` and the Crops rubric editor in
  `rating-settings-client.tsx`, province tab inputs and `ScoreChips`, `fa-score.tsx` (`CropsBreakdown`),
  ratings page Establishment table, `ratings/how` section 5; types `CropsSettings`, `FaEstPap`, `FaEstRound`, `EST_OUTPUTS`.
- E3 (multi-output): tags `fa_output = "<family>:<output>"` (`LPS:DF`, `LPS:PSW`, `LPS:EDRW`, `LPS:LPF`, `LPS:FMF`, `LPS:NR`,
  `LPS:AUX`, `LPD:DF`, `LPD:OT`, `LPD:EDRW`, `LPD:FMF`; fits `VARCHAR(8)`); `EST_MULTI`, `_est_family`, `_rubric_conf`;
  settings `establishment.multi` (crops-style rubric + `outputs[family]` weights); `_score_crops(..., family)` scores each output;
  `_fa_compute` groups a PAP's outputs of one period into one `est_rounds` entry (`family: "multi"`, `parts`, `weights_used`,
  `missing`); round % = Σ output % × weight ÷ Σ weights of outputs present (so LaPAD's 90 re-scales to 100, missing outputs left out).
  One deliverable per output per period (`_check_one_output`). Frontend: `EST_MULTI`, `estFamily` in `lib/types.ts`; grouped
  tag picker; `CropsBreakdown` shows the quarter's round table; Rating Settings → Establishment → LPS:E and LaPAD
  (`CropsEditor` reused + `OutputWeightsEditor`); How page section 6.
- E4 (counts + monthly): `COUNT_COLUMNS` catalogue (`received_cutoff`, `received`, `good`, each with its limits),
  `paps.count_columns` (JSON ids, set in Rating Settings → General → Workload), `pap_workload.counts` (JSON per period,
  saved through `PUT /api/paps/{id}/workload/{office}` under the "workload" permission; logged by count label).
  Tag `fa_output = "QNR"` (MISSI / PPS questionnaires, `_est_family` → "monthly"); settings `establishment.monthly`
  (`t_points`, `qn_points`, `ql_points`); `_score_monthly`; monthly `est_rounds` carry `month_points`, `workload`, `received`;
  `_est_pap` → `_monthly_score` (T, QL averaged; QN from totals). Frontend: `workload-panel.tsx` count columns,
  `workload-section.tsx` checkboxes, `MonthlyBreakdown` in `fa-score.tsx`, `MonthlyEditor` in Rating Settings, How page §7.
  Later families add their counts to `COUNT_COLUMNS` (and to `COUNT_LIMITS` in the panel).
- New families should follow the same pattern: tag with a family code in `fa_output`, settings under
  `establishment.<family>`, a `_score_<family>` function, rounds into `est_rounds`.
