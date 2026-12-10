import type { DetectionEvidence } from '../detector/types.ts';

interface Account {
  id: string;
  name: string;
  internalAlias?: string;
  metaAdAccountId: string;
}

interface AssistantContext {
  paired: boolean;
  exactAccountId?: string;
  accounts?: Account[];
  lots?: Array<{ id: string; availableAmountMinor: string; status: string }>;
  requests?: Array<{ id: string; referenceCode: string; purpose: string; amountMinor: string; targetAdAccountId?: string }>;
  owners?: {
    agency: { id: string; name: string };
    clients: Array<{ id: string; name: string }>;
    vendors: Array<{ id: string; name: string }>;
  };
  loading?: boolean;
  error?: string;
}

type Send = (message: Record<string, unknown>) => Promise<any>;

const money = (minor?: string) =>
  minor ? new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(Number(minor) / 100) : 'Amount unavailable';

const shortId = (id?: string) => (id && id.length > 4 ? `ID: ...${id.slice(-4)}` : id ? `ID: ${id}` : '');

function row(label: string, value: string, detail?: string) {
  const item = document.createElement('div');
  item.className = 'ac-row';
  const key = document.createElement('span');
  key.className = 'ac-label';
  key.textContent = label;
  const content = document.createElement('div');
  content.className = 'ac-val-wrap';
  const strong = document.createElement('strong');
  strong.className = 'ac-val';
  strong.textContent = value;
  content.append(strong);
  if (detail) {
    const small = document.createElement('span');
    small.className = 'ac-detail';
    small.textContent = detail;
    content.append(small);
  }
  item.append(key, content);
  return item;
}

function field(label: string, control: HTMLElement, help?: string) {
  const wrap = document.createElement('label');
  wrap.className = 'ac-field';
  const text = document.createElement('span');
  text.className = 'ac-field-label';
  const labelText = document.createElement('span');
  labelText.textContent = label;
  text.append(labelText);
  if (help) {
    const info = document.createElement('span');
    info.className = 'ac-info';
    info.textContent = 'i';
    info.title = help;
    info.setAttribute('aria-label', help);
    text.append(info);
  }
  wrap.append(text, control);
  return wrap;
}

function button(label: string) {
  const el = document.createElement('button');
  el.type = 'button';
  el.className = 'ac-button';
  el.textContent = label;
  return el;
}

function message(text: string, tone: 'info' | 'error' | 'success' = 'info') {
  const el = document.createElement('div');
  el.className = `ac-alert ac-alert--${tone}`;
  el.textContent = text;
  return el;
}

