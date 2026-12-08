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

  const paymentText = /\b(?:complete payment|add funds|pay now|payment (?:request|successful|failed|complete)|upi|scan (?:the )?qr|funds added|transaction (?:complete|failed)|qr code expired|credit or debit card|debit or credit card|net ?banking|verify (?:your )?payment|one-time password|enter otp|3d secure|bank verification)\b/i;
  const selectors = '[role="dialog"], [aria-modal="true"], dialog[open], div[class*="PaymentDialog"]';
  const candidates = Array.from(doc.querySelectorAll?.(selectors) ?? []).filter(visible);
  return candidates.reverse().find((element) => paymentText.test(element.textContent ?? '')) ?? null;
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

const SENSITIVE_INPUT_PATTERN = /\b(?:card|cc[-_]?|pan|cvv|cvc|csc|expir|otp|pin|passcode|password|security.?code)\b/i;

function isSafeAmountInput(el: ReadableElement): boolean {
  const inputType = (el.type || el.getAttribute('type') || '').toLowerCase();
  if (inputType === 'password' || inputType === 'hidden') return false;
  const descriptors = [
    el.getAttribute('name'),
    el.getAttribute('id'),
    el.getAttribute('aria-label'),
    el.getAttribute('placeholder'),
    el.getAttribute('autocomplete')
  ].filter(Boolean).join(' ');
  if (SENSITIVE_INPUT_PATTERN.test(descriptors)) return false;
  return /\b(?:amount|fund|budget|inr|rupee|pay)\b/i.test(descriptors) || el.getAttribute('inputmode') === 'decimal';
}

function extractModalAmount(modal: ReadableElement): { amountText: string; amountMinor: string; currencyCode: 'INR' } | undefined {
  const explicitEl = modal.querySelector('[data-ads-control-signal="amount"]');
  const explicitAmount = (explicitEl && typeof explicitEl.value === 'string' && isSafeAmountInput(explicitEl) ? explicitEl.value : undefined)
    || cleanText(explicitEl, 80);
  const explicitParsed = parseInrAmount(explicitAmount);
  if (explicitParsed) return { ...explicitParsed, currencyCode: 'INR' };

  // Strategy 0: Safe INR amount <input> inside Meta's Add Funds / Card / Net Banking modal
  const inputs = modal.querySelectorAll?.('input') ?? [];
  for (const input of inputs) {
    if (!visible(input) || !isSafeAmountInput(input)) continue;
    const rawVal = (typeof input.value === 'string' ? input.value : input.getAttribute('value') || '').trim();
    if (!rawVal || rawVal.length > 20) continue;
    const parsed = parseInrAmount(rawVal.includes('₹') || /INR/i.test(rawVal) ? rawVal : `₹${rawVal}`);
    if (parsed) return { ...parsed, currencyCode: 'INR' };
  }

  const candidates = modal.querySelectorAll?.('h1, h2, h3, h4, div, span, b, strong, p') ?? [];

  // Strategy 1: Look for elements with explicit ₹ or INR
  for (const el of candidates) {
    const text = el.textContent?.trim() || '';
    if (!text || text.length > 50) continue;
    // Skip account ID strings or dates/times
    if (/^\d{10,}$/.test(text) || /\b202\d\b/.test(text) || /\b\d{1,2}:\d{2}\b/.test(text)) continue;

    if (text.includes('₹') || /INR|Rs/i.test(text)) {
      const parsed = parseInrAmount(text);
      if (parsed) return { ...parsed, currencyCode: 'INR' };
    }
  }

  // Strategy 2: Look for formatted standalone numbers (e.g. 60,182.36) in short text nodes
  for (const el of candidates) {
    const text = el.textContent?.trim() || '';
    if (!text || text.length > 30 || text.length < 3) continue;
    if (/^\d{10,}$/.test(text) || /\b202\d\b/.test(text) || /\b\d{1,2}:\d{2}\b/.test(text)) continue;

    const parsed = parseInrAmount(text);
    if (parsed) return { ...parsed, currencyCode: 'INR' };
  }

  // Strategy 3: Fallback across entire modal text
  const fullText = cleanText(modal, 20000) || '';
  const parsed = parseInrAmount(fullText);
  if (parsed) return { ...parsed, currencyCode: 'INR' };

  return undefined;
}

function extractCardInfo(dialog: ReadableElement): { cardLast4?: string; paymentInstrumentLabel?: string } {
  // Strictly reads ONLY masked card labels already rendered by Meta (never reads any <input> fields).
  const text = dialog.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  if (!text) return {};
  const networkMasked = /\b(Visa|Mastercard|MasterCard|RuPay|Amex|American Express|Maestro|Discover)\b[^0-9]{0,20}(?:[•·*xX-]{2,}\s*|ending(?:\s+in)?\s+)(\d{4})\b/i.exec(text);
  if (networkMasked && networkMasked[2]) {
    const network = networkMasked[1].replace(/^mastercard$/i, 'Mastercard').replace(/^rupay$/i, 'RuPay').replace(/^visa$/i, 'Visa').replace(/^amex$/i, 'Amex');
    return { cardLast4: networkMasked[2], paymentInstrumentLabel: `${network} •••• ${networkMasked[2]}` };
  }
  const genericMasked = /\b(?:credit|debit|card)\b[^0-9]{0,24}(?:[•·*xX-]{2,}\s*|ending(?:\s+in)?\s+)(\d{4})\b/i.exec(text)
    || /(?:[•·*]{4}\s*)(\d{4})\b/.exec(text);
  if (genericMasked && genericMasked[1]) {
    return { cardLast4: genericMasked[1], paymentInstrumentLabel: `Card •••• ${genericMasked[1]}` };
  }
  return {};
}

