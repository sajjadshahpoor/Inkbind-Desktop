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
showing the tool-picker home page.
"""
import os
import socket
import sys
import threading
import time
import urllib.request

if not getattr(sys, "frozen", False):
    _SERVER_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "server")
    sys.path.insert(0, _SERVER_DIR)

from fastapi import HTTPException  # noqa: E402
from fastapi.responses import FileResponse  # noqa: E402
from fastapi.staticfiles import StaticFiles  # noqa: E402
from main import app  # noqa: E402  (server/main.py, made importable above)

import uvicorn  # noqa: E402
import webview  # noqa: E402

HOST = "127.0.0.1"
PREFERRED_PORT = 8000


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


@app.get("/api/desktop/pending-open")
def desktop_pending_open():
    if _OPEN_PATH:
        return {"path": _OPEN_PATH, "name": os.path.basename(_OPEN_PATH)}
    return {"path": None, "name": None}


@app.get("/api/desktop/file")
def desktop_file(path: str):
    if _norm(path) not in _ALLOWED_LOCAL_FILES:
        raise HTTPException(status_code=403, detail="Path not permitted")
    return FileResponse(path, media_type="application/pdf")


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


def main() -> None:
    port = _free_port(PREFERRED_PORT)
    threading.Thread(target=_run_server, args=(port,), daemon=True).start()
    _wait_until_ready(f"http://{HOST}:{port}/api/health")

    landing_page = "edit.html" if _OPEN_PATH else "index.html"
    webview.create_window(
        "Inkbind",
        f"http://{HOST}:{port}/{landing_page}",
        width=1320,
        height=880,
        min_size=(960, 640),
    )
    webview.start()


if __name__ == "__main__":
    main()
