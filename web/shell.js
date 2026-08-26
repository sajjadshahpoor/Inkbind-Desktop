// Multi-document tab shell for the desktop app. Each tab is an independent
// <iframe src="edit.html?open=...">, so the (large, global-variable-heavy)
// editor script in edit.js needs zero changes to support multiple documents
// at once - every tab just gets its own fresh copy of it, the same way
// opening the same URL in multiple browser tabs gives each one its own JS
// state. This file only manages which iframe is visible and the tab strip
// above them.
const tabList = document.getElementById('tabList');
const tabContent = document.getElementById('tabContent');
const newTabBtn = document.getElementById('newTabBtn');
const tabEmptyState = document.getElementById('tabEmptyState');
const tabEmptyOpenBtn = document.getElementById('tabEmptyOpenBtn');

const shellOpenBtn = document.getElementById('shellOpenBtn');
const shellPrintBtn = document.getElementById('shellPrintBtn');
const shellSaveBtn = document.getElementById('shellSaveBtn');
const shellEditToggleBtn = document.getElementById('shellEditToggleBtn');
const shellChromeTop = document.getElementById('shellChromeTop');
const shellChromeHideBtn = document.getElementById('shellChromeHideBtn');

let tabs = []; // { id, iframeEl, tabEl, labelEl, path }
let activeId = null;
let tabCounter = 0;
// Whether the reader has explicitly clicked to bring the toolbar/tab strip
// back while reading - see applyChromeCollapse() below. Resets to false on
// every fresh load of this page, which is what gives a new reading session
// the maximized-space default again.
let chromeExpandedByUser = false;

function createTab(path, name) {
  const id = 'tab-' + (++tabCounter);

  const iframe = document.createElement('iframe');
  iframe.className = 'tab-iframe';
  iframe.src = path
    ? `edit.html?open=${encodeURIComponent(path)}&name=${encodeURIComponent(name || '')}`
    : 'edit.html';
  tabContent.appendChild(iframe);

  const tabEl = document.createElement('div');
  tabEl.className = 'tab-item';
  const labelEl = document.createElement('span');
  labelEl.className = 'tab-label';
  labelEl.textContent = name || 'New tab';
  labelEl.title = name || '';
  const closeBtn = document.createElement('button');
  closeBtn.className = 'tab-close';
  closeBtn.textContent = '×';
  closeBtn.title = 'Close tab';
  closeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    closeTab(id);
  });
  tabEl.appendChild(labelEl);
  tabEl.appendChild(closeBtn);
  tabEl.addEventListener('click', () => setActiveTab(id));
  tabList.appendChild(tabEl);

  const tab = { id, iframeEl: iframe, tabEl, labelEl, path };
  tabs.push(tab);
  setActiveTab(id);
  updateEmptyState();
  saveSession();
  return tab;
}

function setActiveTab(id) {
  activeId = id;
  tabs.forEach((t) => {
    const active = t.id === id;
    t.iframeEl.classList.toggle('active', active);
    t.tabEl.classList.toggle('active', active);
  });
  updateWindowTitle();
  updateShellToolbar();
}

function activeTabWindow() {
  const tab = tabs.find((t) => t.id === activeId);
  return tab ? tab.iframeEl.contentWindow : null;
}

// Reflects the active tab's document state (loaded? in edit mode?) onto the
// one shared toolbar - called whenever the active tab changes here, and by
// a tab's own edit.js (via notifyShellOfStateChange -> window.updateShellToolbar,
// same-origin so it can reach straight in) whenever that state changes,
// e.g. a file finishes loading or Edit/Done is toggled.
function updateShellToolbar() {
  const w = activeTabWindow();
  let state = null;
  if (w) {
    try { state = w.getTabState(); } catch { state = null; }
  }
  const hasFile = !!(state && state.hasFile);
  shellPrintBtn.disabled = !hasFile;
  shellSaveBtn.disabled = !hasFile;
  shellEditToggleBtn.disabled = !hasFile;

  // No file -> Edit/Done is meaningless, so always show "Edit" (disabled)
  // rather than whatever the empty tab's default toolbar-hidden state is.
  const readingMode = !hasFile || state.readingMode;
  shellEditToggleBtn.textContent = readingMode ? 'Edit' : 'Done';
  shellEditToggleBtn.title = readingMode ? 'Show editing tools' : 'Hide editing tools and return to viewing';
  shellEditToggleBtn.classList.toggle('primary-cta', readingMode);

  // Offers the collapse-to-a-strip toggle only while actually reading a
  // document - not when there's no file loaded (nothing to read yet) or
  // while editing (deliberate actions there want the toolbar always
  // reachable, no toggle needed).
  document.body.classList.toggle('shell-reading', hasFile && readingMode);
  applyChromeCollapse();
}

