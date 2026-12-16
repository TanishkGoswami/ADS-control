import './popup.css';
import { isApprovedBillingUrl } from './detector/url.ts';

const app = document.querySelector<HTMLElement>('#app')!;
const scanIcon = '<svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><circle cx="8.5" cy="8.5" r="4.75"/><path d="m12 12 3.5 3.5"/></svg>';

async function send(message: Record<string, unknown>): Promise<any> {
  return chrome.runtime.sendMessage(message).catch((error) => ({
    error: error instanceof Error ? error.message : 'Request failed'
  }));
}

const escapeHtml = (value: unknown): string => String(value ?? '').replace(/[&<>"']/g, (char) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);

function header(status: string, tone = 'muted') {
  return `
    <header class="toolbar">
      <div class="brand">
        <span class="brand-icon">
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="m12 3 8 4.5-8 4.5-8-4.5L12 3Zm-8 9 8 4.5 8-4.5m-16 5 8 4.5 8-4.5"/></svg>
        </span>
        <span>Ads Control Companion</span>
      </div>
      <span id="conn-status" class="status status--${tone}" role="status">${status}</span>
    </header>`;
}

function feedback(element: HTMLElement, tone: string, title: string, description = '') {
  element.innerHTML = `<div class="notice notice--${tone}">
    <strong>${escapeHtml(title)}</strong>
    ${description ? `<p>${escapeHtml(description)}</p>` : ''}
  </div>`;
}

async function scanCurrentTab(output: HTMLElement, button: HTMLButtonElement) {
  const label = button.querySelector('span')!;
  button.disabled = true;
  label.textContent = 'Scanning…';
  feedback(output, 'neutral', 'Looking for a Meta payment dialog');

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.id === undefined || !isApprovedBillingUrl(tab.url ?? '')) {
      feedback(output, 'neutral', 'Open a Meta Billing tab', 'Switch to the tab with the payment dialog, then scan again.');
      return;
    }

    let result = await chrome.tabs.sendMessage(tab.id, { type: 'ADS_CONTROL_SCAN' }, { frameId: 0 }).catch(() => null);
    if (!result) {
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] }).catch(() => null);
      result = await chrome.tabs.sendMessage(tab.id, { type: 'ADS_CONTROL_SCAN' }, { frameId: 0 }).catch(() => null);
    }

    if (result?.visible) {
      const account = result.accountName ? `${result.accountName} (${result.account})` : result.account;
      feedback(output, 'success', result.qrVisible ? 'Payment QR detected' : 'Payment dialog detected',
        [account, result.amount].filter(Boolean).join(' · '));
    } else {
      feedback(output, 'neutral', 'No payment dialog detected', result?.error || 'Open Add Funds (UPI QR, Card, or Net Banking) in Meta Billing and try again.');
    }
  } catch (error) {
    feedback(output, 'error', 'Could not scan this tab', error instanceof Error ? error.message : undefined);
  } finally {
    button.disabled = false;
    label.textContent = 'Scan current tab';
  }
}

type Connection = 'checking' | 'online' | 'offline';
const connectionLabels = { checking: 'Checking', online: 'Connected', offline: 'Offline' };

function showConnection(status: Connection, expiresAt?: string) {
  const badge = app.querySelector<HTMLElement>('#conn-status')!;
  badge.className = `status status--${status}`;
  badge.textContent = connectionLabels[status];
  app.querySelector<HTMLElement>('#offline-note')!.hidden = status !== 'offline';
  const expiry = app.querySelector<HTMLElement>('#device-expiry')!;
  expiry.textContent = expiresAt ? new Date(expiresAt).toLocaleDateString(undefined, { dateStyle: 'medium' }) : '—';
}

