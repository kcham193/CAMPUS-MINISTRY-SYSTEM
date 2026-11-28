# Campus Impact Dashboard — Project Documentation

TAG SCT Changanyikeni · Serverless dashboard for KoboToolbox-collected student data.

Last updated: 2026-11-29

---

## 1. What this is

A serverless replacement for the original Django `campus_impact_project`. The Django app had its own database of Students / Universities / Events / Categories; this new dashboard has **no database** — it reads the raw submissions from a KoboToolbox form on every request and renders the dashboard, lists, charts, and exports entirely from that live data.

Hosted on **Vercel**. One Python function + static HTML / CSS / JS. No pip dependencies (stdlib only).

Goal: remove the server + database so the ministry doesn't have to maintain Django hosting, while keeping the same visual language and usable dashboard UX.

---

## 2. Where it lives

Inside the existing GitHub repo `kcham193/CAMPUS-MINISTRY-SYSTEM`, in a sibling folder to the Django project:

```
campus_impact_project/
├── ministry/                    # Original Django app (unchanged)
├── campus_impact/
├── manage.py
└── vercel_dashboard/            # NEW — everything in this doc
    ├── api/
    │   └── submissions.py       # Vercel Python serverless function
    ├── public/
    │   ├── index.html           # Dashboard shell
    │   ├── styles.css           # Styling (mirrors Django look)
    │   └── app.js               # Client logic
    ├── vercel.json              # Routing
    ├── requirements.txt         # Empty — stdlib only
    ├── .env.example             # Example local env file
    ├── README.md                # Short quick-start
    └── DOCUMENTATION.md         # This file
```

The Django project is **not deleted**. It still runs independently if needed.

---

## 3. Architecture

```
    ┌─────────────────┐          ┌─────────────────────┐          ┌──────────────┐
    │  KoboToolbox    │ ◀── GET ─│ Vercel Python func  │ ◀── GET ─│   Browser    │
    │  (form data)    │          │ /api/submissions    │          │  (dashboard) │
    └─────────────────┘          └─────────────────────┘          └──────────────┘
                                           │
                                           ▼
                                  Vercel env vars:
                                  KOBO_TOKEN, KOBO_FORM_UID,
                                  KOBO_BASE_URL, DASHBOARD_PASSWORD
```

- **`api/submissions.py`** — a `BaseHTTPRequestHandler` function. On every GET it:
  1. Checks the `X-Dashboard-Password` header if `DASHBOARD_PASSWORD` env var is set.
  2. Paginates the Kobo API endpoint `/api/v2/assets/<FORM_UID>/data/` up to 20 pages × 1000 submissions.
  3. Returns `{ "count": N, "results": [...] }` as JSON.

- **`public/*`** — static files served by Vercel. `app.js` calls `/api/submissions`, caches nothing server-side, and does all transformation (filtering, grouping, charts, exports) client-side.

- **`vercel.json`** — routes `/api/submissions` to the Python function and everything else to the matching file under `public/`.

---

## 4. Deployment to Vercel

1. Make sure the branch is pushed to GitHub.
2. In Vercel: **Add New → Project → Import** the `kcham193/CAMPUS-MINISTRY-SYSTEM` repo.
3. **Important**: set **Root Directory** = `campus_impact_project/vercel_dashboard` on the import screen. Otherwise Vercel will try to build the Django project.
4. Framework Preset: **Other** (Vercel will pick up `vercel.json`).
5. Under **Environment Variables**, add:

| Variable             | Required | Example                                 | Purpose                                                          |
| -------------------- | -------- | --------------------------------------- | ---------------------------------------------------------------- |
| `KOBO_TOKEN`         | yes      | `abcd1234...`                           | Kobo API token (Kobo → Account Settings → API Key)               |
| `KOBO_FORM_UID`      | yes      | `aXYZ123...`                            | Form UID (visible in your Kobo form URL)                         |
| `KOBO_BASE_URL`      | no       | `https://kf.kobotoolbox.org`            | Kobo server. Use `https://eu.kobotoolbox.org` if on EU server.   |
| `DASHBOARD_PASSWORD` | no       | any string                              | If set, dashboard prompts for this password before loading data. |

