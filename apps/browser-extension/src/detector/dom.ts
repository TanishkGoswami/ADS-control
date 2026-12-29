import type { DetectorRules, DialogState, DomSignals, ReadableDocument, ReadableElement } from './types.ts';
import { normalizeMetaAccountId } from './url.ts';

function visible(element: ReadableElement): boolean {
  return element.checkVisibility?.({ visibilityProperty: true }) !== false;
}

function first(root: ReadableDocument | ReadableElement, selectors: readonly string[]): ReadableElement | null {
  for (const selector of selectors) {
    const found = root.querySelectorAll
      ? Array.from(root.querySelectorAll(selector)).find(visible)
      : root.querySelector(selector);
    if (found && visible(found)) return found;
  }
  return null;
}

function cleanText(element: ReadableElement | null, maxLength: number): string | undefined {
  const text = element?.textContent?.replace(/\s+/g, ' ').trim();
  return text ? text.slice(0, maxLength) : undefined;
}

function findModalDialog(doc: ReadableDocument): ReadableElement | null {
  const explicitSignal = first(doc, ['[data-ads-control-signal="payment-dialog"]']);
  if (explicitSignal) return explicitSignal;

  const paymentText = /\b(?:review your payment|confirm (?:your )?payment|complete payment|add funds|pay now|this card will be verified|payment (?:request|successful|unsuccessful|failed|complete|pending|received|cancelled|canceled)|upi|scan (?:the )?qr|funds (?:added|have been added)|you(?:'ve| have) added|transaction (?:complete|failed)|qr code expired|credit or debit card|debit or credit card|net ?banking|verify (?:your )?payment|one-time password|enter otp|3d secure|bank verification|unable to process|card declined)\b|add\s*(?:₹|inr|rs\.?)\s*\d/i;
  const priorityText = /\b(?:complete payment|scan (?:the )?qr|payment (?:successful|unsuccessful|failed|complete|received)|funds (?:added|have been added)|you(?:'ve| have) added|review your payment|enter otp|one-time password|verify (?:your )?payment|3d secure|qr code expired)\b/i;
  const selectors = '[role="dialog"], [aria-modal="true"], dialog[open], div[class*="PaymentDialog"]';
  const candidates = Array.from(doc.querySelectorAll?.(selectors) ?? []).filter(visible).reverse();
  return candidates.find((element) => priorityText.test(element.textContent ?? ''))
    ?? candidates.find((element) => paymentText.test(element.textContent ?? ''))
    ?? null;
}

function extractModalAccount(root: ReadableElement): { id?: string; name?: string } {
  const explicitId = root.querySelector('[data-ads-control-signal="account-id"]');
  const explicitName = cleanText(root.querySelector('[data-ads-control-signal="account-name"]'), 120);
  const normalizedExplicitId = normalizeMetaAccountId(explicitId?.getAttribute('data-account-id') || cleanText(explicitId, 40));
  if (normalizedExplicitId || explicitName) return { id: normalizedExplicitId, name: explicitName };

  const elements = root.querySelectorAll?.('span, div, p, h1, h2, h3, h4, b, strong') ?? [];
  for (const element of elements) {
    const text = element.textContent?.replace(/\s+/g, ' ').trim() || '';
    if (!text || text.length > 120) continue;
    // Pattern: "AdVantage Ads (916464134308495)"
    const match = /^([^(]+?)\s*\((\d{8,32})\)$/.exec(text);
    if (match) {
      const id = normalizeMetaAccountId(match[2]);
      const name = match[1].trim();
      if (id) return { id, name };
    }
  }
  for (const element of elements) {
    const text = element.textContent?.replace(/\s+/g, ' ').trim() || '';
    const match = /\b(?:ad\s+)?account\s*(?:id|#)?\s*[:\s]+(\d{8,32})\b/i.exec(text);
    if (match && match[1]) {
      const id = normalizeMetaAccountId(match[1]);
      if (id) return { id, name: 'Meta Ad Account' };
    }
  }
  return {};
}

export function parseInrAmount(text?: string): { amountText: string; amountMinor: string } | undefined {
  if (!text) return undefined;
  // Normalize whitespace, non-breaking spaces, zero-width spaces
  const cleaned = text.replace(/[\s\u00A0\u200B-\u200D\uFEFF]+/g, ' ').trim();
  if (!cleaned) return undefined;

  // 1. Explicit currency prefix or suffix: ₹ 60,182.36, INR 60,182.36, Rs. 60,182.36, 60,182.36 INR
  const number = '(\\d+(?:,\\d{2,3})*(?:\\.\\d{1,2})?)';
  const explicitMatch = new RegExp('(?:₹|\\bINR|\\bRs\\.?)\\s*' + number + '(?![\\d.,])', 'i').exec(cleaned)
    || new RegExp('(?:^|[^\\w.,-])' + number + '\\s*(?:INR\\b|₹)', 'i').exec(cleaned);

  if (explicitMatch) {
    const rawNum = explicitMatch[1].replace(/,/g, '');
    const parts = /^(\d+)(?:\.(\d{1,2}))?$/.exec(rawNum);
    if (parts) {
      const minor = BigInt(parts[1]) * 100n + BigInt((parts[2] ?? '').padEnd(2, '0').slice(0, 2) || '0');
      if (minor > 0n) {
        const formatted = `₹${Number(parts[1]).toLocaleString('en-IN')}${parts[2] ? '.' + parts[2].padEnd(2, '0').slice(0, 2) : '.00'}`;
        return { amountText: formatted, amountMinor: minor.toString() };
      }
    }
  }

  // 2. Standalone formatted amount: 60,182.36 or 5,000.00 or 1,234.50
  const standaloneMatch = /(?:^|\s)([0-9]{1,3}(?:,[0-9]{2,3})+(?:\.\d{1,2})?|[0-9]{2,8}\.\d{2})(?:\s|$)/.exec(cleaned);
  if (standaloneMatch) {
    const rawNum = standaloneMatch[1].replace(/,/g, '');
    const parts = /^(\d+)(?:\.(\d{1,2}))?$/.exec(rawNum);
    if (parts) {
      const minor = BigInt(parts[1]) * 100n + BigInt((parts[2] ?? '').padEnd(2, '0').slice(0, 2) || '0');
      if (minor > 0n && minor < 100000000000n) {
        const formatted = `₹${Number(parts[1]).toLocaleString('en-IN')}${parts[2] ? '.' + parts[2].padEnd(2, '0').slice(0, 2) : '.00'}`;
        return { amountText: formatted, amountMinor: minor.toString() };
      }
    }
  }

  return undefined;
}

const SENSITIVE_INPUT_PATTERN = /\b(?:card|cc[-_]?|pan|cvv|cvc|csc|expir|otp|pin|passcode|password|security.?code|holder|month|year|postal|zip|gst|tax|phone|mobile|email|upi.?id|vpa)\b/i;
const STRICT_LABEL_SENSITIVE_PATTERN = /\b(?:card\s*(?:number|holder|name)|cvv|cvc|csc|expir|otp|one-time|passcode|password|security\s*code|gst\s*(?:number|in)?|tax\s*id|upi\s*id|vpa|postal|zip|billing\s*address|phone|mobile|email)\b/i;

export function isSafeAmountInput(el: ReadableElement, modal?: ReadableElement): boolean {
  const inputType = (el.type || el.getAttribute('type') || '').toLowerCase();
  if (['password', 'hidden', 'radio', 'checkbox', 'email', 'tel', 'search', 'submit', 'button', 'file', 'date'].includes(inputType)) return false;
  const descriptors = [
    el.getAttribute('name'),
    el.getAttribute('id'),
    el.getAttribute('aria-label'),
    el.getAttribute('placeholder'),
    el.getAttribute('autocomplete'),
    el.getAttribute('data-testid')
  ].filter(Boolean).join(' ');
  if (SENSITIVE_INPUT_PATTERN.test(descriptors)) return false;
  if (/\b(?:amount|fund|budget|inr|rupee|pay)\b/i.test(descriptors) || el.getAttribute('inputmode') === 'decimal' || el.getAttribute('inputmode') === 'numeric') {
    return true;
  }
  // Meta's React Add Funds modal often uses an unlabeled text/number <input> beside a ₹ / INR / Amount label.
  let ancestor = el.parentElement ?? null;
  for (let depth = 0; depth < 4 && ancestor && ancestor !== modal; depth += 1) {
    const contextText = ancestor.textContent?.replace(/\s+/g, ' ').trim() || '';
    if (contextText && contextText.length <= 220) {
      // Only reject on sensitive label words when checking a tight label wrapper (not the outer modal listing "Credit or debit card" or "GST").
      if (contextText.length <= 60 && STRICT_LABEL_SENSITIVE_PATTERN.test(contextText)) return false;
      if (contextText.includes('₹') || /\b(?:INR|amount to add|add funds|amount)\b/i.test(contextText)) {
        return true;
      }
    }
    ancestor = ancestor.parentElement ?? null;
  }
  return false;
}

export function isActiveAmountInput(doc: ReadableDocument, el: ReadableElement | null): boolean {
  if (!el || el.tagName?.toUpperCase() !== 'INPUT') return false;
  const modal = findModalDialog(doc);
  if (!modal) return false;
  if (typeof (modal as any).contains === 'function' && !(modal as any).contains(el)) return false;
  return isSafeAmountInput(el, modal);
}

function extractModalAmount(modal: ReadableElement, qrVisible = false): { amount?: { amountText: string; amountMinor: string; currencyCode: 'INR' }; hasAmountInput: boolean } {
  const explicitEl = modal.querySelector('[data-ads-control-signal="amount"]');
  const explicitIsInput = Boolean(!qrVisible && explicitEl && (explicitEl.tagName?.toUpperCase() === 'INPUT' || typeof explicitEl.value === 'string') && isSafeAmountInput(explicitEl, modal));
  if (explicitEl && explicitIsInput) {
    const rawVal = (typeof explicitEl.value === 'string' ? explicitEl.value : explicitEl.getAttribute('value') || '').trim();
    const parsed = rawVal ? parseInrAmount(rawVal.includes('₹') || /INR/i.test(rawVal) ? rawVal : `₹${rawVal}`) : undefined;
    return { amount: parsed ? { ...parsed, currencyCode: 'INR' } : undefined, hasAmountInput: true };
  }
  const explicitText = cleanText(explicitEl, 80);
  const explicitParsed = parseInrAmount(explicitText);
  if (explicitParsed) return { amount: { ...explicitParsed, currencyCode: 'INR' }, hasAmountInput: false };

  // Strategy 0: Safe INR amount <input> inside Meta's Add Funds / Card / Net Banking modal.
  // Skipped on Screen 2 (qrVisible) because QR confirmation screens never have an editable amount input —
  // only stale background inputs from Screen 1.
  if (!qrVisible) {
    const inputs = Array.from(modal.querySelectorAll?.('input') ?? []);
    const amountInputs = inputs.filter((input) => visible(input) && isSafeAmountInput(input, modal));
    if (amountInputs.length > 0) {
      for (const input of amountInputs) {
        const rawVal = (typeof input.value === 'string' ? input.value : input.getAttribute('value') || '').trim();
        if (!rawVal || rawVal.length > 16 || /[/-]/.test(rawVal)) continue;
        const digitsOnly = rawVal.replace(/[^\d]/g, '');
        if (!digitsOnly || digitsOnly.length > 9) continue;
        const parsed = parseInrAmount(rawVal.includes('₹') || /INR/i.test(rawVal) ? rawVal : `₹${rawVal}`);
        if (parsed) return { amount: { ...parsed, currencyCode: 'INR' }, hasAmountInput: true };
      }
      return { amount: undefined, hasAmountInput: true };
    }
  }

  const candidates = Array.from(modal.querySelectorAll?.('h1, h2, h3, h4, div, span, b, strong, p') ?? []).filter(visible);

  // Strategy 1a: When QR / Complete Payment is visible, prefer the exact standalone currency label
  // (e.g. "₹99.00" heading/leaf) and prefer nodes near "Complete payment" / "Scan QR" over earlier wrapper text.
  if (qrVisible) {
    const exactLeaf = candidates
      .filter((el) => {
        const text = el.textContent?.trim() || '';
        return text.length > 0 && text.length <= 24 && /^(?:₹|INR|Rs\.?)\s*\d[\d,]*(?:\.\d{1,2})?$/i.test(text);
      })
      .reverse()
      .find((el) => parseInrAmount(el.textContent?.trim() || ''));
    if (exactLeaf) {
      const parsed = parseInrAmount(exactLeaf.textContent?.trim() || '');
      if (parsed) return { amount: { ...parsed, currencyCode: 'INR' }, hasAmountInput: false };
    }
  }

  // Strategy 1b: Look for visible elements with explicit ₹ or INR
  for (const el of candidates) {
    const text = el.textContent?.trim() || '';
    if (!text || text.length > 50) continue;
    // Skip account ID strings or dates/times
    if (/^\d{10,}$/.test(text) || /\b202\d\b/.test(text) || /\b\d{1,2}:\d{2}\b/.test(text)) continue;

    if (text.includes('₹') || /INR|Rs/i.test(text)) {
      const parsed = parseInrAmount(text);
      if (parsed) return { amount: { ...parsed, currencyCode: 'INR' }, hasAmountInput: false };
    }
  }

  // Strategy 2: Look for formatted standalone numbers (e.g. 60,182.36) in short text nodes
  for (const el of candidates) {
    const text = el.textContent?.trim() || '';
    if (!text || text.length > 30 || text.length < 3) continue;
    if (/^\d{10,}$/.test(text) || /\b202\d\b/.test(text) || /\b\d{1,2}:\d{2}\b/.test(text)) continue;

    const parsed = parseInrAmount(text);
    if (parsed) return { amount: { ...parsed, currencyCode: 'INR' }, hasAmountInput: false };
  }

  // Strategy 3: Fallback across entire modal text
  const fullText = cleanText(modal, 20000) || '';
  const parsed = parseInrAmount(fullText);
  if (parsed) return { amount: { ...parsed, currencyCode: 'INR' }, hasAmountInput: false };

  return { amount: undefined, hasAmountInput: false };
}

function extractCardInfo(dialog: ReadableElement): { cardLast4?: string; paymentInstrumentLabel?: string } {
  // Strictly reads ONLY masked card labels already rendered by Meta (never reads any <input> fields).
  const text = dialog.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  if (!text) return {};
  const networkMasked = /\b(Visa|Mastercard|MasterCard|RuPay|Amex|American Express|Maestro|Discover)\b[^0-9]{0,20}(?:[•·⋅․∙*xX-]{2,}\s*|ending(?:\s+in)?\s+)(\d{4})\b/i.exec(text);
  if (networkMasked && networkMasked[2]) {
    const network = networkMasked[1].replace(/^mastercard$/i, 'Mastercard').replace(/^rupay$/i, 'RuPay').replace(/^visa$/i, 'Visa').replace(/^amex$/i, 'Amex');
    return { cardLast4: networkMasked[2], paymentInstrumentLabel: `${network} •••• ${networkMasked[2]}` };
  }
  const genericMasked = /\b(?:credit|debit|card)\b[^0-9]{0,24}(?:[•·⋅․∙*xX-]{2,}\s*|ending(?:\s+in)?\s+)(\d{4})\b/i.exec(text)
    || /(?:[•·⋅․∙*]{4}\s*)(\d{4})\b/.exec(text);
  if (genericMasked && genericMasked[1]) {
    return { cardLast4: genericMasked[1], paymentInstrumentLabel: `Card •••• ${genericMasked[1]}` };
  }
  return {};
}

type SelectedMethodKind = 'UPI' | 'CARD' | 'NET_BANKING' | undefined;

function detectSelectedMethodRadio(dialog: ReadableElement): { kind: SelectedMethodKind; label?: string } {
  const checkedRadios = Array.from(
    dialog.querySelectorAll?.('input[type="radio"]:checked, [role="radio"][aria-checked="true"], [aria-selected="true"]') ?? []
  );
  for (const radio of checkedRadios) {
    let text = radio.getAttribute('aria-label') || '';
    let node = radio.parentElement ?? null;
    for (let depth = 0; depth < 3 && node; depth += 1) {
      const candidate = node.textContent?.replace(/\s+/g, ' ').trim() || '';
      if (candidate && candidate.length <= 160) {
        text = candidate;
        if (/upi|paytm|qr|card|visa|mastercard|rupay|amex|net ?banking|[•·*]{4}\s*\d{4}/i.test(candidate)) break;
      }
      node = node.parentElement ?? null;
    }
    const lower = text.toLowerCase();
    if (!lower) continue;
    if (/\b(?:net banking|netbanking)\b/.test(lower)) return { kind: 'NET_BANKING', label: 'Net Banking' };
    if (/\b(?:debit or credit card|credit or debit card|credit card|debit card|visa|mastercard|rupay|amex|maestro|discover)\b/.test(lower) || /[•·*]{4}\s*\d{4}/.test(text)) {
      const label = /\bcredit card\b/.test(lower) && !/\bdebit\b/.test(lower)
        ? 'Credit Card'
        : /\bdebit card\b/.test(lower) && !/\bcredit\b/.test(lower)
          ? 'Debit Card'
          : 'Credit / Debit Card';
      return { kind: 'CARD', label };
    }
    if (/\b(?:upi|phonepe|google ?pay|gpay|paytm|bhim|qr)\b/.test(lower)) {
      return { kind: 'UPI', label: text.slice(0, 40) };
    }
  }
  return { kind: undefined };
}

function stateFor(dialog: ReadableElement, rules: DetectorRules, hasCardMask: boolean, selectedRadio: { kind: SelectedMethodKind }): DialogState {
  if (first(dialog, rules.selectors.success)) return 'success';
  if (first(dialog, rules.selectors.failure)) return 'failure';
  if (first(dialog, rules.selectors.expired)) return 'expired';

  const text = dialog.textContent?.replace(/\s+/g, ' ').toLowerCase() ?? '';

  const hasSuccessText = text.includes('payment successful') || text.includes('funds added')
    || text.includes('funds have been added') || text.includes('transaction complete')
    || text.includes('payment complete') || text.includes("you've added") || text.includes('you have added')
    || text.includes('payment received') || text.includes('thank you for your payment')
    || text.includes('successfully added')
    || (/\bdone\b/.test(text) && /\badded\b/.test(text) && (text.includes('funds') || text.includes('balance') || text.includes('₹') || /\binr\b/.test(text)));
  if (hasSuccessText) return 'success';

  const hasFailureText = text.includes('payment failed') || text.includes('payment unsuccessful')
    || text.includes('transaction failed') || text.includes('declined')
    || text.includes('authentication failed') || text.includes('otp failed')
    || text.includes('unable to process') || text.includes('could not be processed')
    || text.includes("couldn't process") || text.includes('payment cancelled') || text.includes('payment canceled');
  if (hasFailureText) return 'failure';

  if (text.includes('qr code expired') || text.includes('payment request expired') || text.includes('session expired')) {
    return 'expired';
  }

  // 3DS / Bank OTP or Pending verification screen (never reads OTP inputs; only observes state)
  const hasOtpOrPending = text.includes('enter otp') || text.includes('one-time password') || text.includes('verify your payment')
    || text.includes('3d secure') || text.includes('complete authentication') || text.includes('bank verification')
    || text.includes('approve on your bank') || text.includes('waiting for bank')
    || text.includes('payment pending') || text.includes('pending verification');
  if (hasOtpOrPending) return 'awaiting-otp';

  if (first(dialog, rules.selectors.processing) || text.includes('processing payment') || text.includes('processing your payment') || text.includes('being processed')) {
    return 'processing';
  }

  // Active QR indicators (Screen 2 UPI QR — kept 100% intact)
  const hasQrElement = Boolean(first(dialog, rules.selectors.qr));
  const hasActiveQrText = text.includes('complete payment') || text.includes('payment request expires')
    || text.includes('scan qr') || text.includes('scan the qr') || text.includes('all supported apps');
  if (hasQrElement || hasActiveQrText) return 'qr-active';

  // Screen 1 ("Add funds") radio isolation:
  // If UPI radio is explicitly selected before the QR code appears, stay quiet and wait for Screen 2 QR.
  if (selectedRadio.kind === 'UPI') return 'unknown';

  // If Card or Net Banking radio is explicitly selected on Screen 1, activate Card/Bank mode immediately.
  if (selectedRadio.kind === 'CARD' || selectedRadio.kind === 'NET_BANKING') return 'payment-active';

  // Fallback for standalone UPI dialogs without radios (e.g. legacy/fixture UPI modal)
  const hasUpiText = text.includes('upi') || text.includes('phonepe') || text.includes('googlepay') || text.includes('paytm') || text.includes('bhim');
  if (hasUpiText && !hasCardMask && !text.includes('debit or credit card') && !text.includes('credit or debit card')) {
    return 'qr-active';
  }

  // Active Card or Net Banking payment dialog (no UPI radio checked)
  const hasCardOrBank = hasCardMask || text.includes('review your payment') || text.includes('this card will be verified')
    || text.includes('credit or debit card') || text.includes('debit or credit card')
    || text.includes('credit card') || text.includes('debit card') || text.includes('net banking') || text.includes('netbanking')
    || text.includes('visa') || text.includes('mastercard') || text.includes('rupay') || text.includes('pay now');
  if (hasCardOrBank) return 'payment-active';

  return 'unknown';
}

function extractPaymentMethod(dialog: ReadableElement, hasCardMask: boolean, selectedRadio: { kind: SelectedMethodKind; label?: string }, qrVisible: boolean): string {
  // 1. Active QR code or explicitly checked UPI radio always wins (keeps Screen 2 UPI QR 100% intact).
  if (qrVisible || selectedRadio.kind === 'UPI') {
    const text = dialog.textContent?.toLowerCase() || '';
    if (text.includes('scan qr') || text.includes('phonepe') || text.includes('googlepay') || text.includes('paytm') || text.includes('bhim') || text.includes('upi')) {
      return 'UPI (Dynamic QR)';
    }
    return 'UPI';
  }

  // 2. Explicitly checked Card or Net Banking radio wins next.
  if (selectedRadio.kind === 'CARD' || selectedRadio.kind === 'NET_BANKING') {
    return selectedRadio.label || (selectedRadio.kind === 'NET_BANKING' ? 'Net Banking' : 'Credit / Debit Card');
  }

  const text = dialog.textContent?.toLowerCase() || '';

  // 3. A visible masked card (e.g. "Visa •••• 9604") without an active QR code is ALWAYS a Card payment —
  // never mislabel it as UPI QR just because "Paytm" / "UPI" appears as an unselected option on Screen 1.
  if (hasCardMask) {
    if (text.includes('credit card') && !text.includes('debit')) return 'Credit Card';
    if (text.includes('debit card') && !text.includes('credit')) return 'Debit Card';
    return 'Credit / Debit Card';
  }

  if (text.includes('scan qr') || text.includes('phonepe') || text.includes('googlepay') || text.includes('paytm') || text.includes('bhim')) {
    return 'UPI (Dynamic QR)';
  }

  if (text.includes('credit card') && !text.includes('debit')) return 'Credit Card';
  if (text.includes('debit card') && !text.includes('credit')) return 'Debit Card';
  if (text.includes('visa') || text.includes('mastercard') || text.includes('rupay') || text.includes('amex') || text.includes('debit or credit card') || text.includes('credit or debit card')) {
    return 'Credit / Debit Card';
  }
  if (text.includes('net banking') || text.includes('netbanking')) {
    return 'Net Banking';
  }

  return 'UPI';
}

export function parseDomSignals(documentLike: ReadableDocument, rules: DetectorRules): DomSignals {
  if (rules.disabled) return { qrVisible: false, dialogState: 'unknown', successVisible: false, signalNames: [] };
  const dialog = findModalDialog(documentLike);
  if (!dialog) return { qrVisible: false, dialogState: 'unknown', successVisible: false, signalNames: [] };

  const cardInfo = extractCardInfo(dialog);
  const selectedRadio = detectSelectedMethodRadio(dialog);
  const dialogState = stateFor(dialog, rules, Boolean(cardInfo.cardLast4), selectedRadio);
  const qrVisible = Boolean(first(dialog, rules.selectors.qr)) || dialogState === 'qr-active';
  const accountInfo = extractModalAccount(dialog);
  const { amount, hasAmountInput } = extractModalAmount(dialog, qrVisible);
  const paymentMethod = extractPaymentMethod(dialog, Boolean(cardInfo.cardLast4), selectedRadio, qrVisible);
  const isCardOrBank = selectedRadio.kind === 'CARD' || selectedRadio.kind === 'NET_BANKING'
    || Boolean(cardInfo.cardLast4) || /card|net ?bank/i.test(paymentMethod);
  const otpState = dialogState === 'awaiting-otp' || (dialogState === 'processing' && isCardOrBank)
    ? 'AWAITING_OTP'
    : dialogState === 'failure' && (isCardOrBank || /otp|3d|declined|unsuccessful/i.test(dialog.textContent || ''))
      ? 'FAILED'
      : dialogState === 'success' && isCardOrBank
        ? 'VERIFIED'
        : undefined;

  const signalNames = [
    'payment-dialog',
    ...(accountInfo.id ? ['visible-account-id'] : []),
    ...(accountInfo.name ? ['visible-account-name'] : []),
    ...(hasAmountInput ? ['amount-input'] : []),
    ...(amount ? ['inr-amount'] : []),
    ...(qrVisible ? ['qr-present'] : []),
    ...(cardInfo.cardLast4 ? ['masked-card'] : []),
    ...(dialogState !== 'unknown' && dialogState !== 'qr-active' ? [`state-${dialogState}`] : [])
  ];

  return {
    ...(accountInfo.id ? { visibleAccountId: accountInfo.id } : {}),
    ...(accountInfo.name ? { visibleAccountName: accountInfo.name } : {}),
    ...(amount ? amount : {}),
    paymentMethod,
    ...(cardInfo.cardLast4 ? { cardLast4: cardInfo.cardLast4 } : {}),
    ...(cardInfo.paymentInstrumentLabel ? { paymentInstrumentLabel: cardInfo.paymentInstrumentLabel } : {}),
    ...(otpState ? { otpState } : {}),
    qrVisible,
    dialogState,
    successVisible: dialogState === 'success',
    signalNames
  };
}
