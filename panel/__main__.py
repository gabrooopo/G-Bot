"""The panel web server.   python -m panel   [--host 0.0.0.0] [--port 8787] [--start]

- starts / stops / restarts the bot (as a child process) and shows its console
- password login, then passes money / admins / messages requests to the control API in the bot
stdlib only, nothing to install.
"""
import argparse
import atexit
import collections
import hmac
import http.client
import json
import mimetypes
import os
import re
import secrets
import signal
import subprocess
import sys
import threading
import time
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

from .config import BASE_DIR, load_config

WEB_DIR = Path(__file__).resolve().parent / "web"
ANSI = re.compile(r"\x1b\[[0-9;?]*[A-Za-z]")
SESSION_SECONDS = 12 * 3600
MAX_BODY = 64 * 1024
# only these bot-side paths can be reached through the panel
PROXY_ALLOWED = re.compile(
    r"^/(status|members|channels|send|embed|economy|economy/(money|flips|luck)|admins|admins/(add|remove))$"
)


# ====================================================================== bot process
class BotProcess:
    """Runs `python -m panel.runner` and keeps the last console lines."""

    def __init__(self, config: dict):
        self.config = config
        self.proc = None
        self.started_at = None
        self.exit_code = None
        self.lock = threading.RLock()
        self.lines = collections.deque(maxlen=3000)  # (seq, text)
        self.seq = 0

    # ---- console
    def add_line(self, text: str) -> None:
        with self.lock:
            self.lines.append((self.seq, text))
            self.seq += 1

    def lines_since(self, since: int):
        with self.lock:
            return [{"n": n, "t": t} for n, t in self.lines if n >= since], self.seq

    @staticmethod
    def echo(text: str) -> None:
        """Prints a line in the terminal where the panel runs."""
        try:
            print(text, flush=True)
        except (OSError, ValueError):
            pass

    def _read_output(self, proc) -> None:
        try:
            for raw in proc.stdout:
                line = ANSI.sub("", raw.rstrip("\r\n"))
                self.add_line(line)                      # the web console
                self.echo(line)                          # and this terminal too
        except (ValueError, OSError):
            pass
        code = proc.wait()
        with self.lock:
            if self.proc is proc:
                self.exit_code = code
        self.add_line(f"[panel] البوت وقف (رمز الخروج {code})")
        self.echo(f"{time.strftime('%H:%M:%S')} PANEL   bot process stopped (exit code {code})")

    # ---- state
    def running(self) -> bool:
        with self.lock:
            return self.proc is not None and self.proc.poll() is None

    def snapshot(self) -> dict:
        with self.lock:
            running = self.running()
            return {
                "running": running,
                "pid": self.proc.pid if running else None,
                "started_at": self.started_at if running else None,
                "exit_code": None if running else self.exit_code,
            }

    # ---- bot API (the control API inside the bot)
    def api_call(self, method: str, path: str, body=None, timeout: float = 8.0):
        """-> (http status, dict). Status 503 when the bot is not reachable."""
        conn = http.client.HTTPConnection("127.0.0.1", int(self.config["api_port"]), timeout=timeout)
        try:
            payload = json.dumps(body).encode() if body is not None else None
            headers = {"X-Panel-Token": self.config["api_token"]}
            if payload is not None:
                headers["Content-Type"] = "application/json"
            conn.request(method, path, body=payload, headers=headers)
            response = conn.getresponse()
            raw = response.read()
            try:
                return response.status, json.loads(raw or b"{}")
            except json.JSONDecodeError:
                return 502, {"error": "رد غير مفهوم من البوت"}
        except (OSError, http.client.HTTPException):
            return 503, {"error": "البوت مو شغال، أو ما قدرت أوصل له"}
        finally:
            conn.close()

    def bot_online(self) -> bool:
        return self.api_call("GET", "/status", timeout=1.5)[0] == 200

    # ---- start / stop
    def start(self):
        """-> (ok, message)"""
        with self.lock:
            if self.running():
                return False, "البوت يشتغل من قبل"
            if self.bot_online():
                return False, "فيه بوت شغال برا اللوحة. اضغط إيقاف أول، وبعدها شغّله من هنا"
            if not (BASE_DIR / "main.py").exists():
                return False, "ما لقيت main.py بمجلد المشروع"
            env = dict(os.environ, PYTHONUNBUFFERED="1", PYTHONIOENCODING="utf-8")
            try:
                self.proc = subprocess.Popen(
                    [sys.executable, "-m", "panel.runner"],
                    cwd=str(BASE_DIR), env=env, stdin=subprocess.DEVNULL,
                    stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                    text=True, encoding="utf-8", errors="replace", bufsize=1,
                    start_new_session=(os.name != "nt"),
                )
            except OSError as e:
                return False, f"ما قدرت أشغّل البوت: {e}"
            self.started_at, self.exit_code = time.time(), None
            self.add_line("[panel] جاري تشغيل البوت...")
            self.echo(f"{time.strftime('%H:%M:%S')} PANEL   starting the bot...")
            threading.Thread(target=self._read_output, args=(self.proc,), daemon=True).start()
            return True, "انشغّل البوت"

    def stop(self, wait: float = 8.0):
        """Asks the bot to close nicely, then terminates it. Also stops a bot that
        was started outside the panel (through its control API)."""
        with self.lock:
            proc = self.proc if self.running() else None
        if proc is None and not self.bot_online():
            return False, "البوت واقف أصلاً"
        self.api_call("POST", "/shutdown", {}, timeout=3)  # graceful: closes the Discord connection
        deadline = time.time() + wait
        while time.time() < deadline:
            if proc is not None and proc.poll() is not None:
                break
            if proc is None and not self.bot_online():
                break
            time.sleep(0.2)
        if proc is not None and proc.poll() is None:
            proc.terminate()
            try:
                proc.wait(4)
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.wait(4)
        return True, "وقف البوت"

    def restart(self):
        self.stop()
        return self.start()


