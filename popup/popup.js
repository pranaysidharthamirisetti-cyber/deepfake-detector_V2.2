// =========================================================
// Deepfake Detector – Popup Script  v2.2
// =========================================================
'use strict';

const $ = id => document.getElementById(id);

// ── Init ─────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  loadStats();
  checkBackendStatus();
  loadDemoModeToggle();
});

// ── Demo mode toggle in popup ─────────────────────────────
async function loadDemoModeToggle() {
  const s = await chrome.storage.local.get(['demoMode']);
  const el = $('demo-toggle');
  if (!el) return;
  el.checked = s.demoMode !== false;
  el.addEventListener('change', async () => {
    await chrome.storage.local.set({ demoMode: el.checked });
    checkBackendStatus();
  });
}

// ── Backend status ────────────────────────────────────────
async function checkBackendStatus() {
  const statusEl = $('backend-status');
  if (!statusEl) return;
  statusEl.textContent = '⬤ Checking…';
  statusEl.className = 'backend-status checking';
  const resp = await chrome.runtime.sendMessage({ type: 'PING_BACKEND' }).catch(() => null);
  if (!resp) {
    statusEl.textContent = '⬤ Error';
    statusEl.className = 'backend-status offline';
    return;
  }
  if (resp.demo) {
    statusEl.textContent = '⬤ Demo mode';
    statusEl.className = 'backend-status demo';
  } else if (resp.ok) {
    statusEl.textContent = '⬤ Backend online';
    statusEl.className = 'backend-status online';
  } else {
    statusEl.textContent = '⬤ Backend offline';
    statusEl.className = 'backend-status offline';
  }
}

// ── Tab switching ─────────────────────────────────────────
document.querySelectorAll('.tab').forEach(tab => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
    document.querySelectorAll('.tab-content').forEach(t => t.classList.remove('active'));
    tab.classList.add('active');
    $(`tab-${tab.dataset.tab}`).classList.add('active');
    if (tab.dataset.tab === 'stats') loadStats();
  });
});

// ── Drop zone ─────────────────────────────────────────────
const dropZone  = $('drop-zone');
const fileInput = $('file-input');

dropZone.addEventListener('dragover', e => { e.preventDefault(); dropZone.classList.add('dragover'); });
dropZone.addEventListener('dragleave', () => dropZone.classList.remove('dragover'));
dropZone.addEventListener('drop', e => {
  e.preventDefault();
  dropZone.classList.remove('dragover');
  const file = e.dataTransfer?.files?.[0];
  if (file) handleFile(file);
});
dropZone.addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', () => { if (fileInput.files?.[0]) handleFile(fileInput.files[0]); });

// ── URL analysis ──────────────────────────────────────────
$('btn-analyze-url').addEventListener('click', () => {
  const url = $('url-input').value.trim();
  if (!url) return showError('Please enter a URL.');
  try { new URL(url); } catch { return showError('Invalid URL. Please enter a full https:// URL.'); }
  if (!/^https?:\/\//i.test(url)) return showError('Only http:// and https:// URLs are supported.');
  const mediaType = /\.(mp4|mov|webm|avi)(\?.*)?$/i.test(url) ? 'video' : 'image';
  runAnalysis({ url, mediaType });
});
$('url-input').addEventListener('keydown', e => { if (e.key === 'Enter') $('btn-analyze-url').click(); });

// ── Scan page images ──────────────────────────────────────
const btnScanPage = $('btn-scan-page');
if (btnScanPage) {
  btnScanPage.addEventListener('click', async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.id) {
      try {
        await chrome.tabs.sendMessage(tab.id, { type: 'SCAN_ALL_IMAGES' });
      } catch {
        showError('Cannot inject into this page. Try a regular website.');
        return;
      }
      window.close();
    }
  });
}

// ── Misc buttons ──────────────────────────────────────────
$('btn-new-scan').addEventListener('click', resetView);
$('btn-clear').addEventListener('click', async () => {
  await chrome.runtime.sendMessage({ type: 'CLEAR_HISTORY' });
  loadStats();
});
$('btn-settings').addEventListener('click', () =>
  chrome.tabs.create({ url: chrome.runtime.getURL('pages/settings.html') })
);
$('btn-history').addEventListener('click', () =>
  chrome.tabs.create({ url: chrome.runtime.getURL('pages/history.html') })
);
$('btn-dismiss-error').addEventListener('click', () => $('error-banner').classList.add('hidden'));

// ── File handler ──────────────────────────────────────────
function handleFile(file) {
  const isVideo = file.type.startsWith('video/');
  const isImage = file.type.startsWith('image/');
  if (!isImage && !isVideo) return showError('Unsupported file type. Accepted: images (JPG, PNG, WebP) or videos (MP4, MOV).');
  const maxMB = isVideo ? 50 : 10;
  if (file.size > maxMB * 1024 * 1024) return showError(`File too large (max ${maxMB}MB).`);

  const reader = new FileReader();
  reader.onload = () => runAnalysis({ dataUrl: reader.result, mediaType: isVideo ? 'video' : 'image', fileName: file.name });
  reader.onerror = () => showError('Could not read file.');
  reader.readAsDataURL(file);
}

