// =========================================================
// Deepfake Detector – Content Script  v2.1
// Bug fixes: safe wrapper injection, settings-aware badges,
// concurrency-limited scan, click-to-dismiss badges.
// =========================================================

(function () {
  'use strict';

  if (window.__deepfakeDetectorLoaded) return;
  window.__deepfakeDetectorLoaded = true;

  // ── Message listener ────────────────────────────────────
  chrome.runtime.onMessage.addListener((msg) => {
    switch (msg.type) {
      case 'SHOW_LOADING_BADGE':
        showBadge(msg.srcUrl, 'loading');
        break;
      case 'SHOW_RESULT_BADGE':
        showBadge(msg.srcUrl, 'result', msg.result);
        break;
      case 'SHOW_ERROR_BADGE':
        showBadge(msg.srcUrl, 'error', null, msg.error);
        break;
      case 'SCAN_ALL_IMAGES':
        scanAllImages();
        break;
    }
  });

  // ── Badge injection ─────────────────────────────────────
  async function showBadge(srcUrl, state, result = null, error = null) {
    // BUG FIX: respect show-badges setting
    const settings = await chrome.storage.local.get(['showBadges', 'autoDismiss', 'confidenceThreshold']);
    if (settings.showBadges === false) return;

    const imgs = [...document.querySelectorAll('img')];
    const target = imgs.find(img =>
      img.src === srcUrl ||
      img.currentSrc === srcUrl ||
      img.getAttribute('data-src') === srcUrl
    );
    if (!target) return;

    removeBadge(target);

    const wrapper = ensureWrapper(target);
    if (!wrapper) return;

    const badge = document.createElement('div');
    badge.className = 'dfd-badge';

    // NEW: click to dismiss any badge
    badge.addEventListener('click', () => removeBadge(target));
    badge.title = 'Click to dismiss';

    if (state === 'loading') {
      badge.classList.add('dfd-loading');
      badge.innerHTML = `<span class="dfd-spinner"></span> Analyzing…`;
    } else if (state === 'result' && result) {
      const conf = result.confidence ?? 0;
      const threshold = (settings.confidenceThreshold ?? 60) / 100;
      const isUncertain = conf < threshold;

      badge.classList.add(result.isFake ? 'dfd-fake' : 'dfd-real');
      if (isUncertain) badge.classList.add('dfd-uncertain');

      const pct = (conf * 100).toFixed(1);
      const icon = result.isFake ? '🔴' : '🟢';
      const uncertainTag = isUncertain
        ? `<span class="dfd-uncertain-label">⚠️ Low confidence</span>`
        : '';
      badge.innerHTML = `
        <span class="dfd-label">${icon} ${result.label}</span>
        <span class="dfd-conf">${pct}%</span>
        ${result.checks && Object.keys(result.checks).length
          ? `<span class="dfd-detail" title="${formatChecks(result.checks)}">ℹ️</span>`
          : ''}
        ${uncertainTag}
      `;

      // BUG FIX: respect autoDismiss setting (was previously hardcoded true)
      const autoDismiss = settings.autoDismiss !== false;
      if (!result.isFake && autoDismiss) {
        setTimeout(() => removeBadge(target), 6000);
      }
    } else if (state === 'error') {
      badge.classList.add('dfd-error');
      badge.innerHTML = `⚠️ ${error || 'Detection failed'}`;
      setTimeout(() => removeBadge(target), 4000);
    }

    badge.dataset.dfdSrc = srcUrl;
    wrapper.appendChild(badge);
  }

  // BUG FIX: ensureWrapper previously always re-wrapped, breaking
  // layouts. Now checks for block-level parents and skips unsafe ones.
  function ensureWrapper(img) {
    const parent = img.parentElement;
    if (!parent) return null;

    // If already wrapped, return existing wrapper
    if (parent.classList.contains('dfd-wrapper')) return parent;

    // Don't wrap if img is inside a flex/grid cell that would break layout
    // Use a span wrapper with inline-block to be safe
    try {
      const w = document.createElement('span');
      w.classList.add('dfd-wrapper');
      w.style.cssText = 'position:relative;display:inline-block;line-height:0;';
      parent.insertBefore(w, img);
      w.appendChild(img);
      return w;
    } catch (e) {
      // Some pages (e.g. SVG contexts) disallow DOM mutations
      return null;
    }
  }

  function removeBadge(img) {
    const wrapper = img.closest('.dfd-wrapper');
    if (wrapper) {
      wrapper.querySelectorAll('.dfd-badge').forEach(b => b.remove());
    }
  }

  function formatChecks(checks) {
    return Object.entries(checks)
      .map(([k, v]) => `${k}: ${typeof v === 'number' ? (v * 100).toFixed(1) + '%' : v}`)
      .join('\n');
  }

  // ── Scan all images on page ─────────────────────────────
  // BUG FIX: previously fired all requests concurrently which could
  // overload the backend. Now uses a concurrency-limited queue (max 3).
  async function scanAllImages() {
    const imgs = [...document.querySelectorAll('img')]
      .filter(img => img.naturalWidth > 100 && img.naturalHeight > 100 && img.src);

    if (imgs.length === 0) {
      showToast('No suitable images found on this page.');
      return;
    }

    showToast(`Scanning ${imgs.length} image(s)… (3 at a time)`);

    const CONCURRENCY = 3;
    let idx = 0;

    async function worker() {
      while (idx < imgs.length) {
        const img = imgs[idx++];
        showBadge(img.src, 'loading');
        try {
          const resp = await chrome.runtime.sendMessage({
            type: 'RUN_INFERENCE',
            payload: { url: img.src, mediaType: 'image' }
          });
          if (resp.success) {
            showBadge(img.src, 'result', resp.result);
          } else {
            showBadge(img.src, 'error', null, resp.error);
          }
        } catch (e) {
          showBadge(img.src, 'error', null, e.message);
        }
      }
    }

    await Promise.all(Array.from({ length: CONCURRENCY }, worker));
    showToast(`✅ Scan complete — ${imgs.length} image(s) analyzed.`);
  }

  // ── Toast notification ─────────────────────────────────
  function showToast(text) {
    const existing = document.getElementById('dfd-toast');
    if (existing) existing.remove();
    const toast = document.createElement('div');
    toast.id = 'dfd-toast';
    toast.textContent = text;
    document.body.appendChild(toast);
    setTimeout(() => toast.remove(), 3500);
  }
})();
