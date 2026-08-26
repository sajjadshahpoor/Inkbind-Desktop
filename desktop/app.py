"""Inkbind Desktop - local Windows app shell.

Runs the existing FastAPI backend (server/main.py) and the static frontend
(web/) from a single embedded local server, then opens it in a native window
via pywebview. No internet connection and no separately-running server
required - this is the same app as the hosted version, packaged to run
entirely on the user's machine.

Also acts as a PDF viewer/editor the way Explorer expects a PDF app to:
when Windows launches this exe with a file path argument (double-click, or
right-click -> Open with, once installed via installer/installer.iss's file
association), that file is opened straight into the editor instead of
showing the tool-picker home page. Single-instance: if Inkbind is already
running, a second launch hands its file to that instance as a new tab and
exits rather than opening a second window (see _redirect_to_running_instance
and shell.js).
"""
import base64
import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request
import uuid

if not getattr(sys, "frozen", False):
    _SERVER_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "server")
    sys.path.insert(0, _SERVER_DIR)

from fastapi import HTTPException  # noqa: E402
from fastapi.responses import FileResponse  # noqa: E402
from fastapi.staticfiles import StaticFiles  # noqa: E402
from main import app  # noqa: E402  (server/main.py, made importable above)
from pydantic import BaseModel  # noqa: E402

import uvicorn  # noqa: E402
import webview  # noqa: E402

HOST = "127.0.0.1"
PREFERRED_PORT = 8000

# The single source of truth for the app version - bump this on every
# release. build.ps1 reads it back out and passes it to Inno Setup as
# /DMyAppVersion=..., so installer/installer.iss never needs its own copy.
APP_VERSION = "1.6.9"
GITHUB_REPO = "sajjadshahpoor/Inkbind-Desktop"


def _parse_version(v: str):
    """'v1.6.0' -> (1, 6, 0), for tuple comparison. Non-numeric segments (a
    stray suffix like '-beta') fall back to 0 rather than raising, since this
    only ever needs to answer "is latest newer than current"."""
    parts = []
    for p in v.strip().lstrip("vV").split("."):
        digits = "".join(ch for ch in p if ch.isdigit())
        parts.append(int(digits) if digits else 0)
    return tuple(parts)


def _resource_dir(name: str) -> str:
    if getattr(sys, "frozen", False):
        return os.path.join(sys._MEIPASS, name)
    return os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), name)


def _norm(path: str) -> str:
    return os.path.normcase(os.path.abspath(path))


# The path Windows passes when this exe is launched via double-click / "Open
# with" on a .pdf (see installer/installer.iss's file association). Only
# paths the OS itself vouched for this way are ever readable through the
# endpoints below - this is deliberately not a general "read any path" API,
# since the local server has no auth and any process on the machine can reach
# 127.0.0.1.
_OPEN_PATH = None
if len(sys.argv) > 1 and sys.argv[1]:
    _candidate = os.path.abspath(sys.argv[1])
    if os.path.isfile(_candidate) and _candidate.lower().endswith(".pdf"):
        _OPEN_PATH = _candidate

_ALLOWED_LOCAL_FILES = {_norm(_OPEN_PATH)} if _OPEN_PATH else set()

# Files waiting to be opened as a tab in shell.html. The CLI-launched file
# (if any) is deliberately NOT seeded in here directly - shell.js fetches it
# separately via /api/desktop/initial-open-path, only after it has already
# queued every restored-session tab (see restoreSession() there). Since
# whichever tab lands last in this queue is the one that ends up active
# (createTab() activates each tab as it's made), seeding the CLI file here
# immediately - before shell.html even loads - would let session-restored
# tabs land after it and steal activation: the file the user just explicitly
# double-clicked would silently end up buried behind whatever tabs happened
# to be open last time, instead of being the one actually shown.
#
# More paths can arrive later from a second launch of this exe while this
# instance is already running (see _redirect_to_running_instance below),
# which is what makes "open a PDF while Inkbind is already open" land as a
# new tab in the existing window instead of a second window.
_PENDING_TABS_LOCK = threading.Lock()
_PENDING_TABS = []


@app.get("/api/desktop/ping")
def desktop_ping():
    return {"app": "inkbind-desktop"}


class OpenTabIn(BaseModel):
    path: str


@app.post("/api/desktop/open-tab")
def desktop_open_tab(body: OpenTabIn):
    p = os.path.abspath(body.path)
    if not os.path.isfile(p) or not p.lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Not a PDF file")
    _ALLOWED_LOCAL_FILES.add(_norm(p))
    with _PENDING_TABS_LOCK:
        _PENDING_TABS.append(p)
    return {"ok": True}


