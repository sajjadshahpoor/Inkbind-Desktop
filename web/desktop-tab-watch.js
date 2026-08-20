// Desktop build only: keeps whatever page is currently showing (home, one of
// the tool pages, ...) from silently swallowing a file handed off from a
// second launch of the app (e.g. double-clicking another PDF in Explorer
// while Inkbind is already open on some other page). If one shows up, this
// page hands off to the tab shell, which is the only thing that actually
// consumes the queue (see shell.js). On the hosted/browser version this
// endpoint doesn't exist, so the fetch just fails and nothing happens.
//
// Not included on edit.html: redirecting a tab that already has a document
// loaded and possibly unsaved edits would discard them without warning, so
// that page is deliberately left out of this - a pending file just waits
// until the user navigates back to a watched page instead.
(function watchForHandedOffFile() {
  fetch('/api/desktop/has-pending-tabs')
    .then((res) => (res.ok ? res.json() : null))
    .then((data) => {
      if (data && data.pending) {
        location.href = 'shell.html';
      } else {
        setTimeout(watchForHandedOffFile, 1500);
      }
    })
    .catch(() => {
      // Not running inside the desktop shell.
    });
})();