6. Click **Deploy**. On every subsequent `git push`, Vercel auto-redeploys.

**Local dev**: install Vercel CLI, copy `.env.example` → `.env.local`, fill in values, run `vercel dev` from inside `vercel_dashboard/`.

---

## 5. Pages

Hash routing — no page reloads between sections.

### 5.1 Dashboard (`#/dashboard`) — default landing page

The first page users see after login. Shows:

- **4 stat tiles**:
  - *Students Registered* — total Kobo submissions, with a progress bar toward the 3,000 goal.
  - *Recent Submissions* — count in the last 30 days (uses the detected date column).
  - *Universities Reached* — distinct count of case-normalized university values.
  - *Students Remaining* — `3000 − total`, clamped to 0.
- **Preferred Category Progress card** (the main view the user wanted as default):
  - Doughnut showing counts per category (gospel / political / worship / business / career / content).
  - List on the right with count vs target and a progress bar per category.
  - Content Creators has no target, so it shows "N counted · no target" and a flat semi-transparent bar.
  - Any uncategorized rows are summarized below (e.g. "3 uncategorized submissions").
- **Student Growth Trend** — line chart of submissions over time (day / week / month toggle).
- **Counts by Column** — horizontal bar chart; the user picks any column to group by. Defaults to the detected University column.
- **Recent Submissions** — last five, avatar + name + university + date.
- **Field Summary** — for each whitelisted field, how many submissions have it filled.

### 5.2 Submissions (`#/submissions`)

A tabular view of only the whitelisted columns:

- Search box across all visible columns.
- Column filter (restrict search to one column).
- Date field + date range filter.
- Sortable columns (click header).
- Resizable columns (drag the 6px handle on the right edge of each header). Widths persist per column name in `localStorage`.
- CSV / PDF export of the currently-filtered view.

### 5.3 Reports (`#/reports`)

- Date-range inputs.
- Two export cards: **Download PDF Report** and **Download CSV**.
- Summary stats: total submissions, how many fall in the selected date range, number of visible fields, earliest submission date.

---

## 6. Field detection — the heart of the system

Because Kobo form field names vary, the dashboard doesn't hard-code them. On every data load, it scans the Kobo column names and matches them against patterns in `app.js` (`COLUMN_PATTERNS`):

| Key         | Display label        | Patterns matched (first match wins)                                         |
| ----------- | -------------------- | --------------------------------------------------------------------------- |
| name        | Student Name         | `full_name`, `student_name`, `fullname`, bare `name`                         |
| email       | Email                | anything with `email` or `e-mail`                                           |
| phone       | Phone                | `phone`, `mobile`, bare `tel`                                              |
| university  | University           | `facility`, `university`, `institution`, `school`, `college`, `campus`     |
| category    | Preferred Category   | `preferred_category`, `category`, `calling`, `ministry_area`               |

System fields starting with `_`, `formhub/`, or `meta/` are hidden by default — except `_submission_time` which is always shown (relabeled "Submitted"). These are the only columns the Submissions table and all exports use.

**Fallback**: if nothing was detected (e.g. your form uses names the patterns miss), the whitelist falls back to *all* columns so the table isn't blank.

To adjust the patterns, edit the `COLUMN_PATTERNS` array near the top of `public/app.js`.

---

## 7. Preferred Category — targets

Taken from the Django `seed_data.py` command. Matching is done against the value of the detected category column using keyword patterns:

| Key       | Label                                         | Target  | Pattern keywords           |
| --------- | --------------------------------------------- | ------- | -------------------------- |
| gospel    | Minister's Calling for Gospel                 | 50      | `gospel`, `minister`       |
| political | Political & Government Faithful Leaders       | 100     | `politic`, `govern`        |
| worship   | Worship & Praises                             | 300     | `worship`, `prais`         |
| business  | Business and Investors                        | 200     | `business`, `invest`       |
| career    | Careers and Faithful Workers                  | 350     | `career`, `work`           |
| content   | Content Creators                              | *none*  | `content`, `creator`       |

Content Creators intentionally has no target — it's tracked but not scored against a goal.

Multi-select Kobo values (space / semicolon / comma separated) are supported: each token is matched independently so a submission tagged "gospel worship" counts toward both.