@app.get("/api/desktop/pending-tabs")
def desktop_pending_tabs():
    with _PENDING_TABS_LOCK:
        drained, _PENDING_TABS[:] = list(_PENDING_TABS), []
    return [{"path": p, "name": os.path.basename(p)} for p in drained]


@app.get("/api/desktop/initial-open-path")
def desktop_initial_open_path():
    # One-shot: shell.js calls this exactly once per load, after
    # restoreSession() has already queued the previous session's tabs, so
    # this file's tab is created (and so activated) last. Consuming it here
    # means a second call - there shouldn't be one, but this makes it
    # harmless rather than re-queuing the same tab twice - just returns None.
    global _OPEN_PATH
    path = _OPEN_PATH
    _OPEN_PATH = None
    return {"path": path}


@app.get("/api/desktop/has-pending-tabs")
def desktop_has_pending_tabs():
    # Non-destructive peek (unlike pending-tabs above, which drains the
    # queue) - every non-editor page polls this so that if a second launch
    # hands off a file while, say, index.html or merge.html is showing, the
    # window redirects to shell.html instead of silently sitting on a queued
    # file forever. shell.html is the only thing that actually drains the
    # queue, via pending-tabs.
    with _PENDING_TABS_LOCK:
        return {"pending": len(_PENDING_TABS) > 0}


@app.get("/api/desktop/file")
def desktop_file(path: str):
    if _norm(path) not in _ALLOWED_LOCAL_FILES:
        raise HTTPException(status_code=403, detail="Path not permitted")
    return FileResponse(path, media_type="application/pdf")


# Saved signatures/initials, so they carry over between documents and app
# restarts without needing an account. Stored as one JSON file per user in
# %APPDATA% (Roaming) rather than next to the installed exe, so they survive
# an update or reinstall - the same place Windows apps are expected to keep
# per-user data. This is desktop-only: the hosted web app has no backend to
# persist to, so it keeps using localStorage (see edit.js).
SIGNATURES_MAX_PER_MODE = 6
SIGNATURES_MAX_DATA_URL_LEN = 2_000_000  # ~1.5MB decoded; well above any real signature
_sig_lock = threading.Lock()


def _signatures_path() -> str:
    base = os.environ.get("APPDATA") or os.path.expanduser("~")
    directory = os.path.join(base, "Inkbind")
    os.makedirs(directory, exist_ok=True)
    return os.path.join(directory, "signatures.json")


def _load_signatures() -> dict:
    path = _signatures_path()
    if not os.path.isfile(path):
        return {}
    try:
        with open(path, "r", encoding="utf-8") as f:
            data = json.load(f)
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def _save_signatures(data: dict) -> None:
    path = _signatures_path()
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f)
    os.replace(tmp, path)


class SavedSignatureIn(BaseModel):
    mode: str
    dataUrl: str


@app.get("/api/desktop/signatures")
def list_signatures(mode: str):
    with _sig_lock:
        return _load_signatures().get(mode, [])


@app.post("/api/desktop/signatures")
def add_signature(body: SavedSignatureIn):
    if body.mode not in ("signature", "initials"):
        raise HTTPException(status_code=400, detail="Invalid mode")
    if not body.dataUrl.startswith("data:image/") or len(body.dataUrl) > SIGNATURES_MAX_DATA_URL_LEN:
        raise HTTPException(status_code=400, detail="Invalid image data")
    with _sig_lock:
        data = _load_signatures()
        items = data.get(body.mode, [])
        items.insert(0, {"id": "sig-" + uuid.uuid4().hex[:12], "dataUrl": body.dataUrl})
        data[body.mode] = items[:SIGNATURES_MAX_PER_MODE]
        _save_signatures(data)
        return data[body.mode]


@app.delete("/api/desktop/signatures/{sig_id}")
def delete_signature(sig_id: str, mode: str):
    with _sig_lock:
        data = _load_signatures()
        items = data.get(mode, [])
        data[mode] = [item for item in items if item.get("id") != sig_id]
        _save_signatures(data)
        return data[mode]


app.mount("/", StaticFiles(directory=_resource_dir("web"), html=True), name="web")


def _free_port(preferred: int) -> int:
    for port in (preferred, 0):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            try:
                s.bind((HOST, port))
                return s.getsockname()[1]
            except OSError:
                continue
    raise RuntimeError("Could not find a free port")


def _run_server(port: int) -> None:
    uvicorn.run(app, host=HOST, port=port, log_level="warning")


def _wait_until_ready(url: str, timeout: float = 15.0) -> None:
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            urllib.request.urlopen(url, timeout=0.5)
            return
        except Exception:
            time.sleep(0.1)


