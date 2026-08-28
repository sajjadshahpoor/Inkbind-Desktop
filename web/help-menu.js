// Help menu (Update lives here) for the left app-rail - included on every
// page, not just shell.html/the editor, so "check for updates" and any
// future app-level actions are reachable no matter which tool you're using,
// the way a native app's Help menu always is regardless of which document
// or view is currently open. A bare "Update" button living only inside the
// editor's toolbar meant you had to open a document just to check for
// updates, which isn't how any real desktop app works.
(function () {
  const btn = document.getElementById('appRailHelpBtn');
  const menu = document.getElementById('appRailHelpMenu');
  const checkBtn = document.getElementById('appRailCheckUpdateBtn');
  if (!btn || !menu || !checkBtn) return;

  function openMenu() {
    menu.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
  }

  function closeMenu() {
    menu.hidden = true;
    btn.setAttribute('aria-expanded', 'false');
  }

  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (menu.hidden) openMenu();
    else closeMenu();
  });

  document.addEventListener('click', (e) => {
    if (!menu.hidden && !menu.contains(e.target) && e.target !== btn) closeMenu();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !menu.hidden) closeMenu();
  });

  // Catches a click landing inside a same-page iframe (e.g. a tab's PDF
  // viewer in shell.html), which the top document's own click listener
  // above never sees - the browser fires a top-window blur when focus
  // moves into a same-page iframe, so this still catches it.
  window.addEventListener('blur', () => {
    if (!menu.hidden) closeMenu();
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
    btn.classList.toggle('update-available', result.available);
    checkBtn.textContent = result.available
      ? `Update to ${result.latest} available`
      : 'Check for Updates';
    if (announce && !result.available) alert('Inkbind is up to date.');
    if (result.available) maybeShowUpdateToast(result);
  }

  // Actually runs the installer - shared by both the Help menu's own
  // "Update to X available" button (which gates it behind a native confirm()
  // first, since that's the only prompt it has) and the toast's "Update now"
  // button (which needs no separate confirm() - clicking a button whose
  // whole purpose is "update now" already *is* the confirmation).
  async function performInstall(downloadUrl, disableEl) {
    if (disableEl) disableEl.disabled = true;
    const result = await window.pywebview.api.install_update(downloadUrl);
    if (!result.ok) {
      if (disableEl) disableEl.disabled = false;
      alert(`Update failed: ${result.error}`);
    }
    // On success the installer closes and relaunches this app shortly, so
    // there's nothing further to do here.
  }

  async function checkForUpdateAndInstall() {
    closeMenu();

    if (!latestUpdateInfo || !latestUpdateInfo.available) {
      await checkForUpdate(true);
    }
    if (!latestUpdateInfo || !latestUpdateInfo.available) return;

    const confirmed = confirm(
      `Inkbind ${latestUpdateInfo.latest} is available (you have ${latestUpdateInfo.current}). ` +
      `Update now? Inkbind will close and reopen automatically.`
    );
    if (!confirmed) return;

    await performInstall(latestUpdateInfo.downloadUrl, btn);
  }

  checkBtn.addEventListener('click', checkForUpdateAndInstall);

  // Quiet check on load so the badge dot can show up (and the update toast
  // below can offer itself) without the user having to open the Help menu
  // first - runs on every page, not just the editor, since this is now
  // app-wide chrome.
  checkForUpdate(false);

  // ---------- Update available toast ----------
  // A quiet badge dot on the Help icon is easy to miss entirely - most
  // readers have no reason to go looking at Help unless they already know
  // there's something there. This surfaces the same information proactively
  // instead: a dismissible card, not a blocking dialog, so it never gets in
  // the way of whatever the reader actually opened Inkbind to do.
  //
  // Shown at most once per running session (sessionStorage, not
  // localStorage) - every page load re-runs this whole script fresh and
  // re-checks for updates, so without this a reader clicking between Home,
  // Merge, Split, ... would get the same toast sliding in again on every
  // single page. sessionStorage persists across those in-session page
  // navigations but clears when the app actually closes, so it's still
  // offered again next launch if they never updated - a gentle repeat
  // nudge, not nagging on every click.
  const UPDATE_TOAST_KEY = 'inkbind-update-toast-dismissed-version';
  const updateToast = document.getElementById('updateToast');
  const updateToastVersion = document.getElementById('updateToastVersion');
  const updateToastNowBtn = document.getElementById('updateToastNowBtn');
  const updateToastLaterBtn = document.getElementById('updateToastLaterBtn');
  const updateToastCloseBtn = document.getElementById('updateToastCloseBtn');

  function dismissUpdateToast(rememberVersion) {
    updateToast.hidden = true;
    if (rememberVersion) {
      try { sessionStorage.setItem(UPDATE_TOAST_KEY, rememberVersion); } catch { /* ignore */ }
    }
  }

  function maybeShowUpdateToast(result) {
    if (!updateToast) return;
    let dismissedVersion = null;
    try { dismissedVersion = sessionStorage.getItem(UPDATE_TOAST_KEY); } catch { /* ignore */ }
    if (dismissedVersion === result.latest) return;

    updateToastVersion.textContent = result.latest;
    // A brief pause before it slides in reads as a deliberate notification
    // rather than the page shifting under the reader the instant it paints.
    setTimeout(() => { updateToast.hidden = false; }, 900);
  }

  if (updateToast) {
    // Deliberately does NOT dismiss the toast itself - performInstall()
    // disables this button while the download/install runs, and on success
    // the app closes and relaunches shortly anyway; on failure the toast
    // staying put (button re-enabled, error already alert()ed) is more
    // useful than having it vanish mid-failure with no way to retry.
    updateToastNowBtn.addEventListener('click', () => {
      if (latestUpdateInfo) performInstall(latestUpdateInfo.downloadUrl, updateToastNowBtn);
    });
    updateToastLaterBtn.addEventListener('click', () => {
      dismissUpdateToast(latestUpdateInfo && latestUpdateInfo.latest);
    });
    updateToastCloseBtn.addEventListener('click', () => {
      dismissUpdateToast(latestUpdateInfo && latestUpdateInfo.latest);
    });
  }

  // ---------- About Inkbind ----------
  // The Acrobat-style About box: app name, version, and credit - the
  // version comes from DesktopApi.get_app_version() (the same APP_VERSION
  // constant the update check itself compares against), so it's never out
  // of sync with what's actually installed the way a hardcoded string in
  // the HTML would drift.
  const aboutBtn = document.getElementById('appRailAboutBtn');
  const aboutModal = document.getElementById('aboutModal');
  const aboutCloseBtn = document.getElementById('aboutModalCloseBtn');
  const aboutOkBtn = document.getElementById('aboutModalOkBtn');
  const aboutVersionText = document.getElementById('aboutVersionText');

  if (aboutBtn && aboutModal) {
    async function openAboutModal() {
      closeMenu();
      aboutModal.hidden = false;
      if (!aboutVersionText) return;
      const api = window.pywebview && window.pywebview.api;
      if (!api || !api.get_app_version) {
        aboutVersionText.textContent = 'web';
        return;
      }
      try {
        const result = await api.get_app_version();
        aboutVersionText.textContent = result.version;
      } catch {
        aboutVersionText.textContent = 'unknown';
      }
    }

    function closeAboutModal() {
      aboutModal.hidden = true;
    }

    aboutBtn.addEventListener('click', openAboutModal);
    if (aboutCloseBtn) aboutCloseBtn.addEventListener('click', closeAboutModal);
    if (aboutOkBtn) aboutOkBtn.addEventListener('click', closeAboutModal);
    aboutModal.addEventListener('click', (e) => {
      if (e.target === aboutModal) closeAboutModal();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !aboutModal.hidden) closeAboutModal();
    });
  }
})();
