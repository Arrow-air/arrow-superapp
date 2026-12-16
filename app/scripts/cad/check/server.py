"""Internal one-job-at-a-time evaluator. No public file service or persisted drafts."""
import hmac
from http.server import BaseHTTPRequestHandler, HTTPServer
import json
import os
from pathlib import Path
import re
import subprocess
import verify

ROOT = Path("/store")
SECRET = os.environ.pop("CAD_CHECK_TOKEN")
verify.ensure(re.fullmatch("[a-f0-9]{64}", SECRET), "Invalid service credential.")


class Handler(BaseHTTPRequestHandler):
    timeout = 10

    def log_message(self, *args):
        pass

    def send(self, code, obj):
        body = json.dumps(obj).encode("ascii")
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        self.send(200, {"version": verify.VERSION, "format": verify.FORMAT}) if self.path == "/healthz" else self.send(404, {})

    def do_POST(self):
        section = self.path.removeprefix("/rebuild/")
        auth = self.headers.get("Authorization", "").encode("ascii", "ignore")
        if self.path != "/rebuild/" + section or section not in verify.SECTIONS or not hmac.compare_digest(
                auth, ("Bearer " + SECRET).encode("ascii")):
            return self.send(404, {})
        length = self.headers.get("Content-Length", "")
        if not length.isdecimal() or len(length) > 8 or not 0 < int(length) <= verify.MAX:
            return self.send(413, {})
        try:
            raw = self.rfile.read(int(length))
            if len(raw) != int(length):
                return self.send(400, {})
            result = verify.rebuild(ROOT, section, raw)
        except subprocess.TimeoutExpired:
            return self.send(422, {"error": "Rebuild exceeded its time limit. Simplify the edit."})
        except ValueError as exc:
            # Only return known errors, not exceptions with untrusted source text.
            if re.fullmatch(r"Feature [0-9]+ failed to rebuild\. Check its references in SolidCraft\.", str(exc)):
                return self.send(422, {"error": str(exc)})
            return self.send(422, {"error": "Rebuild failed. Check the original import and all solid bodies."})
        except (TypeError, KeyError, AttributeError, IndexError, RecursionError, OverflowError):
            return self.send(422, {"error": "Invalid SolidCraft section."})
        except Exception:
            return self.send(503, {})
        self.send(200, result)


if __name__ == "__main__":
    HTTPServer(("0.0.0.0", 8083), Handler).serve_forever()
