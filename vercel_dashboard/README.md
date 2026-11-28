# Campus Impact Dashboard (Vercel + KoboToolbox)

Serverless dashboard that reads submissions from a KoboToolbox form and displays them with search, sort, and CSV/PDF export. No database — Kobo is the source of truth.

## Structure

```
vercel_dashboard/
  api/
    submissions.py      # Vercel Python function, pulls data from Kobo API
  public/
    index.html          # Dashboard UI
    app.js              # Client-side logic (fetch, filter, sort, export)
    styles.css          # Styling
  vercel.json           # Vercel routing
  requirements.txt      # (empty — stdlib only)
```

## Environment variables

Set these in the Vercel project (Settings → Environment Variables):

| Variable              | Required | Example                              | Purpose                                    |
| --------------------- | -------- | ------------------------------------ | ------------------------------------------ |
| `KOBO_TOKEN`          | yes      | `abcd1234...`                        | Kobo API token (Account Settings → API)    |
| `KOBO_FORM_UID`       | yes      | `aXYZ123...`                         | The form's UID (seen in Kobo form URL)     |
| `KOBO_BASE_URL`       | no       | `https://kf.kobotoolbox.org`         | Kobo server URL (default is kf.kobo)       |
| `DASHBOARD_PASSWORD`  | no       | `some-strong-password`               | If set, dashboard prompts for this password |

If `DASHBOARD_PASSWORD` is omitted the dashboard is public — anyone with the URL can view it.

## Deploying to Vercel

1. Push `vercel_dashboard/` to a Git repo (or import this folder directly).
2. In Vercel, create a new project pointing at this directory.
3. Add the env vars listed above.
4. Deploy. Vercel detects `vercel.json` and wires up the function + static files.

## Local preview

The Python handler uses only stdlib. To test locally, install the Vercel CLI and run `vercel dev` from inside `vercel_dashboard/`.