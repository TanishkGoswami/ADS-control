import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { isActiveAmountInput } from '../src/detector/dom.ts';
import { evaluateDetection, isDetectionEvidence } from '../src/detector/evaluate.ts';
import { extractUrlAccountId, isApprovedBillingUrl } from '../src/detector/url.ts';
import type { ReadableDocument, ReadableElement } from '../src/detector/types.ts';

const fixture = (name: string): string => readFileSync(new URL(`fixtures/${name}`, import.meta.url), 'utf8');

class FixtureElement implements ReadableElement {
  private readonly html: string;
  constructor(html: string) { this.html = html; }
  get textContent(): string { return this.html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(); }
  getAttribute(name: string): string | null {
    const match = new RegExp(`${name}="([^"]*)"`).exec(this.html);
    return match?.[1] ?? null;
  }
  matches(selector: string): boolean { return Boolean(select(this.html, selector)); }
  querySelector(selector: string): ReadableElement | null { return select(this.html, selector); }
}

function select(html: string, selector: string): FixtureElement | null {
  const attribute = /^\[([^=\]]+)(?:="([^"]+)")?\]$/.exec(selector);
  if (!attribute) return null;
  const [, name, value] = attribute;
  const valuePattern = value ? `\\s*=\\s*"${value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"` : '(?:\\s*=\\s*"[^"]*")?';
  const open = new RegExp(`<([a-z][\\w-]*)[^>]*\\s${name}${valuePattern}[^>]*>`, 'i').exec(html);
  if (!open || open.index === undefined) return null;
  const start = open.index;
  const close = new RegExp(`</${open[1]}>`, 'i').exec(html.slice(start + open[0].length));
  const end = close ? start + open[0].length + close.index + close[0].length : start + open[0].length;
  return new FixtureElement(html.slice(start, end));
}

const documentFor = (html: string): ReadableDocument => ({ querySelector: (selector) => select(html, selector) });

test('URL parser accepts approved Meta billing routes and normalizes act', () => {
  const url = 'https://business.facebook.com/billing_hub/payment_settings?business_id=55&act=act_123456789012345';
  assert.equal(isApprovedBillingUrl(url), true);
  assert.equal(extractUrlAccountId(url), '123456789012345');
  assert.equal(isApprovedBillingUrl('https://example.com/billing?act=123456789012345'), false);
  const liveRoute = 'https://adsmanager.facebook.com/adsmanager/billing_hub/accounts/details?asset_id=25763768159980859&payment_account_id=25763768159980859';
  assert.equal(isApprovedBillingUrl(liveRoute), true);
  assert.equal(extractUrlAccountId(liveRoute), '25763768159980859');
});

test('no dialog produces no detection', () => {
  const result = evaluateDetection('https://business.facebook.com/billing?act=123456789012345', documentFor(fixture('no-payment.html')));
  assert.equal(result, null);
});

test('equal URL and visible account produce high-confidence sanitized evidence', () => {
  const result = evaluateDetection('https://business.facebook.com/billing?act=123456789012345', documentFor(fixture('qr-active.html')));
  assert.ok(result);
  assert.equal(result.confidence, 'high');
  assert.equal(result.blocked, false);
  assert.equal(result.amountMinor, '12500050');
  assert.equal(result.qrVisible, true);
  assert.equal(isDetectionEvidence(result), true);
  assert.deepEqual(Object.keys(result).sort(), [
    'amountMinor', 'amountText', 'paymentMethod', 'blocked', 'confidence', 'currencyCode', 'detectorVersion', 'dialogState',
    'pageUrl', 'qrVisible', 'requiresConfirmation', 'signalNames', 'snapshotHash', 'successVisible',
    'urlAccountId', 'visibleAccountId', 'visibleAccountName'
  ].sort());
  assert.equal(JSON.stringify(result).includes('<section'), false);
  assert.equal(JSON.stringify(result).includes('data:image'), false);
  assert.equal(JSON.stringify(result).includes('access_token'), false);
});

