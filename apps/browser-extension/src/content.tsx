import styles from './overlay/styles.css?inline';
import { evaluateDetection, isDetectionEvidence } from './detector/evaluate.ts';
import { isApprovedBillingUrl } from './detector/url.ts';
import { renderOverlay } from './overlay/Overlay.tsx';

const HOST_ID = 'ads-control-companion-root';
const OBSERVER_DEBOUNCE_MS = 120;
const DRAFT_STAGE_DEBOUNCE_MS = 400;
let observer: MutationObserver | undefined;
let timer: number | undefined;
let draftTimer: number | undefined;
let lastSnapshot = '';
let lastUrl = location.href;
let dismissedForCurrentPayment = false;
let manualScan = false;
let inspection = 0;
let pendingSnapshot = '';
let observedSnapshot = '';
let observedOtpSnapshot = '';
let stagedCardSnapshot = '';
let userEditedAmountInModal = false;
let lastContext: any = null;
let lastContextKey = '';
let paymentAttemptId = '';
let routePollTimer: number | undefined;

function isContextValid(): boolean {
  try {
    return Boolean(chrome?.runtime?.id);
  } catch {
    return false;
  }
}

function teardownInvalidatedContext(): void {
  removeAssistant();
  if (timer !== undefined) {
    window.clearTimeout(timer);
    timer = undefined;
  }
  if (draftTimer !== undefined) {
    window.clearTimeout(draftTimer);
    draftTimer = undefined;
  }
  if (routePollTimer !== undefined) {
    window.clearInterval(routePollTimer);
    routePollTimer = undefined;
  }
}

async function safeSendMessage<T = any>(payload: Record<string, unknown>): Promise<T> {
  if (!isContextValid()) {
    teardownInvalidatedContext();
    throw new Error('Extension updated — refresh this tab to reconnect.');
  }
  try {
    return await chrome.runtime.sendMessage(payload);
  } catch (error) {
    if (error instanceof Error && /context invalidated/i.test(error.message)) {
      teardownInvalidatedContext();
    }
    throw error;
  }
}