# ====================================================================== web server
class Sessions:
    def __init__(self):
        self.tokens = {}
        self.failures = collections.defaultdict(list)
        self.lock = threading.Lock()

    def create(self) -> str:
        token = secrets.token_urlsafe(32)
        with self.lock:
            now = time.time()
            self.tokens = {t: e for t, e in self.tokens.items() if e > now}
            self.tokens[token] = now + SESSION_SECONDS
        return token

    def valid(self, token) -> bool:
        with self.lock:
            return bool(token) and self.tokens.get(token, 0) > time.time()

    def drop(self, token) -> None:
        with self.lock:
            self.tokens.pop(token, None)

    def blocked(self, ip: str) -> bool:
        with self.lock:
            recent = [t for t in self.failures[ip] if time.time() - t < 60]
            self.failures[ip] = recent
            return len(recent) >= 5

    def failed(self, ip: str) -> None:
        with self.lock:
            self.failures[ip].append(time.time())


def make_handler(config: dict, bot: BotProcess, sessions: Sessions):
    class Handler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"
        server_version = "BotPanel"

        def log_message(self, *args):
            pass

        # ---- helpers
        def send_json(self, status: int, payload: dict, headers: dict = None):
            data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "no-store")
            for k, v in (headers or {}).items():
                self.send_header(k, v)
            self.end_headers()
            self.wfile.write(data)

        def session_token(self):
            cookie = SimpleCookie(self.headers.get("Cookie", ""))
            return cookie["panel_session"].value if "panel_session" in cookie else None

        def authed(self) -> bool:
            return sessions.valid(self.session_token())

        def read_json(self):
            length = int(self.headers.get("Content-Length") or 0)
            if length > MAX_BODY:
                raise ValueError("big")
            raw = self.rfile.read(length) if length else b"{}"
            body = json.loads(raw or b"{}")
            if not isinstance(body, dict):
                raise ValueError("not an object")
            return body

        def same_origin(self) -> bool:
            origin = self.headers.get("Origin")
            return origin is None or urlparse(origin).netloc == self.headers.get("Host")

        # ---- static files
        def serve_static(self, path: str):
            name = "index.html" if path in ("/", "") else path.lstrip("/")
            target = (WEB_DIR / name).resolve()
            if WEB_DIR.resolve() not in target.parents or not target.is_file():
                return self.send_json(404, {"error": "غير موجود"})
            data = target.read_bytes()
            ctype = mimetypes.guess_type(target.name)[0] or "application/octet-stream"
            self.send_response(200)
            self.send_header("Content-Type", f"{ctype}; charset=utf-8" if ctype.startswith("text/") or ctype.endswith("javascript") else ctype)
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "no-cache")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Content-Security-Policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:")
            self.end_headers()
            self.wfile.write(data)

        # ---- routes
        def do_GET(self):
            url = urlparse(self.path)
            if not url.path.startswith("/api/"):
                return self.serve_static(url.path)
            if not self.authed():
                return self.send_json(401, {"error": "سجّل دخول أول"})
            if url.path == "/api/state":
                return self.api_state(url.query)
            if url.path.startswith("/api/b/"):
                return self.proxy("GET", url)
            self.send_json(404, {"error": "غير موجود"})

        def do_POST(self):
            url = urlparse(self.path)
            if not url.path.startswith("/api/") or not self.same_origin():
                return self.send_json(403, {"error": "مرفوض"})
            try:
                body = self.read_json()
            except (ValueError, json.JSONDecodeError):
                return self.send_json(400, {"error": "الطلب غلط"})

            if url.path == "/api/login":
                return self.api_login(body)
            if url.path == "/api/logout":
                sessions.drop(self.session_token())
                return self.send_json(200, {"ok": True}, {"Set-Cookie": "panel_session=; Max-Age=0; Path=/; HttpOnly; SameSite=Strict"})
            if not self.authed():
                return self.send_json(401, {"error": "سجّل دخول أول"})

            actions = {"/api/bot/start": bot.start, "/api/bot/stop": bot.stop, "/api/bot/restart": bot.restart}
            if url.path in actions:
                bot.echo(f"{time.strftime('%H:%M:%S')} PANEL   {url.path.rsplit('/', 1)[1]} requested from the panel")
                ok, message = actions[url.path]()
                return self.send_json(200 if ok else 409, {"ok": ok, "message": message} if ok else {"error": message})
            if url.path.startswith("/api/b/"):
                return self.proxy("POST", url, body)
            self.send_json(404, {"error": "غير موجود"})

        def api_login(self, body: dict):
            ip = self.client_address[0]
            if sessions.blocked(ip):
                return self.send_json(429, {"error": "محاولات كثيرة غلط، انتظر دقيقة وجرّب"})
            given = str(body.get("password", ""))
            if hmac.compare_digest(given.encode(), str(config["password"]).encode()):
                token = sessions.create()
                bot.echo(f"{time.strftime('%H:%M:%S')} PANEL   someone logged in to the panel ({ip})")
                cookie = f"panel_session={token}; Max-Age={SESSION_SECONDS}; Path=/; HttpOnly; SameSite=Strict"
                return self.send_json(200, {"ok": True}, {"Set-Cookie": cookie})
            sessions.failed(ip)
            bot.echo(f"{time.strftime('%H:%M:%S')} PANEL   wrong password from {ip}")
            self.send_json(401, {"error": "الباسوورد غلط. تلقاه بملف panel_config.json"})

        def api_state(self, query: str):
            try:
                since = int(dict(p.split("=", 1) for p in query.split("&") if "=" in p).get("since", 0))
            except ValueError:
                since = 0
            proc = bot.snapshot()
            status, info = bot.api_call("GET", "/status", timeout=1.5)
            online = status == 200
            lines, nxt = bot.lines_since(since)
            self.send_json(200, {
                **proc,
                "api_online": online,
                "external": online and not proc["running"],
                "bot": info if online else None,
                "lines": lines,
                "next": nxt,
                "server_time": time.time(),
            })

        def proxy(self, method: str, url, body=None):
            path = url.path[len("/api/b"):]
            if not PROXY_ALLOWED.match(path):
                return self.send_json(404, {"error": "غير موجود"})
            target = path + (f"?{url.query}" if url.query else "")
            status, payload = bot.api_call(method, target, body if method == "POST" else None)
            self.send_json(status, payload)

    return Handler