test('URL and visible account mismatch blocks mapping', () => {
  const result = evaluateDetection('https://www.facebook.com/ads/manager/billing?act=123456789012345', documentFor(fixture('account-mismatch.html')));
  assert.ok(result);
  assert.equal(result.confidence, 'blocked');
  assert.equal(result.blocked, true);
  assert.equal(result.requiresConfirmation, true);
});

test('evidence validator rejects extra sensitive fields', () => {
  const result = evaluateDetection('https://business.facebook.com/billing?act=123456789012345', documentFor(fixture('qr-active.html')));
  assert.ok(result);
  assert.equal(isDetectionEvidence({ ...result, rawHtml: '<body>private</body>' }), false);
  assert.equal(isDetectionEvidence({ ...result, qrPayload: 'upi://pay?secret=1' }), false);
});

test('evidence validator accepts the sanitized payment method field', () => {
  const result = evaluateDetection('https://business.facebook.com/billing?act=123456789012345', documentFor(fixture('qr-active.html')));
  assert.ok(result);
  assert.equal(result.paymentMethod, 'UPI');
  assert.equal(isDetectionEvidence(result), true);
});

test('unformatted INR amounts keep all digits and decimal places', async () => {
  const { parseInrAmount } = await import('../src/detector/dom.ts');
  assert.equal(parseInrAmount('₹125000.50')?.amountMinor, '12500050');
  assert.equal(parseInrAmount('125000.50 INR')?.amountMinor, '12500050');
  assert.equal(parseInrAmount('₹125000.507'), undefined);
});

test('unrelated billing body text cannot emit a payment success observation', () => {
  const billingBody = { textContent: 'Recent transactions: payment successful', querySelector: () => null } as unknown as ReadableElement;
  const page = { querySelector: (selector: string) => selector === 'body' ? billingBody : null };
  assert.equal(evaluateDetection('https://business.facebook.com/billing?act=123456789012345', page), null);
});

test('card payment modal detects payment-active state, amount input, and masked card last-4 only', () => {
  const amountInput = {
    textContent: '',
    value: '10000',
    type: 'text',
    getAttribute: (name: string) => ({ name: 'amount', inputmode: 'decimal' }[name] ?? null),
    matches: () => false,
    querySelector: () => null
  } as unknown as ReadableElement;
  const sensitiveCardInput = {
    textContent: '',
    value: '4111111111114242',
    type: 'text',
    getAttribute: (name: string) => ({ name: 'card_number', autocomplete: 'cc-number' }[name] ?? null),
    matches: () => false,
    querySelector: () => null
  } as unknown as ReadableElement;
  const dialog = {
    textContent: 'Add funds AdVantage Ads (123456789012345) Credit or Debit Card Visa •••• 4242 Pay now',
    getAttribute: () => null,
    matches: () => false,
    querySelector: () => null,
    querySelectorAll: (sel: string) => sel === 'input' ? [sensitiveCardInput, amountInput] : []
  } as unknown as ReadableElement;
  const page: ReadableDocument = {
    querySelector: () => null,
    querySelectorAll: (sel: string) => sel.includes('[role="dialog"]') ? [dialog] : []
  };

  const result = evaluateDetection('https://business.facebook.com/billing_hub?act=123456789012345', page);
  assert.ok(result);
  assert.equal(result.dialogState, 'payment-active');
  assert.equal(result.paymentMethod, 'Credit / Debit Card');
  assert.equal(result.amountMinor, '1000000');
  assert.equal(result.cardLast4, '4242');
  assert.equal(result.paymentInstrumentLabel, 'Visa •••• 4242');
  assert.equal(isDetectionEvidence(result), true);
  assert.equal(JSON.stringify(result).includes('4111111111114242'), false);
});

test('3DS / OTP challenge modal sets awaiting-otp state without reading OTP inputs', () => {
  const dialog = {
    textContent: 'Verify your payment — Enter OTP sent by your bank for Visa •••• 4242 ₹10,000.00',
    getAttribute: () => null,
    matches: () => false,
    querySelector: () => null,
    querySelectorAll: () => []
  } as unknown as ReadableElement;
  const page: ReadableDocument = {
    querySelector: () => null,
    querySelectorAll: (sel: string) => sel.includes('[role="dialog"]') ? [dialog] : []
  };

  const result = evaluateDetection('https://business.facebook.com/billing_hub?act=123456789012345', page);
  assert.ok(result);
  assert.equal(result.dialogState, 'awaiting-otp');
  assert.equal(result.otpState, 'AWAITING_OTP');
  assert.equal(result.cardLast4, '4242');
  assert.equal(isDetectionEvidence(result), true);
});