// ── Core analysis ─────────────────────────────────────────
async function runAnalysis(payload) {
  hideError();
  showLoading(payload.mediaType === 'video' ? 'Extracting frames & analyzing…' : 'Running deepfake detection…');
  try {
    const resp = await chrome.runtime.sendMessage({ type: 'RUN_INFERENCE', payload });
    hideLoading();
    if (resp?.success) {
      renderResult(resp.result);
    } else {
      showError(resp?.error || 'Detection failed. Check Settings → Demo Mode or backend URL.');
    }
  } catch (err) {
    hideLoading();
    showError(err.message || 'Extension error. Try reloading.');
  }
}

// ── Render result ─────────────────────────────────────────
async function renderResult(result) {
  document.querySelectorAll('.tab-content').forEach(t => t.classList.remove('active'));
  $('result-panel').classList.remove('hidden');

  const isFake = result.isFake;
  const conf   = result.confidence ?? 0;
  const pct    = (conf * 100).toFixed(1) + '%';

  const settings = await chrome.storage.local.get(['confidenceThreshold', 'demoMode']);
  const threshold = (settings.confidenceThreshold ?? 60) / 100;
  const uncertain = conf < threshold;

  $('result-icon').textContent = isFake ? '🔴' : '🟢';
  const labelEl = $('result-label');
  labelEl.textContent = result.label ?? (isFake ? 'Deepfake Detected' : 'Looks Real');
  labelEl.className = `result-label ${isFake ? 'fake' : 'real'}`;

  // Demo mode badge
  const demoBadgeEl = $('demo-badge');
  if (demoBadgeEl) {
    demoBadgeEl.classList.toggle('hidden', !settings.demoMode);
  }

  // Uncertain warning
  const uncertainEl = $('uncertain-banner');
  if (uncertainEl) {
    if (uncertain) {
      uncertainEl.textContent = `⚠️ Low confidence (${pct}) — result may be unreliable.`;
      uncertainEl.classList.remove('hidden');
    } else {
      uncertainEl.classList.add('hidden');
    }
  }

  // Confidence bar
  const barEl = $('conf-bar');
  barEl.style.width = pct;
  barEl.className = `conf-bar ${isFake ? 'fake' : ''} ${uncertain ? 'uncertain' : ''}`;
  $('conf-pct').textContent = pct;

  // Probs
  if (result.realProb !== null && result.fakeProb !== null) {
    $('prob-row').classList.remove('hidden');
    $('prob-real').textContent = (result.realProb * 100).toFixed(1) + '%';
    $('prob-fake').textContent = (result.fakeProb * 100).toFixed(1) + '%';
  } else {
    $('prob-row').classList.add('hidden');
  }

  // Checks
  const checks    = result.checks ?? {};
  const checkKeys = Object.keys(checks);
  if (checkKeys.length > 0) {
    $('checks-section').classList.remove('hidden');
    const list = $('checks-list');
    list.innerHTML = '';
    for (const [key, val] of Object.entries(checks)) {
      const item = document.createElement('li');
      item.className = 'check-item';
      const numVal = typeof val === 'number' ? val : null;
      const valClass = numVal !== null ? (numVal < 0.4 ? 'ok' : numVal < 0.7 ? 'warn' : 'bad') : 'ok';
      const displayVal = numVal !== null ? (numVal * 100).toFixed(1) + '%' : String(val);
      item.innerHTML = `<span class="check-name">${formatCheckName(key)}</span><span class="check-val ${valClass}">${displayVal}</span>`;
      list.appendChild(item);
    }
  } else {
    $('checks-section').classList.add('hidden');
  }

  // Frame info
  if (result.frameCount) {
    $('frame-info').classList.remove('hidden');
    $('frame-count').textContent = `Analyzed ${result.frameCount} video frames`;
  } else {
    $('frame-info').classList.add('hidden');
  }
}

function formatCheckName(key) {
  return key.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
}

// ── Stats ─────────────────────────────────────────────────
async function loadStats() {
  const data = await chrome.runtime.sendMessage({ type: 'GET_STATS' });
  $('stat-total').textContent = data.totalScans   ?? 0;
  $('stat-real').textContent  = data.realDetected ?? 0;
  $('stat-fake').textContent  = data.fakeDetected ?? 0;
  const total    = data.totalScans || 0;
  const fakeRate = total > 0 ? ((data.fakeDetected / total) * 100).toFixed(0) : 0;
  const rateBar  = $('fake-rate-bar');
  const rateLbl  = $('fake-rate-label');
  if (rateBar) rateBar.style.width = fakeRate + '%';
  if (rateLbl) rateLbl.textContent = total > 0 ? `${fakeRate}% deepfake rate` : 'No scans yet';
}

// ── Helpers ───────────────────────────────────────────────
function showLoading(msg = 'Analyzing…') {
  $('loading-text').textContent = msg;
  $('loading-overlay').classList.remove('hidden');
}
function hideLoading() { $('loading-overlay').classList.add('hidden'); }
function showError(msg) {
  $('error-msg').textContent = msg;
  $('error-banner').classList.remove('hidden');
}
function hideError() { $('error-banner').classList.add('hidden'); }

function resetView() {
  $('result-panel').classList.add('hidden');
  hideError();
  document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
  document.querySelectorAll('.tab-content').forEach(t => t.classList.remove('active'));
  document.querySelector('[data-tab="upload"]').classList.add('active');
  $('tab-upload').classList.add('active');
  $('file-input').value = '';
  $('url-input').value  = '';
}
