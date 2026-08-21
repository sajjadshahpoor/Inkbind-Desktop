# Inkbind Desktop

Locally-installable Windows build of Inkbind, the PDF toolkit. Same app as the
hosted version (merge, split, convert, compress, edit & sign) with the same
style-preserving text-editing backend — packaged to install and run entirely
on the user's machine, no internet connection or separately-running server
required, and free forever (see [Cost & license](#cost--license--free-forever)
below).

Installing it also registers Inkbind as a PDF-opening app the way Acrobat
Reader does: double-click a `.pdf`, or right-click it and choose "Open with →
Inkbind", and it launches straight into the full editor with that file
already loaded — no upload step. Inkbind runs as a single window: opening a
second PDF while it's already running adds a tab to that window instead of
opening a second one, the way a browser handles a second link. See "Tabs and
multiple documents" below for how that works across two separate process
launches.

The editor itself is laid out like a dedicated viewer, not a web page with a
toolbar bolted on: opening a file collapses the marketing header, uses the
full window width (not just a centered 1180px column), and defaults to
fitting the page to that width. Zoom (50–200%, or exact fit-width) and page
up/down navigation round it out.

A PDF also opens into a clean, read-only-looking view by default — like
Acrobat Reader — with just that slim topbar and a prominent **Edit** button;
the tab/tool rows (Edit, Fill & Sign, Create Forms, Delete Pages, and all
their tools) only appear once you click it, at which point the button
becomes **Done** to drop back to viewing. This isn't just the tools being
visually hidden: existing text genuinely isn't editable in this view (`select`
never wins out over the reading view's forced `highlight` tool, and
`handleTextLayerClick` refuses to start a text edit while
`document.body.classList.contains('toolbar-hidden')`, regardless of tool
state) — the one thing you *can* do is select text to highlight it, which
stays the active tool across multiple highlights in a row instead of
reverting to Select the way it does once you're in the full editor (see the
`mouseup` handler right after `startBoxDrag` for how the highlight is
created, and its `nextTool` logic for the tool-stays-active behavior). A
**Save** button lives in this view too, so a highlight can be saved without
stepping into the full toolbar. See `setToolbarHidden()` in `edit.js`.

Highlighting snaps to the actual text, like Acrobat's highlighter, instead of
drawing an arbitrary rectangle: the highlight tool makes pdf.js's per-page
text layer (invisible, glyph-aligned spans it already renders for text
selection/search) mouse-interactive by swapping `pointer-events` between it
and the page overlay, so a click-drag becomes a native browser text
selection. On `mouseup`, `range.getClientRects()` turns that selection into
one tightly-fitted highlight rectangle per visual line (handling wrapped and
multi-line selections for free), each resolved to the right page via
`document.elementFromPoint()`. The resulting objects share the exact same
shape as the old drag-rectangle highlights, so undo/redo, serialization, and
zoom-rescaling all work unchanged.

Signatures and initials drawn, typed, or uploaded in the Fill & Sign modal
can be saved for reuse (the "Save for reuse" checkbox, on by default) and
carry over to future documents *and future launches of the app* — no account
needed. See "Saved signatures" below for where those live.

The copy throughout is written for a desktop app, not a ported website: no
"runs in your browser" (it doesn't have one), no cookie-consent banner (there
are no cookies, and nothing here needs a website-style consent flow), and the
existing-text-editing feature is described as what it actually is on
desktop — a local service that ships with the app and never leaves your
machine, not a remote server. `privacy.html` was rewritten from scratch on
that basis (see "Updating from Inkbind-Server" below for why these files no
longer track the hosted version verbatim).