test('evidence validator rejects full card numbers or invalid cardLast4', () => {
  const result = evaluateDetection('https://business.facebook.com/billing?act=123456789012345', documentFor(fixture('qr-active.html')));
  assert.ok(result);
  assert.equal(isDetectionEvidence({ ...result, cardLast4: '4111111111114242' }), false);
  assert.equal(isDetectionEvidence({ ...result, paymentInstrumentLabel: 'Visa 4111 1111 1111 4242' }), false);
  assert.equal(isDetectionEvidence({ ...result, cardLast4: '4242', paymentInstrumentLabel: 'Visa •••• 4242' }), true);
});

test('Add Funds Screen 1 stays quiet when UPI radio is selected (leaves Screen 2 UPI QR untouched)', () => {
  const upiRow = { textContent: 'UPI (Paytm, PhonePe, Google Pay)', parentElement: null } as unknown as ReadableElement;
  const checkedUpiRadio = {
    textContent: '',
    parentElement: upiRow,
    getAttribute: (name: string) => name === 'aria-checked' ? 'true' : null,
    matches: () => false,
    querySelector: () => null
  } as unknown as ReadableElement;
  const dialog = {
    textContent: 'Add funds Amount to add ₹500 Debit or credit card UPI Next',
    getAttribute: () => null,
    matches: () => false,
    querySelector: () => null,
    querySelectorAll: (sel: string) => sel.includes('radio') ? [checkedUpiRadio] : []
  } as unknown as ReadableElement;
  const page: ReadableDocument = {
    querySelector: () => null,
    querySelectorAll: (sel: string) => sel.includes('[role="dialog"]') ? [dialog] : []
  };

  assert.equal(evaluateDetection('https://adsmanager.facebook.com/billing_hub?act=123456789012345', page), null);
});

test('Add Funds Screen 1 with Card radio selected reads unlabeled INR input even when UPI option is also listed', () => {
  const amountWrapper = { textContent: 'Amount to add ₹', parentElement: null } as unknown as ReadableElement;
  const unlabeledAmountInput = {
    textContent: '',
    value: '500',
    type: 'text',
    parentElement: amountWrapper,
    getAttribute: () => null,
    matches: () => false,
    querySelector: () => null
  } as unknown as ReadableElement;
  const cardRow = { textContent: 'Debit or credit card · Visa •••• 4242', parentElement: null } as unknown as ReadableElement;
  const checkedCardRadio = {
    textContent: '',
    parentElement: cardRow,
    getAttribute: (name: string) => name === 'aria-checked' ? 'true' : null,
    matches: () => false,
    querySelector: () => null
  } as unknown as ReadableElement;
  const dialog = {
    textContent: 'Add funds Ads wala (123456789012345) Amount to add ₹ Debit or credit card Visa •••• 4242 UPI Next',
    getAttribute: () => null,
    matches: () => false,
    querySelector: () => null,
    querySelectorAll: (sel: string) => sel === 'input' ? [unlabeledAmountInput] : sel.includes('radio') ? [checkedCardRadio] : []
  } as unknown as ReadableElement;
  const page: ReadableDocument = {
    querySelector: () => null,
    querySelectorAll: (sel: string) => sel.includes('[role="dialog"]') ? [dialog] : []
  };

  const result = evaluateDetection('https://adsmanager.facebook.com/billing_hub?act=123456789012345', page);
  assert.ok(result);
  assert.equal(result.dialogState, 'payment-active');
  assert.equal(result.qrVisible, false);
  assert.equal(result.paymentMethod, 'Credit / Debit Card');
  assert.equal(result.amountMinor, '50000');
  assert.equal(result.cardLast4, '4242');
  assert.equal(isDetectionEvidence(result), true);
});

