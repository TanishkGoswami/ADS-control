import styles from './overlay/styles.css?inline';
import { evaluateDetection, isDetectionEvidence } from './detector/evaluate.ts';
import { isApprovedBillingUrl } from './detector/url.ts';
import { renderOverlay } from './overlay/Overlay.tsx';

const HOST_ID = 'ads-control-companion-root';
const OBSERVER_DEBOUNCE_MS = 150;
let observer: MutationObserver | undefined;
let timer: number | undefined;
let lastSnapshot = '';
let lastUrl = location.href;
let dismissedForCurrentPayment = false;
let manualScan = false;
let inspection = 0;
let pendingSnapshot = '';
let observedSnapshot = '';
let observedOtpSnapshot = '';
let paymentAttemptId = '';

async function isAutoDetectEnabled(): Promise<boolean> {
  try {
    const result = await chrome.storage.local.get('autoDetectQr');
    return result.autoDetectQr !== false;
  } catch {
    return true;
  }
}

function removeAssistant(): void {
  observer?.disconnect();
  observer = undefined;
  document.getElementById(HOST_ID)?.remove();
  lastSnapshot = '';
  observedSnapshot = '';
  observedOtpSnapshot = '';
  pendingSnapshot = '';
  inspection += 1;
}

function overlayContainer(): HTMLElement {
  let host = document.getElementById(HOST_ID);
  if (!host) {
    host = document.createElement('div');
    host.id = HOST_ID;
    host.setAttribute('aria-live', 'polite');
    document.documentElement.append(host);
    const shadow = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = styles;
    const panel = document.createElement('aside');
    panel.className = 'ac-panel';
    panel.setAttribute('aria-label', 'Ads Control payment assistant');
    shadow.append(style, panel);
  }
  return host.shadowRoot!.querySelector<HTMLElement>('.ac-panel')!;
}

async function inspect(force = false): Promise<any> {
  const pageUrl = location.href;
  if (!isApprovedBillingUrl(location.href)) {
    removeAssistant();
    return { visible: false, error: 'Current tab is not a Meta Ads Manager / Billing page.' };
  }

  if (force) manualScan = true;
  if (!manualScan && !(await isAutoDetectEnabled())) return { visible: false, autoDetectDisabled: true };
  if (location.href !== pageUrl) return { visible: false };

  const evidence = evaluateDetection(location.href, document);
  if (!evidence) {
    document.getElementById(HOST_ID)?.remove();
    lastSnapshot = '';
    pendingSnapshot = '';
    inspection += 1;
    dismissedForCurrentPayment = false;
    manualScan = false;
    paymentAttemptId = '';
    return {
      visible: false,
      error: 'Payment QR screen not detected. Open Meta UPI / Add Funds modal and try again.'
    };
  }

  if (!isDetectionEvidence(evidence)) return { visible: false, error: 'Invalid detection evidence' };
  if (evidence.successVisible && observedSnapshot !== evidence.snapshotHash) {
    observedSnapshot = evidence.snapshotHash;
    void chrome.runtime.sendMessage({ type: 'META_TOPUP_DETECTION', evidence }).catch(() => {
      if (observedSnapshot === evidence.snapshotHash) observedSnapshot = '';
    });
  } else if ((evidence.otpState === 'AWAITING_OTP' || evidence.otpState === 'FAILED') && observedOtpSnapshot !== `${evidence.otpState}:${evidence.snapshotHash}`) {
    const key = `${evidence.otpState}:${evidence.snapshotHash}`;
    observedOtpSnapshot = key;
    void chrome.runtime.sendMessage({ type: 'META_TOPUP_OTP_STATE', evidence }).catch(() => {
      if (observedOtpSnapshot === key) observedOtpSnapshot = '';
    });
  } else if ((evidence.dialogState === 'failure' || evidence.dialogState === 'expired') && observedOtpSnapshot !== `${evidence.dialogState}:${evidence.snapshotHash}`) {
    const key = `${evidence.dialogState}:${evidence.snapshotHash}`;
    observedOtpSnapshot = key;
    void chrome.runtime.sendMessage({ type: 'META_TOPUP_TERMINAL', evidence }).catch(() => {
      if (observedOtpSnapshot === key) observedOtpSnapshot = '';
    });
  }
  if (dismissedForCurrentPayment && !force) return { visible: false, dismissed: true };

  const hostPresent = Boolean(document.getElementById(HOST_ID));
  if (!force && hostPresent && evidence.snapshotHash === lastSnapshot) {
    return { visible: true, cached: true };
  }
  if (!force && pendingSnapshot === evidence.snapshotHash) return { visible: false };
  if (lastSnapshot && lastSnapshot !== evidence.snapshotHash) {
    document.getElementById(HOST_ID)?.remove();
  }
  const version = ++inspection;
  pendingSnapshot = evidence.snapshotHash;
  dismissedForCurrentPayment = false;

  const context = await chrome.runtime.sendMessage({ type: 'GET_CONTEXT', evidence }).catch(() => ({
    paired: false, error: 'Extension connection interrupted. Refresh this tab and try again.'
  }));
  if (version !== inspection || location.href !== pageUrl) return { visible: false };

  pendingSnapshot = '';
  lastSnapshot = evidence.snapshotHash;
  const attemptId = paymentAttemptId ||= crypto.randomUUID();
  renderOverlay(overlayContainer(), evidence, context, (message) => chrome.runtime.sendMessage({ ...message, attemptId }), () => {
    dismissedForCurrentPayment = true;
    document.getElementById(HOST_ID)?.remove();
  });

  return {
    visible: true,
    url: location.href,
    account: evidence.visibleAccountId || evidence.urlAccountId || 'Unknown Account',
    accountName: evidence.visibleAccountName,
    amount: evidence.amountText || 'Not detected',
    qrVisible: evidence.qrVisible,
    dialogState: evidence.dialogState
  };
}

