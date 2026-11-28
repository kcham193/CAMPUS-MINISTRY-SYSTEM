import json
import os
import urllib.request
import urllib.error
from http.server import BaseHTTPRequestHandler


KOBO_BASE_URL = os.environ.get("KOBO_BASE_URL", "https://kf.kobotoolbox.org").rstrip("/")
KOBO_TOKEN = os.environ.get("KOBO_TOKEN", "")
KOBO_FORM_UID = os.environ.get("KOBO_FORM_UID", "")
DASHBOARD_PASSWORD = os.environ.get("DASHBOARD_PASSWORD", "")

MAX_PAGES = 20
PAGE_SIZE = 1000


def fetch_all_submissions():
    if not KOBO_TOKEN or not KOBO_FORM_UID:
        raise RuntimeError("Missing KOBO_TOKEN or KOBO_FORM_UID environment variable")

    collected = []
    url = f"{KOBO_BASE_URL}/api/v2/assets/{KOBO_FORM_UID}/data/?format=json&limit={PAGE_SIZE}"
    pages = 0

    while url and pages < MAX_PAGES:
        req = urllib.request.Request(
            url,
            headers={
                "Authorization": f"Token {KOBO_TOKEN}",
                "Accept": "application/json",
            },
        )
        with urllib.request.urlopen(req, timeout=20) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
        collected.extend(payload.get("results", []))
        url = payload.get("next")
        pages += 1

    return collected


class handler(BaseHTTPRequestHandler):
    def do_GET(self):
        if DASHBOARD_PASSWORD:
            provided = self.headers.get("X-Dashboard-Password", "")
            if provided != DASHBOARD_PASSWORD:
                self._write_json(401, {"error": "Unauthorized"})
                return

        try:
            results = fetch_all_submissions()
        except urllib.error.HTTPError as e:
            self._write_json(e.code, {"error": f"Kobo API error: {e.reason}"})
            return
        except Exception as e:
            self._write_json(500, {"error": str(e)})
            return

        self._write_json(200, {"count": len(results), "results": results})

    def _write_json(self, status, body):
        data = json.dumps(body).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)