test('Card confirmation Done / Pending / Failed modals classify exact outcome states', () => {
  const makePage = (text: string): ReadableDocument => {
    const dialog = {
      textContent: text,
      getAttribute: () => null,
      matches: () => false,
      querySelector: () => null,
      querySelectorAll: () => []
    } as unknown as ReadableElement;
    return {
      querySelector: () => null,
      querySelectorAll: (sel: string) => sel.includes('[role="dialog"]') ? [dialog] : []
    };
  };

  const done = evaluateDetection('https://adsmanager.facebook.com/billing_hub?act=123456789012345', makePage("You've added ₹500.00 to Ads wala (123456789012345) using Visa •••• 4242 Done"));
  assert.ok(done);
  assert.equal(done.dialogState, 'success');
  assert.equal(done.successVisible, true);
  assert.equal(done.otpState, 'VERIFIED');

  const pending = evaluateDetection('https://adsmanager.facebook.com/billing_hub?act=123456789012345', makePage('Payment pending — processing your payment of ₹500.00 on Visa •••• 4242'));
  assert.ok(pending);
  assert.equal(pending.dialogState, 'awaiting-otp');
  assert.equal(pending.otpState, 'AWAITING_OTP');

  const failed = evaluateDetection('https://adsmanager.facebook.com/billing_hub?act=123456789012345', makePage('Payment unsuccessful — Card declined for Visa •••• 4242'));
  assert.ok(failed);
  assert.equal(failed.dialogState, 'failure');
  assert.equal(failed.otpState, 'FAILED');
});

test('Live Meta "Review your payment" card confirmation modal is detected with exact amount and masked card', () => {
  const dialog = {
    textContent: 'Review your payment Add ₹ 299.00 using Visa ···· 5647 This card will be verified in the next step. Confirm',
    getAttribute: () => null,
    matches: () => false,
    querySelector: () => null,
    querySelectorAll: () => []
  } as unknown as ReadableElement;
  const page: ReadableDocument = {
    querySelector: () => null,
    querySelectorAll: (sel: string) => sel.includes('[role="dialog"]') ? [dialog] : []
  };

  const result = evaluateDetection(
    'https://adsmanager.facebook.com/adsmanager/billing_hub/accounts/details/?asset_id=5606876549538086&payment_account_id=5606876549538086',
    page
  );
  assert.ok(result);
  assert.equal(result.dialogState, 'payment-active');
  assert.equal(result.urlAccountId, '5606876549538086');
  assert.equal(result.amountMinor, '29900');
  assert.equal(result.paymentMethod, 'Credit / Debit Card');
  assert.equal(result.cardLast4, '5647');
  assert.equal(result.paymentInstrumentLabel, 'Visa •••• 5647');
  assert.equal(isDetectionEvidence(result), true);
});