function scheduleInspect(): void {
  if (timer !== undefined) window.clearTimeout(timer);
  timer = window.setTimeout(() => void inspect(false), OBSERVER_DEBOUNCE_MS);
}

function startForRoute(): void {
  removeAssistant();
  manualScan = false;
  dismissedForCurrentPayment = false;
  lastUrl = location.href;
  paymentAttemptId = '';
  if (!isApprovedBillingUrl(location.href)) {
    return;
  }
  observer = new MutationObserver(scheduleInspect);
  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['aria-hidden', 'aria-modal', 'style', 'class', 'hidden']
  });
  void inspect(false);
}

const scriptVersion = chrome.runtime.getManifest().version;
const scope = globalThis as typeof globalThis & { adsControlCompanionLoaded?: boolean };
if (window.top === window && !scope.adsControlCompanionLoaded) {
  scope.adsControlCompanionLoaded = true;
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === 'ADS_CONTROL_PING') {
      sendResponse({ active: true, version: scriptVersion });
      return false;
    }
    if (message?.type === 'ADS_CONTROL_SCAN') {
      lastSnapshot = '';
      dismissedForCurrentPayment = false;
      inspect(true)
        .then((result) => sendResponse(result))
        .catch((error) => sendResponse({ visible: false, error: error instanceof Error ? error.message : 'Scan failed' }));
      return true;
    }
    return false;
  });

  // Detect same-document Meta navigation that does not emit popstate.
  window.setInterval(() => {
    if (location.href !== lastUrl) {
      lastUrl = location.href;
      startForRoute();
    }
  }, 500);

  window.addEventListener('popstate', startForRoute);
  document.addEventListener('input', scheduleInspect, true);
  document.addEventListener('change', scheduleInspect, true);
  chrome.storage.onChanged.addListener((changes) => {
    if (changes.autoDetectQr?.newValue === false) {
      manualScan = false;
      inspection += 1;
      pendingSnapshot = '';
      document.getElementById(HOST_ID)?.remove();
    }
    if (changes.autoDetectQr?.newValue === true || changes.deviceSession) {
      lastSnapshot = '';
      void inspect(false);
    }
  });

  startForRoute();
}