# ====================================================================== main
def main() -> None:
    parser = argparse.ArgumentParser(prog="python -m panel", description="Bot control panel")
    parser.add_argument("--host", default="127.0.0.1", help="0.0.0.0 lets other devices on your Wi-Fi open the panel")
    parser.add_argument("--port", type=int, help="panel port (default from panel_config.json, 8787)")
    parser.add_argument("--start", action="store_true", help="start the bot as soon as the panel starts")
    parser.add_argument("--reset-password", action="store_true", help="make a new password")
    args = parser.parse_args()

    config = load_config(create=True, reset_password=args.reset_password)
    port = args.port or int(config["panel_port"])
    bot = BotProcess(config)
    sessions = Sessions()

    try:
        server = ThreadingHTTPServer((args.host, port), make_handler(config, bot, sessions))
    except OSError as e:
        sys.exit(f"Cannot open port {port}: {e}\nTry another port:  python -m panel --port 8790")
    server.daemon_threads = True

    def shutdown(*_):
        raise KeyboardInterrupt

    signal.signal(signal.SIGTERM, shutdown)
    atexit.register(lambda: bot.running() and bot.stop())

    shown = "127.0.0.1" if args.host in ("0.0.0.0", "::") else args.host
    print("=" * 52)
    print(f"  Panel:     http://{shown}:{port}")
    print(f"  Password:  {config['password']}")
    print("  (password is saved in panel_config.json)")
    if args.host == "0.0.0.0":
        print("  open to other devices on your network")
    print("  Press Ctrl+C to stop the panel (this stops the bot too)")
    print("=" * 52)

    if args.start:
        ok, _ = bot.start()
        print("Bot started" if ok else "Bot did not start, open the panel to see why")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopping...")
    finally:
        server.server_close()
        if bot.running():
            bot.stop()


if __name__ == "__main__":
    main()