test('Add Funds modal treats amount <input> as single source of truth (never falls back to default text when cleared) and classifies masked card over unselected Paytm/UPI', () => {
  const buildModal = (inputValue: string): ReadableDocument => {
    const outerWrapper = {
      textContent: 'Amount to add ₹91,665.00 Estimated GST included Visa •••• 4242 Credit or debit card Paytm UPI Net Banking',
      getAttribute: () => null,
      matches: () => false,
      querySelector: () => null,
      querySelectorAll: () => []
    } as unknown as ReadableElement;
    const amountFieldWrap = {
      textContent: 'Amount to add ₹',
      parentElement: outerWrapper,
      getAttribute: () => null,
      matches: () => false,
      querySelector: () => null,
      querySelectorAll: () => []
    } as unknown as ReadableElement;
    const amountInput = {
      tagName: 'INPUT',
      type: 'text',
      value: inputValue,
      textContent: '',
      parentElement: amountFieldWrap,
      getAttribute: (name: string) => (name === 'type' ? 'text' : null),
      matches: () => false,
      querySelector: () => null,
      querySelectorAll: () => []
    } as unknown as ReadableElement;
    const dialog = {
      textContent: 'Add funds Amount to add ₹91,665.00 Visa •••• 4242 Paytm UPI Net Banking Next',
      getAttribute: () => null,
      matches: () => false,
      querySelector: () => null,
      querySelectorAll: (sel: string) => (sel === 'input' ? [amountInput] : [])
    } as unknown as ReadableElement;
    return {
      querySelector: () => null,
      querySelectorAll: (sel: string) => sel.includes('[role="dialog"]') ? [dialog] : []
    };
  };

  // 1. When operator clears the default 91,665 input, amount must be undefined (never fall back to static ₹91,665.00).
  const cleared = evaluateDetection('https://adsmanager.facebook.com/billing_hub?act=123456789012345', buildModal(''));
  assert.ok(cleared);
  assert.equal(cleared.amountMinor, undefined);
  assert.equal(cleared.signalNames.includes('amount-input'), true);
  assert.equal(cleared.paymentMethod, 'Credit / Debit Card');
  assert.equal(cleared.cardLast4, '4242');
  assert.equal(cleared.qrVisible, false);

  // 2. When operator types manual amount 250, extension reads ₹250.00 (25000 minor) and classifies as Card (never UPI QR).
  const typed = evaluateDetection('https://adsmanager.facebook.com/billing_hub?act=123456789012345', buildModal('250'));
  assert.ok(typed);
  assert.equal(typed.amountMinor, '25000');
  assert.equal(typed.amountText, '₹250.00');
  assert.equal(typed.paymentMethod, 'Credit / Debit Card');
  assert.equal(typed.cardLast4, '4242');
  assert.equal(typed.qrVisible, false);
  assert.equal(isDetectionEvidence(typed), true);
});

test('isActiveAmountInput returns true only for the amount input inside the payment dialog', () => {
  const amountLabelWrap = {
    textContent: 'Amount to add ₹',
    parentElement: null,
    getAttribute: () => null,
    matches: () => false,
    querySelector: () => null,
    querySelectorAll: () => []
  } as unknown as ReadableElement;
  const amountInput = {
    tagName: 'INPUT',
    type: 'text',
    parentElement: amountLabelWrap,
    getAttribute: (name: string) => (name === 'type' ? 'text' : null),
    matches: () => false,
    querySelector: () => null,
    querySelectorAll: () => []
  } as unknown as ReadableElement;
  const cardInput = {
    tagName: 'INPUT',
    type: 'text',
    parentElement: null,
    getAttribute: (name: string) => (name === 'placeholder' ? 'Card number' : name === 'type' ? 'text' : null),
    matches: () => false,
    querySelector: () => null,
    querySelectorAll: () => []
  } as unknown as ReadableElement;
  const outsideInput = {
    tagName: 'INPUT',
    type: 'text',
    parentElement: null,
    getAttribute: (name: string) => (name === 'aria-label' ? 'Amount' : null),
    matches: () => false,
    querySelector: () => null,
    querySelectorAll: () => []
  } as unknown as ReadableElement;
  const dialog = {
    textContent: 'Add funds Amount to add ₹92,675.00 Credit or debit card',
    contains: (el: ReadableElement) => el === amountInput || el === cardInput,
    getAttribute: () => null,
    matches: () => false,
    querySelector: () => null,
    querySelectorAll: () => []
  } as unknown as ReadableElement;
  const doc = {
    querySelector: () => null,
    querySelectorAll: (sel: string) => (sel.includes('[role="dialog"]') ? [dialog] : [])
  } as unknown as ReadableDocument;

  assert.equal(isActiveAmountInput(doc, amountInput), true);
  assert.equal(isActiveAmountInput(doc, cardInput), false);
  assert.equal(isActiveAmountInput(doc, outsideInput), false);
});