- [`web/`](web/) — the frontend (merge, split, convert, compress, edit & sign).
  Static HTML/CSS/JS, no build step. Copied from Inkbind-Server's `web/`, with
  two small additions: `edit.html` always talks to the backend on whatever
  local origin is serving it (see below), and auto-loads a file the desktop
  shell queues up for it (see "Opening PDFs from Explorer" below). Also adds
  desktop-only files not present in Inkbind-Server: `shell.html` / `shell.js`,
  the tab bar around multiple open documents (see "Tabs and multiple
  documents" below), and `help-menu.js`, the app-rail's Help > Check for
  Updates dropdown shared by every page (see "Toolbar and in-app updates"
  below).
- [`server/`](server/) — the FastAPI + PyMuPDF backend, used only by the
  existing-text-editing feature. Copied unchanged from Inkbind-Server's
  `server/`.
- [`desktop/`](desktop/) — the app shell: `app.py` runs the FastAPI backend
  and serves the static frontend from one embedded local server (a single
  port, so there's no CORS setup and nothing for the user to start manually),
  then opens it in a native window via [pywebview](https://pywebview.flowrl.com/)
  (uses Windows' built-in WebView2 runtime — no bundled Chromium).
- [`installer/`](installer/) — Inno Setup script that wraps the built exe into
  a proper Windows installer (Start Menu shortcut, optional desktop icon,
  uninstaller).
- [`assets/`](assets/) — app icon (generated by `make_icon.py`, no external
  art needed).

## Build it

Requires Python (already installed) and, for the installer step, [Inno
Setup](https://jrsoftware.org/isinfo.php) (installed on this machine via
`winget install JRSoftware.InnoSetup`).

```powershell
powershell -ExecutionPolicy Bypass -File desktop\build.ps1
```

This creates/reuses `.venv`, installs dependencies from
`desktop\requirements.txt`, generates the icon if missing, runs PyInstaller to
produce `dist\InkbindDesktop.exe` (a single-file onefile build with no
console window), then runs Inno Setup to produce
`installer\output\InkbindDesktop-Setup.exe`.

## Install / run it

Run `installer\output\InkbindDesktop-Setup.exe`. It installs to
`%LocalAppData%\Programs\Inkbind` (no admin rights needed), adds a Start Menu
entry, an optional desktop shortcut, and (if you leave the "Add Inkbind to
the Open with menu for PDF files" task checked) registers Inkbind as a PDF
handler — see below. A normal uninstaller is registered either way.

Or skip installing altogether and just run `dist\InkbindDesktop.exe` directly
— it's a self-contained single file (file association won't be registered in
that case, since that's an installer-time step).

## Opening PDFs from Explorer

Once installed with the file-association task enabled, Inkbind shows up in
Windows' "Open with" menu for `.pdf` files (and in Settings → Default apps,
if you want to make it the default reader). Opening a PDF this way launches
`InkbindDesktop.exe "<path>"` — Windows passes the file path as a command-line
argument, same convention every PDF app uses.

`desktop/app.py` reads that argument at startup and, if it's a real `.pdf`
file, points the window at `shell.html` (see below) instead of the
tool-picker home page, with that file queued to open as the first tab.

`GET /api/desktop/file?path=...` is what actually serves file bytes to the
frontend, and it deliberately isn't a general "read any file" API: it only
ever serves paths that arrived via `sys.argv` or the `/api/desktop/open-tab`
endpoint below (both are "the OS/user already chose this file" moments),
checked against an allowlist — not an arbitrary path a client could ask for.
That matters because the embedded server binds to `127.0.0.1` with no auth,
so it's technically reachable by any other local process (same trust model
as any local dev server), and this endpoint is the one place that touches
the filesystem by path.

## Tabs and multiple documents

Inkbind is single-instance: opening a second PDF while it's already running
adds a tab to the existing window rather than opening a second one.

Each tab is a plain `<iframe src="edit.html?open=...">` inside `shell.html` /
`shell.js` — not a rewrite of the editor to juggle multiple documents
internally. `edit.js` has a lot of module-level state (current file, pages,
undo history, zoom, ...) and no concept of "which document" it's operating
on; rather than thread a document ID through every one of those globals and
every function that touches them, each tab just gets its own completely
independent copy of the same script, the same way opening a URL in two
browser tabs gives each one its own JS state for free. `shell.js` only
manages which iframe is visible and the tab strip above them, and relays a
`postMessage` from each tab's `edit.js` (sent once a file finishes loading)
so the tab label reflects whatever's actually open in it — including files
picked via drag/drop inside a blank tab, not just ones opened from Explorer.

The "same window" part spans two separate OS processes, so it needs a
lightweight handoff: on startup, `desktop/app.py` pings
`GET /api/desktop/ping` on the port it normally uses. If that responds (an
instance is already running), this launch POSTs its file path to
`/api/desktop/open-tab` on that instance, brings its window to the front
(`FindWindowW` + `SetForegroundWindow` via `ctypes`), and exits without ever
creating a window itself. `shell.js` polls `GET /api/desktop/pending-tabs`
every ~1.5s and turns anything queued there into a new tab — covering both
the file this window was originally launched with and anything handed off
from a later launch.

That handoff only reaches the window, though — not necessarily whatever page
is currently showing in it. If the window was last on `index.html` (the
default when Inkbind is launched with no file) or one of the other tool
pages, that page has no idea a file just got queued. Every one of those
pages loads `desktop-tab-watch.js`, which polls a separate, non-destructive
`GET /api/desktop/has-pending-tabs` and redirects to `shell.html` the moment
it sees something waiting; `shell.js` then drains the real queue via
`pending-tabs` as usual. `edit.html` doesn't need this script at all: it's
never reached as a standalone top-level page — every path in ("Edit & Sign
PDF" on the home page, file association, second-launch handoff) goes through
`shell.html`, and `edit.html` only ever loads as one tab's iframe inside it.

## Saved signatures

Signatures and initials saved from the Fill & Sign modal are written to
`%APPDATA%\Inkbind\signatures.json` (Roaming, so they survive an update or
reinstall of the app itself) via three endpoints in `desktop/app.py`:
`GET/POST /api/desktop/signatures?mode=signature|initials` and
`DELETE /api/desktop/signatures/{id}?mode=...`, capped at 6 per mode, guarded
by a lock since FastAPI can run sync handlers on different threads.

This is deliberately a plain file, not the browser's `localStorage` — even
though the embedded server almost always ends up on port 8000 (see below),
`localStorage` is scoped per-origin (including port), so anything that ever
forced a different port would make previously-saved signatures vanish from
view. A file in `%APPDATA%` has no such dependency. `edit.js` still falls
back to `localStorage` if these endpoints aren't reachable, which is what
keeps the plain hosted web version (no backend to write files to) working
exactly as it did before.

## Saving, window title, and other native touches

Every tool's result button says **Save**, not **Download** — this is a
desktop app, so there's nothing to "download" from. That's not just a label
change: a bare WebView2 control doesn't reliably fire a real save for a
clicked browser-style `<a download>` blob link the way an actual browser
does, so before this was fixed, clicking it silently did nothing at all in
the packaged app.

The fix is `web/desktop-save.js`, shared by every tool page (`edit.html`,
`merge.html`, `split.html`, `convert.html`, `compress.html`, `to-pdf.html`).
Its `inkbindSaveFile(bytes, filename, mime)` calls
`window.pywebview.api.save_file_bytes(...)` (base64-encoded bytes over the
JS↔Python bridge), which is `desktop/app.py`'s `DesktopApi.save_file_bytes`
— it infers a file-type filter from the filename's extension (`_SAVE_FILE_TYPE_LABELS`,
covering PDF, ZIP, DOCX, XLSX, PPTX, JPEG, PNG, TXT, HTML), shows a native
Save As dialog, and writes the file directly. Each tab is its own iframe (see
above), and pywebview's bridge may only land on the top-level document, so
`findPywebviewApi()` checks both `window.pywebview` and
`window.parent.pywebview` before falling back to a blob-link download, which
is what keeps the plain hosted web version (no bridge, but real browsers *do*
handle `<a download>` correctly) working unchanged. Every tool's own
`downloadBlob()`/`downloadFileBlob()` helper is now a thin wrapper around
`inkbindSaveFile` — kept under their original names so call sites didn't need
to change.

A **Print** button sits next to Save in both the editor's reading view and
full toolbar, so printing never requires opening the file in another app —
Inkbind is the print source, the same way Acrobat is when you print from
inside it. `printDocument()` (`edit.js`) builds the exact same final PDF
bytes as Save (`buildFinalPdfBytes()`, shared by both), then hands them to
`inkbindPrintPdfBytes()` in the shared `pdf-print.js`, which renders every
page to an image via pdf.js, drops those into a `#printContainer` element,
and calls the standard `window.print()` — a dedicated `@media print`
stylesheet in `style.css` hides everything else on the page and breaks after
each page image. Printing the *final* bytes rather than the live on-screen
DOM means the printed output always matches what Save would have written,
regardless of the current zoom level.

Each page prints at its own true physical size (like Acrobat's "Actual
Size"), only shrinking pages too big for the paper — not stretched to fill
the page width — because doing the latter breaks the moment a page's aspect
ratio doesn't match the paper's: an A4 page (taller and narrower than
Letter) scaled to fill a Letter-paper's width ends up too *tall* for it,
spilling the overflow onto a second, blank-looking sheet.

A tab is an `<iframe>` inside `shell.html` (see below), and WebView2 always
prints whichever frame is actually top-level regardless of which frame's
script calls `window.print()` — so a tab can't just print itself; calling
`window.print()` from inside one, before this was accounted for, silently
printed `shell.html`'s own near-empty tab-bar layout instead of the PDF.
`printDocument()` detects this (`window.parent !== window`, always true now
that `edit.html` only ever runs as a tab's iframe) and hands the bytes to
`shell.js` over `postMessage` instead, which runs `inkbindPrintPdfBytes()` in
its own, actually-top-level document.

However it gets there, `window.print()` opens WebView2's native,
Chromium-based print dialog — printer selection, page range, copies, layout,
and color, the same categories of options as Acrobat's own print dialog.

## Toolbar and in-app updates

`shell.html`'s top bar is laid out like Acrobat's own toolbar: **Open, Print,
Save**, a divider, then the reading/edit toggle, all wired up in `shell.js`.
It lives in `shell.html` — the one true top-level window — not in
`edit.html`, since `edit.html` only ever runs "headless" as one tab's iframe
(see "Tabs and multiple documents" above) and would otherwise duplicate the
bar once per tab and render it below the tab strip instead of above it.
Print/Save/the toggle reach directly into the active tab's iframe
(same-origin, so `tab.iframeEl.contentWindow.printDocument()` etc. just
works) and reflect that tab's state via `getTabState()`, which the iframe's
`edit.js` also pushes proactively through `notifyShellOfStateChange() ->
window.parent.updateShellToolbar()` whenever a file loads or the
reading/edit mode changes.

Open calls `DesktopApi.pick_pdf_file()` for a native file dialog and hands the
result to `createTab()` — the same mechanism used for double-click/second-launch
handoff — so opening a file always adds a new tab, the way Acrobat's Open does,
rather than replacing whatever tab is currently active.

**Check for Updates** and **About Inkbind** live under Help in the left
app-rail (`appRailHelpBtn`/`appRailHelpMenu`, driven by `web/help-menu.js`)
rather than as toolbar buttons in the editor - not just to avoid reading as
if Update might act on the open file (the same confusion Acrobat avoids by
tucking its own update check under Help instead of the main toolbar), but
because the rail is the one piece of chrome present on every page. An
earlier version put Help in `shell.html`'s own toolbar, which meant checking
for updates required opening a document first; since the same
`<nav class="app-rail">` markup is stamped into every page (index, merge,
split, convert, compress, to-pdf, privacy, and shell), `help-menu.js` is a
single shared script included on all of them alongside it, rather than logic
living inside `shell.js`. Clicking outside the dropdown, pressing Escape, or
focus moving into a tab's iframe (`window.addEventListener('blur', ...)`,
since a same-origin iframe click doesn't fire the top document's own click
event) all close it, same as any native menu.

About Inkbind (`#aboutModal`, also stamped into every page) is the same
narrow-modal chrome the sign tool's own modal uses (`.modal-overlay`/
`.modal`), just with app info instead of a workspace: name, version, and the
credit line that used to sit in the now-removed site footer (see "Toolbar
and in-app updates" further down... actually see the reading-mode note
above). Its version number comes from `DesktopApi.get_app_version()` - the
same `APP_VERSION` constant the update check itself compares against - so it
can't drift out of sync with what's actually installed the way a hardcoded
string in the HTML could.

Update itself checks GitHub for a newer release and installs it without the
user downloading and running the installer by hand.
`DesktopApi.check_for_update()` (`desktop/app.py`) hits
`api.github.com/repos/<repo>/releases/latest`, compares its `tag_name`
against `APP_VERSION` (a constant in `app.py` — the single source of truth
for the app version; `build.ps1` reads it back out with a regex and passes
it to Inno Setup as `/DMyAppVersion=...`, so `installer.iss` never needs its
own copy bumped separately), and returns whether a newer one exists plus the
`.exe` asset's download URL. `help-menu.js` runs this once on every page load
to badge the Help icon (a small red dot) and relabel the menu item ("Update
to vX.Y.Z available") if one's found, and again whenever the menu item is
clicked: confirms with the user first (showing the new version number), then
calls `DesktopApi.install_update(downloadUrl)`, which downloads the installer
to a temp file and launches it with
`/VERYSILENT /NORESTART /CLOSEAPPLICATIONS /RESTARTAPPLICATIONS`.

Notably, `install_update()` never tries to close *this* running process
itself — `installer.iss`'s `[Setup]` section sets `CloseApplications=yes` and
`RestartApplications=yes`, so Inno Setup's Restart Manager integration closes
the running exe (no prompt, since the file being replaced is a file Restart
Manager can see is in use), installs over it, and reopens it automatically.
This also means a normal manual reinstall over a running instance behaves
the same way.

The same bridge also drives the window title: `DesktopApi.set_window_title`
calls pywebview's `window.set_title(...)` so the OS title bar shows the
active document's name ("Paris trip ticket.pdf - Inkbind") the way a native
multi-document app would, not just the tab strip. `shell.js` is the only
thing that ever calls it, whenever the active tab changes
(`updateWindowTitle()`) or a tab's `edit.js` posts a new label via the same
`inkbind-tab-title` message the tab strip itself reads — a background tab
finishing a load updates its own tab label but doesn't steal the title from
whatever the user is actually looking at, since `updateWindowTitle()` only
acts on the currently active tab.

`DesktopApi` deliberately never stores the pywebview window as `self.window`,
or sets anything in `__init__` at all — either one creates a reference cycle
with pywebview's own window→api link for the JS bridge, and the whole app
hangs at startup (`webview.create_window()` "succeeds" but the window sits
permanently "Not Responding" — confirmed by bisecting exactly which part of
the class triggers it). The window reference lives in a plain module-level
dict (`_save_window_ref`) instead, populated after `create_window()` returns,
so the api object itself never points back to the window.

## How it fits together at runtime

`desktop/app.py` starts the FastAPI app from `server/main.py` in a background
thread (via uvicorn, preferring port 8000, falling back to a free port if
that's taken), mounts `web/` as static files on the same app instance, waits
for `/api/health` to respond, then opens that URL in a pywebview window.
Frontend and backend are always same-origin, so `edit.html` overrides
`window.INKBIND_SERVER_URL` to `location.origin` before `edit.js` loads.

## Updating from Inkbind-Server

`server/` is still a verbatim copy of Inkbind-Server's `server/` — if that
changes upstream, just re-copy the folder and rebuild.

`web/` is no longer safe to blindly re-copy: between the tab shell, the
reading-view-by-default editor, dynamic window titles, and rewriting every
piece of UI copy and the whole privacy policy for a desktop app instead of a
website, it's now a real fork rather than "the same files plus two small
edits." Pulling in an upstream change means diffing the specific
tool/feature that changed and porting just that, not copying the file over
wholesale — merge.html/merge.js, split.html/split.js, etc. are the ones
still closest to upstream (only the footer link text and
`desktop-tab-watch.js` include differ) if you need a quick sanity check of
how much a given file has actually diverged.

## Cost & license — free forever

Inkbind Desktop costs **$0** to build, install, and use, with no subscription,
account, or activation required — and there is no scenario in which that
changes as long as this project stays open source, which is the plan.

Every dependency is free open-source software:

| Component | License | Cost |
|---|---|---|
| FastAPI, uvicorn, pydantic, python-multipart | MIT | Free |
| pywebview | BSD-3-Clause | Free |
| pdf-lib.js, pptxgen.js, html2canvas | MIT | Free |
| pdf.js | Apache-2.0 | Free |
| mammoth.js | BSD-2-Clause | Free |
| xlsx.js (SheetJS CE), JSZip | Apache-2.0 | Free |
| **PyMuPDF** (style-preserving text edit backend) | **AGPL-3.0** | Free\* |

\*PyMuPDF is dual-licensed: free under AGPL-3.0, or a paid commercial license
from Artifex if you want to ship *closed-source* binaries built on it. AGPL's
condition is simply that the combined work's source stays publicly available
under an AGPL-compatible license when distributed — which this repo already
satisfies by being public on GitHub. This whole project is therefore licensed
under **AGPL-3.0** (see [LICENSE](LICENSE)) to stay compliant, and that's the
only thing AGPL asks for: no payment, ever, for using, modifying, or
distributing it, as long as it stays open.

The one thing that would trigger a cost is deciding later to sell a
closed-source build that hides its source — not a concern for personal or
open-source use.
