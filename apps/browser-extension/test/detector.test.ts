import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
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