test('UPI QR Screen 2 reads displayed ₹99.00 instead of stale Screen 1 default <input>', () => {
  const amountFieldWrap = {
    textContent: 'Amount to add ₹',
    parentElement: null,
    getAttribute: () => null,
    matches: () => false,
    querySelector: () => null,
    querySelectorAll: () => []
  } as unknown as ReadableElement;
  const staleInput = {
    tagName: 'INPUT',
    type: 'text',
    value: '93,945.00',
    textContent: '',
    parentElement: amountFieldWrap,
    getAttribute: (name: string) => (name === 'type' ? 'text' : null),
    matches: () => false,
    querySelector: () => null,
    querySelectorAll: () => []
  } as unknown as ReadableElement;
  const qrCanvas = {
    tagName: 'CANVAS',
    textContent: '',
    getAttribute: () => null,
    matches: () => false,
    querySelector: () => null,
    querySelectorAll: () => []
  } as unknown as ReadableElement;
  const amountHeading = {
    tagName: 'DIV',
    textContent: '₹99.00',
    getAttribute: () => null,
    matches: () => false,
    querySelector: () => null,
    querySelectorAll: () => []
  } as unknown as ReadableElement;
  const qrDialog = {
    textContent: 'Complete payment ₹99.00 Shwet Chourey (9891300914332393)',
    getAttribute: () => null,
    matches: () => false,
    querySelector: (sel: string) => (sel.includes('canvas') ? qrCanvas : null),
    querySelectorAll: (sel: string) => {
      if (sel === 'input') return [staleInput];
      if (sel.includes('canvas')) return [qrCanvas];
      if (sel.includes('h1')) return [amountHeading];
      return [];
    }
  } as unknown as ReadableElement;
  const doc = {
    querySelector: () => null,
    querySelectorAll: (sel: string) => (sel.includes('[role="dialog"]') ? [qrDialog] : [])
  } as unknown as ReadableDocument;

  const detected = evaluateDetection('https://adsmanager.facebook.com/billing_hub?act=9891300914332393', doc);
  assert.ok(detected);
  assert.equal(detected.qrVisible, true);
  assert.equal(detected.amountMinor, '9900');
  assert.equal(detected.amountText, '₹99.00');
  assert.equal(detected.paymentMethod, 'UPI');
});

test('UPI QR Screen 2 ignores hidden or earlier Screen 1 ₹93,945.00 text and reads ₹99.00', () => {
  const hiddenScreen1Amt = {
    tagName: 'SPAN',
    textContent: '₹93,945.00',
    checkVisibility: () => false,
    getAttribute: () => null,
    matches: () => false,
    querySelector: () => null,
    querySelectorAll: () => []
  } as unknown as ReadableElement;
  const earlierWrapperAmt = {
    tagName: 'DIV',
    textContent: 'Previous ₹93,945.00',
    checkVisibility: () => true,
    getAttribute: () => null,
    matches: () => false,
    querySelector: () => null,
    querySelectorAll: () => []
  } as unknown as ReadableElement;
  const qrAmountHeading = {
    tagName: 'DIV',
    textContent: '₹99.00',
    checkVisibility: () => true,
    getAttribute: () => null,
    matches: () => false,
    querySelector: () => null,
    querySelectorAll: () => []
  } as unknown as ReadableElement;
  const qrCanvas = {
    tagName: 'CANVAS',
    textContent: '',
    checkVisibility: () => true,
    getAttribute: () => null,
    matches: () => false,
    querySelector: () => null,
    querySelectorAll: () => []
  } as unknown as ReadableElement;
  const qrDialog = {
    textContent: 'Complete payment ₹99.00 Shwet Chourey (9891300914332393)',
    checkVisibility: () => true,
    getAttribute: () => null,
    matches: () => false,
    querySelector: (sel: string) => (sel.includes('canvas') ? qrCanvas : null),
    querySelectorAll: (sel: string) => {
      if (sel.includes('canvas')) return [qrCanvas];
      if (sel.includes('h1')) return [hiddenScreen1Amt, earlierWrapperAmt, qrAmountHeading];
      return [];
    }
  } as unknown as ReadableElement;
  const doc = {
    querySelector: () => null,
    querySelectorAll: (sel: string) => (sel.includes('[role="dialog"]') ? [qrDialog] : [])
  } as unknown as ReadableDocument;

  const detected = evaluateDetection('https://adsmanager.facebook.com/billing_hub?act=9891300914332393', doc);
  assert.ok(detected);
  assert.equal(detected.amountMinor, '9900');
  assert.equal(detected.amountText, '₹99.00');
});