// Whether the toolbar/tab strip is actually shown right now: collapsed by
// default whenever there's a document to read (maximizes page space, see
// .shell-chrome-top), but never fights a reader's own explicit click to
// bring it back - see chromeExpandedByUser and the click handlers below.
function applyChromeCollapse() {
  const reading = document.body.classList.contains('shell-reading');
  document.body.classList.toggle('shell-chrome-collapsed', reading && !chromeExpandedByUser);
}

// Clicking the collapsed strip itself brings the toolbar back - the whole
// strip is the target, not some small button within it, since everything
// inside is clipped away (and so unclickable) while collapsed anyway.
shellChromeTop.addEventListener('click', () => {
  if (!document.body.classList.contains('shell-chrome-collapsed')) return;
  chromeExpandedByUser = true;
  applyChromeCollapse();
});

// ...and this is how a reader collapses it again once they're done - only
// visible/reachable while the strip is expanded, via body.shell-reading in
// its CSS (see .shell-chrome-hide-btn).
shellChromeHideBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  chromeExpandedByUser = false;
  applyChromeCollapse();
});

// Mirrors the active tab's document name into the OS window title, the way
// a native multi-document app would (Acrobat, most editors, ...) - not just
// the tab strip. window.pywebview.api only exists in the desktop build.
function updateWindowTitle() {
  if (!window.pywebview || !window.pywebview.api || !window.pywebview.api.set_window_title) return;
  const tab = tabs.find((t) => t.id === activeId);
  const label = tab ? tab.labelEl.textContent : '';
  const title = label && label !== 'New tab' ? `${label} - Inkbind` : 'Inkbind';
  window.pywebview.api.set_window_title(title);
}

function closeTab(id) {
  const idx = tabs.findIndex((t) => t.id === id);
  if (idx === -1) return;
  const [tab] = tabs.splice(idx, 1);
  tab.iframeEl.remove();
  tab.tabEl.remove();
  if (activeId === id) {
    const next = tabs[idx] || tabs[idx - 1];
    if (next) setActiveTab(next.id);
    else { activeId = null; updateWindowTitle(); updateShellToolbar(); }
  }
  updateEmptyState();
  saveSession();
}

function updateEmptyState() {
  tabEmptyState.hidden = tabs.length > 0;
}

newTabBtn.addEventListener('click', () => createTab(null, null));
// Its label says "Open a PDF", so it should behave like the toolbar's Open
// button (native picker, straight to a loaded document) - not create yet
// another blank tab with its own "click to select" dropzone the user then
// has to click a second time. openFileViaPicker() is defined below (hoisted).
tabEmptyOpenBtn.addEventListener('click', () => openFileViaPicker());

// ---------- Shared toolbar ----------

// Unlike edit.js's old loadFile() (replaces the current tab's document),
// Open always lands in a brand-new tab, the way Acrobat's Open does -
// pick_pdf_file() just returns a path, and createTab() is the same,
// already-correct mechanism used for double-click/second-launch handoff.
async function openFileViaPicker() {
  const api = window.pywebview && window.pywebview.api;
  if (api && api.pick_pdf_file) {
    try {
      const result = await api.pick_pdf_file();
      if (result && result.ok) createTab(result.path, result.name);
    } catch (err) {
      console.error('Open failed:', err);
    }
    return;
  }
  // Hosted-web fallback: no native dialog, so open a blank tab with its own
  // drag/drop or upload-file dropzone instead.
  createTab(null, null);
}

shellOpenBtn.addEventListener('click', openFileViaPicker);

shellPrintBtn.addEventListener('click', () => {
  const w = activeTabWindow();
  if (w && w.printDocument) w.printDocument();
});

shellSaveBtn.addEventListener('click', () => {
  const w = activeTabWindow();
  if (w && w.exportPdf) w.exportPdf();
});

shellEditToggleBtn.addEventListener('click', () => {
  const w = activeTabWindow();
  if (w && w.toggleEditMode) w.toggleEditMode();
});

