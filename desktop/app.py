"""Inkbind Desktop - local Windows app shell.

Runs the existing FastAPI backend (server/main.py) and the static frontend
(web/) from a single embedded local server, then opens it in a native window
via pywebview. No internet connection and no separately-running server
required - this is the same app as the hosted version, packaged to run
entirely on the user's machine.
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

    webview.create_window(
        "Inkbind",
        f"http://{HOST}:{port}/index.html",
        width=1320,
        height=880,
        min_size=(960, 640),
    )
    webview.start()


if __name__ == "__main__":
    main()