function stateFor(dialog: ReadableElement, rules: DetectorRules, hasCardMask: boolean): DialogState {
  if (first(dialog, rules.selectors.success)) return 'success';
  if (first(dialog, rules.selectors.failure)) return 'failure';
  if (first(dialog, rules.selectors.expired)) return 'expired';

  const text = dialog.textContent?.replace(/\s+/g, ' ').toLowerCase() ?? '';

  if (text.includes('payment successful') || text.includes('funds added') || text.includes('transaction complete') || text.includes('payment complete')) {
    return 'success';
  }
  if (text.includes('payment failed') || text.includes('transaction failed') || text.includes('declined') || text.includes('authentication failed') || text.includes('otp failed')) {
    return 'failure';
  }
  if (text.includes('qr code expired') || text.includes('payment request expired') || text.includes('session expired')) {
    return 'expired';
  }

  // 3DS / Bank OTP verification screen (never reads OTP inputs; only observes challenge state)
  const hasOtpChallenge = text.includes('enter otp') || text.includes('one-time password') || text.includes('verify your payment')
    || text.includes('3d secure') || text.includes('complete authentication') || text.includes('bank verification')
    || text.includes('approve on your bank') || text.includes('waiting for bank');
  if (hasOtpChallenge) return 'awaiting-otp';

  if (first(dialog, rules.selectors.processing)) return 'processing';

  // Active QR indicators
  const hasQrElement = Boolean(first(dialog, rules.selectors.qr));
  const hasUpiText = text.includes('complete payment') || text.includes('payment request expires') || text.includes('upi')
    || text.includes('phonepe') || text.includes('googlepay') || text.includes('paytm') || text.includes('bhim')
    || text.includes('scan qr') || text.includes('scan the qr') || text.includes('all supported apps');

  if (hasQrElement || hasUpiText) return 'qr-active';

  // Active Card or Net Banking payment dialog
  const hasCardOrBank = hasCardMask || text.includes('credit or debit card') || text.includes('debit or credit card')
    || text.includes('credit card') || text.includes('debit card') || text.includes('net banking') || text.includes('netbanking')
    || text.includes('visa') || text.includes('mastercard') || text.includes('rupay') || text.includes('pay now') || text.includes('add funds');
  if (hasCardOrBank) return 'payment-active';

  return 'unknown';
}

function extractPaymentMethod(dialog: ReadableElement, hasCardMask: boolean): string {
  const text = dialog.textContent?.toLowerCase() || '';
  if (text.includes('phonepe') || text.includes('googlepay') || text.includes('paytm') || text.includes('bhim') || text.includes('upi') || text.includes('scan qr')) {
    return 'UPI (Dynamic QR)';
  }

  const checkedRadios = Array.from(dialog.querySelectorAll?.('input[type="radio"]:checked, [role="radio"][aria-checked="true"], [aria-selected="true"]') ?? []);
  for (const radio of checkedRadios) {
    const parentText = radio.parentElement?.textContent?.replace(/\s+/g, ' ').trim() || '';
    if (parentText) return parentText.slice(0, 40);
  }

  if (text.includes('credit card') && !text.includes('debit')) return 'Credit Card';
  if (text.includes('debit card') && !text.includes('credit')) return 'Debit Card';
  if (hasCardMask || text.includes('visa') || text.includes('mastercard') || text.includes('rupay') || text.includes('amex') || text.includes('debit or credit card') || text.includes('credit or debit card')) {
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
  const dialogState = stateFor(dialog, rules, Boolean(cardInfo.cardLast4));
  const qrVisible = Boolean(first(dialog, rules.selectors.qr)) || dialogState === 'qr-active';
  const accountInfo = extractModalAccount(dialog);
  const amount = extractModalAmount(dialog);
  const paymentMethod = extractPaymentMethod(dialog, Boolean(cardInfo.cardLast4));
  const otpState = dialogState === 'awaiting-otp'
    ? 'AWAITING_OTP'
    : dialogState === 'failure' && (cardInfo.cardLast4 || /card|net ?bank|otp|3d/i.test(paymentMethod + ' ' + (dialog.textContent || '')))
      ? 'FAILED'
      : dialogState === 'success' && (cardInfo.cardLast4 || /card|net ?bank/i.test(paymentMethod))
        ? 'VERIFIED'
        : undefined;

  const signalNames = [
    'payment-dialog',
    ...(accountInfo.id ? ['visible-account-id'] : []),
    ...(accountInfo.name ? ['visible-account-name'] : []),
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
