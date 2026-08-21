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
const shellHelpBtn = document.getElementById('shellHelpBtn');
const shellHelpMenu = document.getElementById('shellHelpMenu');
const shellCheckUpdateBtn = document.getElementById('shellCheckUpdateBtn');
const shellEditToggleBtn = document.getElementById('shellEditToggleBtn');

let tabs = []; // { id, iframeEl, tabEl, labelEl }
let activeId = null;
let tabCounter = 0;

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

  const tab = { id, iframeEl: iframe, tabEl, labelEl };
  tabs.push(tab);
  setActiveTab(id);
  updateEmptyState();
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
}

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

// ---------- Help menu (Update lives here) ----------
// A bare "Update" button next to Open/Print/Save reads as if it might act on
// the open file, not the app itself - confusing next to file actions that
// really do act on the current document. Tucking the app-update action under
// a Help menu, the way Acrobat puts "Check for Updates" under its Help menu
// rather than on the main toolbar, keeps "update the software" visually and
// semantically separate from "do something to this file". Lives here (not in
// edit.js) because it has to work regardless of how many tabs are open -
// Update is part of the app shell, not any one document.

function openHelpMenu() {
  shellHelpMenu.hidden = false;
  shellHelpBtn.setAttribute('aria-expanded', 'true');
}

function closeHelpMenu() {
  shellHelpMenu.hidden = true;
  shellHelpBtn.setAttribute('aria-expanded', 'false');
}

shellHelpBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  if (shellHelpMenu.hidden) openHelpMenu();
  else closeHelpMenu();
});

document.addEventListener('click', (e) => {
  if (!shellHelpMenu.hidden && !shellHelpMenu.contains(e.target) && e.target !== shellHelpBtn) {
    closeHelpMenu();
  }
});

// A click inside a tab's PDF viewer lands in that iframe's own document, so
// the listener above never sees it - the browser does fire a top-window
// blur when focus moves into a same-page iframe, though, which is what
// catches that case and keeps the menu from being left open behind it.
window.addEventListener('blur', () => {
  if (!shellHelpMenu.hidden) closeHelpMenu();
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !shellHelpMenu.hidden) closeHelpMenu();
});

let latestUpdateInfo = null;

async function checkForUpdate(announce) {
  const api = window.pywebview && window.pywebview.api;
  if (!api || !api.check_for_update) {
    if (announce) alert('Updates are only available in the installed desktop app.');
    return;
  }
  const result = await api.check_for_update();
  if (!result.ok) {
    if (announce) alert(`Couldn't check for updates: ${result.error}`);
    return;
  }
  latestUpdateInfo = result;
  shellHelpBtn.classList.toggle('update-available', result.available);
  shellCheckUpdateBtn.textContent = result.available
    ? `Update to ${result.latest} available`
    : 'Check for Updates';
  if (announce && !result.available) alert('Inkbind is up to date.');
}

async function checkForUpdateAndInstall() {
  closeHelpMenu();

  if (!latestUpdateInfo || !latestUpdateInfo.available) {
    await checkForUpdate(true);
  }
  if (!latestUpdateInfo || !latestUpdateInfo.available) return;

  const confirmed = confirm(
    `Inkbind ${latestUpdateInfo.latest} is available (you have ${latestUpdateInfo.current}). ` +
    `Update now? Inkbind will close and reopen automatically.`
  );
  if (!confirmed) return;

  shellHelpBtn.disabled = true;
  const result = await window.pywebview.api.install_update(latestUpdateInfo.downloadUrl);
  if (!result.ok) {
    shellHelpBtn.disabled = false;
    alert(`Update failed: ${result.error}`);
  }
  // On success the installer closes and relaunches this app shortly, so
  // there's nothing further to do here.
}

shellCheckUpdateBtn.addEventListener('click', checkForUpdateAndInstall);

// Quiet check on load so the badge dot can show up without the user having
// to open the Help menu first.
checkForUpdate(false);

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
pollPendingTabs();