To change targets, edit `CATEGORY_TARGETS` near the top of `public/app.js`.

---

## 8. University name normalization

Kobo users sometimes enter the same university differently (`EASTC`, `Eastc`, `  eastc  `). On data load, every value in the detected university column is normalized by:

1. Trimming whitespace from both ends.
2. Collapsing internal whitespace runs to a single space.
3. Uppercasing.

So `"EASTC"`, `"Eastc"`, `" eastc "`, `"East c"` all become `"EASTC"` (well, `"EAST C"` for the last — collapse doesn't merge letters). They collapse to a single bucket everywhere: the "Universities Reached" tile, the "Counts by Column" bar chart, filter dropdowns, exports.

The original raw value is overwritten in memory on load — no round-trip back to Kobo.

---

## 9. Security / access control

- **Auth**: optional password gate via `DASHBOARD_PASSWORD` env var. If unset, dashboard is public to anyone with the URL.
- Password is sent via `X-Dashboard-Password` header. Over HTTPS (Vercel enforces it), this is safe from on-the-wire interception.
- **No write path**: the dashboard is read-only. Even an attacker who guesses the password can only read Kobo submissions — they can't modify, delete, or create.
- **Secrets**: `KOBO_TOKEN` only lives in Vercel env vars, never in the frontend or Git. The `.env.example` file has placeholder values.
- **CSP**: not yet configured. Could be hardened later to restrict CDN sources.

---

## 10. Exports

- **CSV**: `campus-impact-YYYYMMDD-HHMM.csv`, UTF-8, comma-separated, double-quoted when needed. Uses only the whitelisted columns and their friendly display names. Preferred Category cells are expanded to the full label.
- **PDF**: landscape A4, gold brand header, auto-paginated table. Via jsPDF + autoTable loaded from CDN. Same columns and formatting rules as CSV.

Both honor the active date range and search filter when triggered from the Submissions page. On the Dashboard the "Download PDF" button exports the full dataset.

---

## 11. Known limitations & caveats

- **Pagination cap**: the serverless function fetches at most 20 pages × 1000 submissions = 20,000 rows per load. Increase `MAX_PAGES` in `api/submissions.py` if you outgrow this.
- **No server-side caching**: every page load re-fetches from Kobo. If Kobo rate-limits or goes down, the dashboard breaks. Could be fixed by caching responses in Vercel Edge Config or similar.
- **No live data refresh**: the "Live" badge is cosmetic — click Refresh (or reload the page) to pull new data.
- **Column detection is heuristic**: if the Kobo form uses non-English field names (e.g. Swahili `taasisi` for institution), patterns won't match and the whitelist falls back to showing all columns. Fix: add the new names to `COLUMN_PATTERNS` in `app.js`.
- **Preferred Category is keyword-matched**: if a submission's category value is just a short code like `cat5`, patterns won't recognize it and it'll be counted as uncategorized.
- **PDF export is client-side**: for very large tables, jsPDF can be slow and memory-heavy in the browser.

---

## 12. Change log

| Date       | Commit    | Change                                                                               |
| ---------- | --------- | ------------------------------------------------------------------------------------ |
| 2026-11-28 | `8579d05` | Initial backend function + minimal frontend table + CSV/PDF export                   |
| 2026-11-29 | `c907044` | Rebuild UI to match the Django look (sidebar, topbar, stat tiles, cards, charts)     |
| 2026-11-29 | `c77063e` | Fix `[hidden]` CSS specificity so login card actually disappears after login         |
| 2026-11-29 | `9e7f236` | Whitelist columns, friendly names, category targets, university name normalization   |

---

## 13. Future work (ideas, not scheduled)

- Server-side cache for the Kobo response (reduce load time, handle outages).
- Live polling (auto-refresh every N minutes) so the "Live" badge means something.
- Per-user roles (viewer vs admin) if the dashboard ever needs write actions.
- A university map page using Leaflet, like the Django app had — would need Kobo submissions to carry lat/lng.
- A proper configuration UI so admins can tune `COLUMN_PATTERNS`, `CATEGORY_TARGETS`, and university normalization without editing code.
- Internationalization (Swahili / English toggle).