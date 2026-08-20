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
    else { activeId = null; updateWindowTitle(); }
  }
  updateEmptyState();
}

function updateEmptyState() {
  tabEmptyState.hidden = tabs.length > 0;
}

newTabBtn.addEventListener('click', () => createTab(null, null));
tabEmptyOpenBtn.addEventListener('click', () => createTab(null, null));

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