function renderPaired(deviceId: string, expiresAt: string | undefined, autoDetect: boolean, status: Connection = 'online') {
  app.innerHTML = `
    ${header(connectionLabels[status], status)}
    <section class="content" aria-labelledby="panel-title">
      <div class="intro">
        <h1 id="panel-title">Payment assistant</h1>
        <p>Open a UPI QR, Card, or Net Banking payment dialog in Meta Billing to map approved funds.</p>
      </div>
      <p id="offline-note" class="notice notice--neutral" hidden>ADS Control is offline. Check your internet connection or try again shortly.</p>

      <label class="toggle-row" for="auto-detect-switch">
        <span class="toggle-copy">
          <strong>Detect payments automatically</strong>
          <span>Show the assistant when a QR, Card, or Net Banking dialog opens.</span>
        </span>
        <span class="switch">
          <input type="checkbox" role="switch" id="auto-detect-switch" aria-label="Detect QR automatically" ${autoDetect ? 'checked' : ''}>
          <span class="slider" aria-hidden="true"></span>
        </span>
      </label>

      <button id="scan-btn" class="primary" type="button">${scanIcon}<span>Scan current tab</span></button>
      <div id="scan-feedback" class="feedback" aria-live="polite"></div>

      <details class="device">
        <summary>Browser details</summary>
        <dl>
          <dt>Device ID</dt><dd class="device-id">${escapeHtml(deviceId || 'Connected browser')}</dd>
          <dt>Session expires</dt><dd id="device-expiry"></dd>
        </dl>
        <button id="disconnect-btn" class="disconnect" type="button">Disconnect browser</button>
        <div id="device-feedback" class="feedback" aria-live="polite"></div>
      </details>
    </section>`;
  showConnection(status, expiresAt);

  const toggle = app.querySelector<HTMLInputElement>('#auto-detect-switch')!;
  const scanFeedback = app.querySelector<HTMLElement>('#scan-feedback')!;
  toggle.addEventListener('change', async () => {
    const enabled = toggle.checked;
    toggle.disabled = true;
    try {
      await chrome.storage.local.set({ autoDetectQr: enabled });
    } catch {
      toggle.checked = !enabled;
      feedback(scanFeedback, 'error', 'Could not save the preference', 'Try switching auto-detect again.');
    } finally {
      toggle.disabled = false;
    }
  });

  const scanButton = app.querySelector<HTMLButtonElement>('#scan-btn')!;
  scanButton.addEventListener('click', () => void scanCurrentTab(scanFeedback, scanButton));

  const disconnect = app.querySelector<HTMLButtonElement>('#disconnect-btn')!;
  disconnect.addEventListener('click', async () => {
    if (!confirm('Disconnect this browser from ADS Control?')) return;
    disconnect.disabled = true;
    disconnect.textContent = 'Disconnecting…';
    const result = await send({ type: 'DISCONNECT' });
    if (result?.status === 'DISCONNECTED') {
      renderPair({ tone: 'neutral', text: 'Browser disconnected. Generate a new code to pair again.' });
    } else {
      disconnect.disabled = false;
      disconnect.textContent = 'Disconnect browser';
      feedback(app.querySelector<HTMLElement>('#device-feedback')!, 'error', 'Could not disconnect', result?.error);
    }
  });
}

function renderPair(notice?: { tone: 'neutral' | 'error'; text: string }) {
  app.innerHTML = `
    ${header('Not paired')}
    <section class="content" aria-labelledby="panel-title">
      <div class="intro">
        <h1 id="panel-title">Pair this browser</h1>
        <p id="pair-help">In ADS Control, go to <strong>Meta Funding → Devices</strong> and generate a pairing code.</p>
      </div>
      <form class="pair-form">
        <label class="field">
          <span>Pairing code</span>
          <input type="text" name="code" autocomplete="off" autocapitalize="none" spellcheck="false" required placeholder="Paste your pairing code" aria-describedby="pair-help">
        </label>
        <label class="field">
          <span>Device name</span>
          <input type="text" name="deviceName" required value="This browser">
        </label>
        <p id="pair-feedback" class="notice notice--${notice?.tone || 'error'}" role="status" ${notice ? '' : 'hidden'}>${escapeHtml(notice?.text)}</p>
        <button class="primary" type="submit">Pair browser</button>
      </form>
    </section>`;

  const form = app.querySelector('form')!;
  const output = app.querySelector<HTMLElement>('#pair-feedback')!;
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const data = new FormData(form);
    const button = form.querySelector('button')!;
    button.disabled = true;
    button.textContent = 'Pairing…';
    output.hidden = true;
    const result = await send({ type: 'PAIR', code: data.get('code'), deviceName: data.get('deviceName') });
    if (result?.paired) {
      const { autoDetectQr } = await chrome.storage.local.get('autoDetectQr').catch(() => ({ autoDetectQr: true }));
      renderPaired(result.deviceId, result.expiresAt, autoDetectQr !== false);
    } else {
      output.className = 'notice notice--error';
      output.hidden = false;
      output.textContent = result?.error || 'Could not pair this browser. Try again.';
      button.disabled = false;
      button.textContent = 'Pair browser';
    }
  });
}

async function init() {
  const { deviceSession, autoDetectQr } = await chrome.storage.local.get(['deviceSession', 'autoDetectQr']);
  if (!deviceSession || Date.parse(deviceSession.expiresAt) <= Date.now()) {
    renderPair(deviceSession ? { tone: 'neutral', text: 'Your session expired. Generate a new code to reconnect.' } : undefined);
    return;
  }

  renderPaired(deviceSession.deviceId, deviceSession.expiresAt, autoDetectQr !== false, 'checking');
  const result = await send({ type: 'PAIRING_STATUS' });
  if (!app.querySelector('#scan-btn') || app.querySelector<HTMLButtonElement>('#disconnect-btn')?.disabled) return;
  if (result?.paired === false) {
    renderPair(result.error ? { tone: 'neutral', text: result.error } : undefined);
  } else {
    showConnection(result?.online === true ? 'online' : 'offline', result?.expiresAt || deviceSession.expiresAt);
  }
}

void init().catch(() => renderPair({ tone: 'error', text: 'Could not read browser settings. Reopen the extension and try again.' }));