def _already_running() -> bool:
    try:
        with urllib.request.urlopen(f"http://{HOST}:{PREFERRED_PORT}/api/desktop/ping", timeout=0.3) as r:
            data = json.loads(r.read().decode("utf-8"))
            return data.get("app") == "inkbind-desktop"
    except Exception:
        return False


def _foreground_existing_window() -> None:
    if os.name != "nt":
        return
    try:
        import ctypes

        hwnd = ctypes.windll.user32.FindWindowW(None, "Inkbind")
        if hwnd:
            ctypes.windll.user32.ShowWindow(hwnd, 9)  # SW_RESTORE
            ctypes.windll.user32.SetForegroundWindow(hwnd)
    except Exception:
        pass


def _redirect_to_running_instance() -> None:
    if _OPEN_PATH:
        try:
            req = urllib.request.Request(
                f"http://{HOST}:{PREFERRED_PORT}/api/desktop/open-tab",
                data=json.dumps({"path": _OPEN_PATH}).encode("utf-8"),
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            urllib.request.urlopen(req, timeout=2)
        except Exception:
            pass
    _foreground_existing_window()


_save_window_ref = {}  # populated with the real window after create_window() returns - see main()


_SAVE_FILE_TYPE_LABELS = {
    ".pdf": "PDF Files",
    ".zip": "ZIP Files",
    ".docx": "Word Documents",
    ".xlsx": "Excel Workbooks",
    ".pptx": "PowerPoint Presentations",
    ".jpg": "JPEG Images",
    ".jpeg": "JPEG Images",
    ".png": "PNG Images",
    ".txt": "Text Files",
    ".html": "HTML Files",
}


class DesktopApi:
    """Exposed to the frontend as window.pywebview.api (see
    inkbindSaveFile()/findPywebviewApi() in desktop-save.js, used by every
    tool page, and shell.js). Covers the bits a bare WebView2 control can't
    do the way a real browser or a native app would: actually saving a file
    when "Save" is clicked (a clicked <a download> link doesn't reliably
    fire a real save here), and updating the OS window title to reflect the
    active document like a native app.

    Deliberately does NOT store the window as self.window (or set anything in
    __init__ at all): doing either creates a reference cycle with pywebview's
    own window->api link for the JS bridge, which hangs the whole app at
    startup - window.create_window() never returns and the window sits
    "Not Responding" forever. Confirmed by bisection: an api object with no
    __init__ and no attribute pointing back to the window starts fine; the
    moment either exists, it hangs. The module-level _save_window_ref dict
    above avoids the object holding a direct reference to the window at all.
    """

    def save_file_bytes(self, base64_data: str, suggested_filename: str):
        try:
            data = base64.b64decode(base64_data)
        except Exception:
            return {"ok": False, "error": "Invalid file data"}

        window = _save_window_ref.get("window")
        if not window:
            return {"ok": False, "error": "Window not ready"}

        suggested_filename = suggested_filename or "document"
        ext = os.path.splitext(suggested_filename)[1].lower()
        if ext:
            label = _SAVE_FILE_TYPE_LABELS.get(ext, f"{ext[1:].upper()} Files")
            file_types = (f"{label} (*{ext})",)
        else:
            file_types = ()

        result = window.create_file_dialog(
            webview.FileDialog.SAVE,
            save_filename=suggested_filename,
            file_types=file_types,
        )
        if not result:
            return {"ok": False, "canceled": True}

        path = result if isinstance(result, str) else result[0]
        try:
            with open(path, "wb") as f:
                f.write(data)
        except Exception as exc:
            return {"ok": False, "error": str(exc)}

        return {"ok": True, "path": path}

    def pick_pdf_file(self):
        """Native Open dialog for shell.js's shared Open button - unlike
        loadFile() in edit.js (which replaces the current tab's document),
        the picked path is handed back here so shell.js can open it in a
        brand-new tab via createTab(), the same way Acrobat's Open always
        adds a tab rather than replacing whichever one is active.
        """
        window = _save_window_ref.get("window")
        if not window:
            return {"ok": False, "error": "Window not ready"}

        result = window.create_file_dialog(
            webview.FileDialog.OPEN,
            file_types=("PDF Files (*.pdf)",),
        )
        if not result:
            return {"ok": False, "canceled": True}

        path = result if isinstance(result, str) else result[0]
        if not os.path.isfile(path) or not path.lower().endswith(".pdf"):
            return {"ok": False, "error": "Not a PDF file"}

        _ALLOWED_LOCAL_FILES.add(_norm(path))
        return {"ok": True, "path": path, "name": os.path.basename(path)}

    def set_window_title(self, title: str):
        window = _save_window_ref.get("window")
        if window:
            window.set_title(title or "Inkbind")
        return {"ok": bool(window)}

    def get_app_version(self):
        return {"version": APP_VERSION}

    def check_for_update(self):
        try:
            req = urllib.request.Request(
                f"https://api.github.com/repos/{GITHUB_REPO}/releases/latest",
                headers={"User-Agent": "InkbindDesktop", "Accept": "application/vnd.github+json"},
            )
            with urllib.request.urlopen(req, timeout=8) as r:
                release = json.loads(r.read().decode("utf-8"))
        except Exception as exc:
            return {"ok": False, "error": str(exc)}

        latest_tag = release.get("tag_name", "")
        download_url = next(
            (a.get("browser_download_url") for a in release.get("assets", [])
             if a.get("name", "").lower().endswith(".exe")),
            None,
        )
        if not download_url:
            return {"ok": False, "error": "No installer found in the latest release"}

        return {
            "ok": True,
            "current": APP_VERSION,
            "latest": latest_tag,
            "available": _parse_version(latest_tag) > _parse_version(APP_VERSION),
            "downloadUrl": download_url,
        }

    def install_update(self, download_url: str):
        try:
            installer_path = os.path.join(tempfile.gettempdir(), "InkbindDesktop-Setup-update.exe")
            req = urllib.request.Request(download_url, headers={"User-Agent": "InkbindDesktop"})
            with urllib.request.urlopen(req, timeout=60) as r, open(installer_path, "wb") as f:
                shutil.copyfileobj(r, f)
        except Exception as exc:
            return {"ok": False, "error": str(exc)}

        # /CLOSEAPPLICATIONS and /RESTARTAPPLICATIONS ([Setup]'s
        # CloseApplications=yes/RestartApplications=yes) ask Inno Setup's
        # Restart Manager integration to close this running exe and reopen it
        # afterward, kept here as a defense-in-depth fallback - but in
        # practice Restart Manager can fail to actually close a
        # pywebview/WebView2 app in time (it doesn't participate in the
        # WM_QUERYENDSESSION shutdown protocol out of the box), producing a
        # real "DeleteFile failed; code 5. Access is denied" error on the
        # running exe instead of a clean update. /LOG gives anything that
        # still goes wrong here a diagnosable trail, since this all runs
        # silently with no console the user could otherwise check.
        installer_log = os.path.join(tempfile.gettempdir(), "inkbind-installer.log")
        try:
            subprocess.Popen(
                [
                    installer_path, "/VERYSILENT", "/NORESTART", "/CLOSEAPPLICATIONS", "/RESTARTAPPLICATIONS",
                    f"/LOG={installer_log}",
                ],
                close_fds=True,
            )
        except Exception as exc:
            return {"ok": False, "error": str(exc)}

        # Also kill this process ourselves, from a separate detached watchdog
        # process rather than in-process (an earlier version used
        # threading.Timer(1.0, lambda: os._exit(0)) here, which in testing
        # did not reliably run in time - the installer still hit the same
        # "Access is denied" on the running exe, meaning whatever was
        # blocking that thread inside our own interpreter, os._exit() from a
        # background thread is not a dependable way to guarantee this process
        # actually dies before the installer needs it to). A short-lived
        # `cmd /c timeout ... & taskkill` is external to our own process
        # entirely, so it terminates us via the OS's own process management
        # regardless of anything happening in our threads or event loop -
        # the installer needs our lock on the exe released before it reaches
        # its file-replace step, and this is the one guaranteed way to do
        # that on a deadline we don't control.
        try:
            subprocess.Popen(
                ["cmd", "/c", f"timeout /t 1 /nobreak >nul & taskkill /F /PID {os.getpid()}"],
                creationflags=subprocess.CREATE_NO_WINDOW,
                close_fds=True,
            )
        except Exception:
            pass  # Best effort - CloseApplications=yes above is still a fallback.

        return {"ok": True}


def main() -> None:
    # Single-instance: a second launch (e.g. double-clicking another PDF
    # while Inkbind is already open) hands its file to the running instance
    # as a new tab and exits, instead of opening a second window.
    if _already_running():
        _redirect_to_running_instance()
        return

    port = _free_port(PREFERRED_PORT)
    threading.Thread(target=_run_server, args=(port,), daemon=True).start()
    _wait_until_ready(f"http://{HOST}:{port}/api/health")

    landing_page = "shell.html" if _OPEN_PATH else "index.html"
    desktop_api = DesktopApi()
    window = webview.create_window(
        "Inkbind",
        f"http://{HOST}:{port}/{landing_page}",
        width=1320,
        height=880,
        min_size=(960, 640),
        js_api=desktop_api,
    )
    _save_window_ref["window"] = window
    webview.start()


if __name__ == "__main__":
    main()