async function isAutoDetectEnabled(): Promise<boolean> {
  if (!isContextValid()) return false;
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
  if (draftTimer !== undefined) {
    window.clearTimeout(draftTimer);
    draftTimer = undefined;
  }
  document.getElementById(HOST_ID)?.remove();
  lastSnapshot = '';
  observedSnapshot = '';
  observedOtpSnapshot = '';
  stagedCardSnapshot = '';
  userEditedAmountInModal = false;
  lastContext = null;
  lastContextKey = '';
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
  if (!isContextValid()) {
    teardownInvalidatedContext();
    return { visible: false, error: 'Extension updated — refresh this Meta tab.' };
  }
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
    if (draftTimer !== undefined) {
      window.clearTimeout(draftTimer);
      draftTimer = undefined;
    }
    document.getElementById(HOST_ID)?.remove();
    lastSnapshot = '';
    pendingSnapshot = '';
    stagedCardSnapshot = '';
    userEditedAmountInModal = false;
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
  const attemptId = paymentAttemptId ||= crypto.randomUUID();
  const isEditableAmountScreen = evidence.signalNames.includes('amount-input');
  if (isEditableAmountScreen && !evidence.amountMinor) {
    if (draftTimer !== undefined) {
      window.clearTimeout(draftTimer);
      draftTimer = undefined;
    }
    if (stagedCardSnapshot) {
      stagedCardSnapshot = '';
      void safeSendMessage({ type: 'CLEAR_CARD_DRAFT', evidence }).catch(() => undefined);
    }
  } else if (evidence.dialogState === 'payment-active' && !evidence.blocked && evidence.amountMinor && evidence.currencyCode === 'INR' && (evidence.visibleAccountId || evidence.urlAccountId)) {
    // Only auto-stage on Screen 2 ("Review your payment" — confirmed final amount) OR after the operator edits the Screen 1 input.
    // Never silently stage Meta's untouched pre-filled default amount before the user edits or confirms.
    const shouldStageNow = !isEditableAmountScreen || userEditedAmountInModal;
    if (shouldStageNow && stagedCardSnapshot !== evidence.snapshotHash) {
      if (draftTimer !== undefined) {
        window.clearTimeout(draftTimer);
        draftTimer = undefined;
      }
      const snap = evidence.snapshotHash;
      const sendDraft = () => {
        draftTimer = undefined;
        stagedCardSnapshot = snap;
        void safeSendMessage({ type: 'STAGE_CARD_DRAFT', evidence, attemptId }).catch(() => {
          if (stagedCardSnapshot === snap) stagedCardSnapshot = '';
        });
      };
      if (!isEditableAmountScreen) {
        sendDraft();
      } else {
        draftTimer = window.setTimeout(sendDraft, DRAFT_STAGE_DEBOUNCE_MS);
      }
    }
  }
  if (evidence.successVisible && observedSnapshot !== evidence.snapshotHash) {
    observedSnapshot = evidence.snapshotHash;
    void safeSendMessage({ type: 'META_TOPUP_DETECTION', evidence }).catch(() => {
      if (observedSnapshot === evidence.snapshotHash) observedSnapshot = '';
    });
  } else if ((evidence.otpState === 'AWAITING_OTP' || evidence.otpState === 'FAILED') && observedOtpSnapshot !== `${evidence.otpState}:${evidence.snapshotHash}`) {
    const key = `${evidence.otpState}:${evidence.snapshotHash}`;
    observedOtpSnapshot = key;
    void safeSendMessage({ type: 'META_TOPUP_OTP_STATE', evidence }).catch(() => {
      if (observedOtpSnapshot === key) observedOtpSnapshot = '';
    });
  } else if ((evidence.dialogState === 'failure' || evidence.dialogState === 'expired') && observedOtpSnapshot !== `${evidence.dialogState}:${evidence.snapshotHash}`) {
    const key = `${evidence.dialogState}:${evidence.snapshotHash}`;
    observedOtpSnapshot = key;
    void safeSendMessage({ type: 'META_TOPUP_TERMINAL', evidence }).catch(() => {
      if (observedOtpSnapshot === key) observedOtpSnapshot = '';
    });
  }
  if (dismissedForCurrentPayment && !force) return { visible: false, dismissed: true };

  const hostPresent = Boolean(document.getElementById(HOST_ID));
  if (!force && hostPresent && evidence.snapshotHash === lastSnapshot) {
    return { visible: true, cached: true };
  }
  const accountContextKey = `${evidence.visibleAccountId || evidence.urlAccountId || ''}`;
  const canReuseContext = !force && Boolean(lastContext) && lastContextKey === accountContextKey && lastContext.paired && !lastContext.error;
  if (canReuseContext) {
    pendingSnapshot = '';
    lastSnapshot = evidence.snapshotHash;
    dismissedForCurrentPayment = false;
    renderOverlay(overlayContainer(), evidence, lastContext, (message) => safeSendMessage({ ...message, attemptId }), () => {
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
  if (!force && pendingSnapshot === evidence.snapshotHash) return { visible: false };
  const version = ++inspection;
  pendingSnapshot = evidence.snapshotHash;
  dismissedForCurrentPayment = false;
  const closeOverlay = () => {
    dismissedForCurrentPayment = true;
    document.getElementById(HOST_ID)?.remove();
  };
  const sendOverlayMessage = (message: Record<string, unknown>) => safeSendMessage({ ...message, attemptId });

  // 1. Instant render (<20ms): check chrome.storage.session cache (survives MV3 sleep + modal close)
  let renderedFast = false;
  if (!force) {
    const fast = await safeSendMessage({ type: 'GET_FAST_CONTEXT', evidence }).catch(() => null);
    if (version !== inspection || location.href !== pageUrl || !isContextValid()) return { visible: false };
    if (fast?.fast && fast?.paired && fast?.exactAccountId) {
      renderedFast = true;
      lastContext = fast;
      lastContextKey = accountContextKey;
      lastSnapshot = evidence.snapshotHash;
      renderOverlay(overlayContainer(), evidence, fast, sendOverlayMessage, closeOverlay);
    } else if (fast?.loading) {
      renderOverlay(overlayContainer(), evidence, { paired: true, loading: true }, sendOverlayMessage, closeOverlay);
    }
  }

  // 2. Refresh full eligibility + requests in background (non-blocking if fast render already succeeded)
  const refreshFull = async () => {
    const context = await safeSendMessage({ type: 'GET_CONTEXT', evidence }).catch(() => ({
      paired: false, error: 'Extension connection interrupted. Refresh this tab and try again.'
    }));
    if (version !== inspection || location.href !== pageUrl || !isContextValid()) return;
    pendingSnapshot = '';
    lastSnapshot = evidence.snapshotHash;
    const prevOwnersCount = (lastContext?.owners?.clients?.length || 0) + (lastContext?.owners?.vendors?.length || 0);
    if (context?.paired && !context?.error) {
      lastContext = context;
      lastContextKey = accountContextKey;
    } else if (!context?.paired || !renderedFast) {
      lastContext = null;
      lastContextKey = '';
    }
    // If fast render is already usable, re-render only if auth became unpaired OR new lots/requests/clients/vendors arrived (and user isn't actively opening the dropdown)
    if (renderedFast) {
      if (!context?.paired) {
        renderOverlay(overlayContainer(), evidence, context, sendOverlayMessage, closeOverlay);
        return;
      }
      if (context?.error) return;
      const nextOwnersCount = (context?.owners?.clients?.length || 0) + (context?.owners?.vendors?.length || 0);
      const hasExtraSources = Boolean(context?.lots?.length || context?.requests?.length || nextOwnersCount > prevOwnersCount);
      const shadowActive = document.getElementById(HOST_ID)?.shadowRoot?.activeElement?.tagName === 'SELECT';
      if (!hasExtraSources || shadowActive) return;
    }
    renderOverlay(overlayContainer(), evidence, context, sendOverlayMessage, closeOverlay);
  };

  if (renderedFast) {
    pendingSnapshot = '';
    void refreshFull();
  } else {
    await refreshFull();
  }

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
  void safeSendMessage({ type: 'PREWARM_CONTEXT' }).catch(() => undefined);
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
  routePollTimer = window.setInterval(() => {
    if (!isContextValid()) {
      teardownInvalidatedContext();
      return;
    }
    if (location.href !== lastUrl) {
      lastUrl = location.href;
      startForRoute();
    }
  }, 500);

  window.addEventListener('popstate', startForRoute);
  document.addEventListener('input', (event) => {
    const target = event.target as HTMLElement | null;
    if (target?.tagName === 'INPUT') {
      const inputType = ((target as HTMLInputElement).type || '').toLowerCase();
      if (!['radio', 'checkbox', 'password', 'hidden'].includes(inputType)) {
        userEditedAmountInModal = true;
      }
    }
    scheduleInspect();
  }, true);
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
