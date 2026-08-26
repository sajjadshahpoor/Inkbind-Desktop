// Fetches the repo's latest GitHub release and points every download button
// at that release's .exe asset, so publishing a new release is the only
// step needed to update what this page serves - nothing here has a version
// or file size hardcoded.
(function () {
  const REPO = 'sajjadshahpoor/Inkbind-Desktop';
  const RELEASES_URL = `https://github.com/${REPO}/releases/latest`;

  const buttons = Array.from(document.querySelectorAll('[data-download-btn]'));
  const metas = Array.from(document.querySelectorAll('[data-download-meta]'));
  const versionEls = Array.from(document.querySelectorAll('[data-version]'));

  function setFallback(message) {
    buttons.forEach((btn) => { btn.href = RELEASES_URL; });
    metas.forEach((el) => { el.textContent = message; });
  }

  async function loadLatestRelease() {
    try {
      const res = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
        headers: { Accept: 'application/vnd.github+json' },
      });
      if (!res.ok) throw new Error(`GitHub API responded ${res.status}`);
      const release = await res.json();

      const asset = (release.assets || []).find((a) => a.name.toLowerCase().endsWith('.exe'));
      if (!asset) throw new Error('Latest release has no .exe asset');

      const version = (release.tag_name || '').replace(/^v/i, '') || 'latest';
      const sizeMb = (asset.size / (1024 * 1024)).toFixed(1);

      buttons.forEach((btn) => { btn.href = asset.browser_download_url; });
      versionEls.forEach((el) => { el.textContent = version; });
      metas.forEach((el) => { el.textContent = `Version ${version} · ${sizeMb} MB · Windows 10/11`; });
    } catch (err) {
      console.error('Inkbind: could not fetch latest release, falling back to releases page.', err);
      setFallback('Windows 10/11 · Free forever');
    }
  }

  setFallback('Fetching latest version…');
  loadLatestRelease();
})();