export function renderOverlay(
  container: HTMLElement,
  evidence: DetectionEvidence,
  context: AssistantContext,
  send: Send,
  onClose: () => void
): void {
  container.replaceChildren();

  const account = context.accounts?.find((item) => item.id === context.exactAccountId);
  const detectedName = evidence.visibleAccountName || account?.internalAlias || account?.name || 'Meta Ad Account';
  const detectedId = evidence.visibleAccountId || evidence.urlAccountId || account?.metaAdAccountId;

  // Header
  const header = document.createElement('div');
  header.className = 'ac-header';

  const brand = document.createElement('div');
  brand.className = 'ac-brand';
  brand.innerHTML = `
    <div class="ac-logo-badge">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5"/></svg>
    </div>
    <span class="ac-title">Ads Control Companion</span>
  `;

  const actions = document.createElement('div');
  actions.className = 'ac-header-actions';

  const status = document.createElement('span');
  if (evidence.blocked) {
    status.className = 'ac-badge ac-badge--danger';
    status.textContent = 'Mismatch';
  } else if (!context.paired) {
    status.className = 'ac-badge ac-badge--muted';
    status.textContent = 'Not paired';
  } else if (context.loading) {
    status.className = 'ac-badge ac-badge--muted';
    status.textContent = 'Syncing...';
  } else if (context.exactAccountId || context.accounts?.length) {
    status.className = 'ac-badge ac-badge--success';
    status.textContent = 'Connected';
  } else {
    status.className = 'ac-badge ac-badge--warn';
    status.textContent = 'Unsynced';
  }

  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'ac-close';
  close.title = 'Close assistant';
  close.setAttribute('aria-label', 'Close assistant');
  close.innerHTML = '&times;';
  close.onclick = onClose;

  actions.append(status, close);
  header.append(brand, actions);

  // Body
  const body = document.createElement('div');
  body.className = 'ac-body';

  const stateLabels: Record<string, string> = {
    'qr-active': 'UPI QR Active',
    'payment-active': 'Payment Dialog Ready',
    'awaiting-otp': 'Awaiting Bank 3DS / OTP',
    processing: 'Payment Processing',
    success: 'Payment Successful',
    failure: 'Payment Failed',
    expired: 'Session Expired',
    unknown: 'Dialog Detected'
  };
  const card = document.createElement('div');
  card.className = 'ac-card';
  card.append(
    row('Ad Account', detectedName, shortId(detectedId)),
    row('Payment Amount', evidence.amountText || (evidence.signalNames.includes('amount-input') ? 'Enter amount' : 'Not detected')),
    row('Payment Method', evidence.paymentMethod || (evidence.qrVisible ? 'UPI (Dynamic QR)' : 'Auto-detected'), evidence.paymentInstrumentLabel),
    row('Payment State', stateLabels[evidence.dialogState] || (evidence.qrVisible ? 'UPI QR Active' : 'Dialog detected'))
  );
  body.append(card);

  if (evidence.dialogState !== 'qr-active' && evidence.dialogState !== 'payment-active') {
    const state: Record<typeof evidence.dialogState, string> = {
      'awaiting-otp': 'Waiting for bank 3DS / OTP verification. Keep this tab open until Meta confirms payment.',
      processing: 'Payment processing',
      success: 'Meta reported payment success',
      failure: 'Meta reported a payment failure. Reserved funds have been released — you can retry immediately.',
      expired: 'Payment request expired. Reserved funds have been released automatically.',
      unknown: 'Waiting for an active payment dialog'
    };
    body.append(message(state[evidence.dialogState], evidence.successVisible ? 'success' : evidence.dialogState === 'failure' ? 'error' : 'info'));
  } else if (context.loading) {
    body.append(message('Loading account & funding sources...', 'info'));
  } else if (context.error) {
    body.append(message(context.error, 'error'));
  } else if (!context.paired) {
    body.append(message('Browser is not paired with ADS Control. Click the extension icon to connect.', 'error'));
  } else if (evidence.blocked) {
    body.append(message('The account in the URL and payment dialog do not match. Fund mapping is blocked for safety.', 'error'));
  } else if (!context.exactAccountId) {
    body.append(message(`${detectedName} (${shortId(detectedId)}) is not linked in ADS Control. Please sync Meta assets in dashboard.`, 'error'));
  } else if (!evidence.amountMinor || evidence.currencyCode !== 'INR') {
    body.append(message(
      evidence.signalNames.includes('amount-input')
        ? 'Enter a valid INR payment amount in Meta to track.'
        : 'Waiting for valid INR payment amount from Meta modal...',
      'info'
    ));
  } else {
    const targetAccountId = context.exactAccountId;
    const source = document.createElement('select');
    source.className = 'ac-select';

    const directGroup = document.createElement('optgroup');
    directGroup.label = 'Direct Capture (Exact Meta Amount)';
    const agencyId = context.owners?.agency?.id || 'agency';
    const agencyName = context.owners?.agency?.name || 'Agency Pool';
    directGroup.append(new Option(`${agencyName} · Direct (${money(evidence.amountMinor)})`, `DIRECT_CAPTURE:AGENCY:${agencyId}`));
    for (const client of context.owners?.clients ?? []) {
      directGroup.append(new Option(`Client: ${client.name} · Direct`, `DIRECT_CAPTURE:CLIENT:${client.id}`));
    }
    for (const vendor of context.owners?.vendors ?? []) {
      directGroup.append(new Option(`Vendor: ${vendor.name} · Direct`, `DIRECT_CAPTURE:VENDOR:${vendor.id}`));
    }
    source.append(directGroup);

    const existingGroup = document.createElement('optgroup');
    existingGroup.label = 'Approved Requests & Prepaid Lots';
    for (const request of context.requests ?? []) {
      if (request.amountMinor !== evidence.amountMinor || (request.targetAdAccountId && request.targetAdAccountId !== targetAccountId)) {
        continue;
      }
      existingGroup.append(new Option(`Request: ${request.referenceCode} · ${request.purpose} (${money(request.amountMinor)})`, `FUNDING_REQUEST:${request.id}`));
    }

    for (const lot of context.lots ?? []) {
      if (BigInt(lot.availableAmountMinor || '0') < BigInt(evidence.amountMinor)) continue;
      existingGroup.append(new Option(`Prepaid Lot: Available ${money(lot.availableAmountMinor)}`, `FUND_LOT:${lot.id}`));
    }
    if (existingGroup.children.length > 0) {
      source.append(existingGroup);
    }

    // Default to first existing approved request/lot if present, otherwise Agency Pool Direct Capture (1-click ready!)
    source.value = existingGroup.children.length > 0
      ? (existingGroup.children[0] as HTMLOptionElement).value
      : `DIRECT_CAPTURE:AGENCY:${agencyId}`;

    body.append(field(
      'Funding Source',
      source,
      'Direct Capture automatically tracks the exact Meta QR/Card amount with no pre-allocation needed. You can also choose an existing approved request or prepaid lot.'
    ));

    const buttonLabelFor = (val: string) =>
      val.startsWith('DIRECT_CAPTURE:') ? `⚡ Track Payment (${money(evidence.amountMinor)})` : '⚡ Map Approved Funds';
    const map = button(buttonLabelFor(source.value));
    map.disabled = !source.value;
    source.onchange = () => {
      map.disabled = !source.value;
      map.textContent = buttonLabelFor(source.value);
    };

    const feedback = document.createElement('div');
    feedback.className = 'ac-feedback-area';
    if (evidence.dialogState === 'payment-active') {
      feedback.append(message('Auto-capture is armed for this card payment (Agency Pool) if you proceed directly to pay, or click Track Payment above to pick a specific Client/Vendor first.', 'info'));
    }

    map.onclick = async () => {
      map.disabled = true;
      feedback.replaceChildren(message('Recording payment session in ADS Control...', 'info'));
      const parts = source.value.split(':');
      const sourceType = parts[0];
      const payload = sourceType === 'DIRECT_CAPTURE'
        ? { sourceType, ownerType: parts[1], ownerId: parts[2] }
        : { sourceType, sourceId: parts[1] };
      source.disabled = true;
      const result = await send({
        type: 'MAP_TOPUP',
        evidence,
        selectedAdAccountId: targetAccountId,
        ...payload
      }).catch((error) => ({ error: error instanceof Error ? error.message : 'Tracking failed.' }));

      if (!result?.id) {
        source.disabled = false;
        map.disabled = false;
        feedback.replaceChildren(message(result?.error || 'Tracking failed.', 'error'));
      } else {
        const nextStep = evidence.qrVisible
          ? 'Payment tracked! Proceed to scan the QR and pay in Meta.'
          : 'Payment tracked! Proceed to pay and complete bank OTP in Meta.';
        feedback.replaceChildren(message(nextStep, 'success'));
      }
    };

    body.append(map, feedback);
  }

  container.append(header, body);
}