// A tab's edit.js posts this once a file finishes loading in it (covers
// files picked via drag/drop inside the tab, not just ones opened via the
// ?open= URL param), so the tab label reflects what's actually open.
window.addEventListener('message', (e) => {
  if (!e.data) return;

  if (e.data.type === 'inkbind-tab-title') {
    const tab = tabs.find((t) => t.iframeEl.contentWindow === e.source);
    if (tab) {
      tab.labelEl.textContent = e.data.title;
      tab.labelEl.title = e.data.title;
      if (tab.id === activeId) updateWindowTitle();
    }
    return;
  }

  // A tab's Print button ends up here - see the comment at the top of
  // pdf-print.js for why printing has to happen in this, the top-level
  // document, instead of inside the tab's own iframe.
  if (e.data.type === 'inkbind-print') {
    inkbindPrintPdfBytes(new Uint8Array(e.data.bytes)).catch((err) => console.error('Print failed:', err));
    return;
  }
});

// Files queued for this window: the one this process was launched with (if
// any - already waiting server-side by the time this page can even load),
// plus any that arrive later from a second launch of the exe while this
// instance is already running (desktop/app.py forwards those here instead
// of opening a second window). Polling is simple and plenty fast for
// "user double-clicked a PDF" cadence.
async function pollPendingTabs() {
  try {
    const res = await fetch('/api/desktop/pending-tabs');
    if (res.ok) {
      const items = await res.json();
      items.forEach((item) => createTab(item.path, item.name));
    }
  } catch {
    // Not running inside the desktop shell.
  }
  setTimeout(pollPendingTabs, 1500);
}

// ---------- Session restore ----------
// shell.html is a full page navigation away from every other page (Home,
// Merge, Split, ...), which tears down every open tab - an iframe can't
// survive its parent document unloading. So a reader who clicks over to
// another tool and comes back would otherwise find their document gone,
// unlike Acrobat, where switching views never loses what you had open.
// Every tab opened from a real file path (not a drag/drop or the in-tab
// dropzone picker, neither of which expose an absolute path to JS) is
// remembered here in localStorage - shared across every page on this
// origin - and re-requested on load through the exact same
// /api/desktop/open-tab endpoint used for file-association/second-launch
// handoff, so pollPendingTabs() above picks them back up and recreates the
// tabs with no separate restore path to maintain.
const SESSION_KEY = 'inkbind-open-tabs';

function saveSession() {
  const openTabs = tabs
    .filter((t) => t.path)
    .map((t) => ({ path: t.path, name: t.labelEl.textContent, active: t.id === activeId }));
  // Restoring re-creates tabs in array order and activates each as it's
  // created, so whichever ends up last stays active - putting the actually
  // active tab last here means restoring lands back on the same document
  // you were reading, not just on whichever happened to restore last.
  openTabs.sort((a, b) => Number(a.active) - Number(b.active));
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify(openTabs));
  } catch {
    // Storage unavailable (e.g. disabled) - session restore just won't work.
  }
}

async function restoreSession() {
  let saved;
  try {
    saved = JSON.parse(localStorage.getItem(SESSION_KEY) || '[]');
  } catch {
    saved = [];
  }
  for (const item of saved) {
    if (!item || !item.path) continue;
    try {
      await fetch('/api/desktop/open-tab', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: item.path }),
      });
    } catch {
      // Not running inside the desktop shell - pollPendingTabs() below will
      // simply never find anything queued.
    }
  }
}

// The file this process was actually launched with (double-click / "Open
// with", see desktop/app.py's _OPEN_PATH) is fetched and queued here -
// deliberately after restoreSession() above, not before. createTab()
// activates every tab as it's created, so whichever one is queued last ends
// up the one actually shown; queuing this after the restored session's tabs
// is what makes the file you just explicitly opened win over whatever
// happened to be open last time, instead of getting buried behind it.
async function queueInitialOpenPath() {
  try {
    const res = await fetch('/api/desktop/initial-open-path');
    if (!res.ok) return;
    const data = await res.json();
    if (!data || !data.path) return;
    await fetch('/api/desktop/open-tab', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: data.path }),
    });
  } catch {
    // Not running inside the desktop shell.
  }
}

// Both have to finish queuing paths server-side before the first poll, or
// those tabs would just sit queued until the next 1.5s cycle picks them up
// instead of appearing with the rest on load.
restoreSession().then(queueInitialOpenPath).then(pollPendingTabs);
