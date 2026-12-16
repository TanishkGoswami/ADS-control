import { ApiError, ExtensionApi, type DeviceSession, type FundingAccount, type FundingOwners, type FundingSource } from './api.ts';
import { isApprovedBillingUrl, normalizeMetaAccountId } from './detector/url.ts';
import { isDetectionEvidence } from './detector/evaluate.ts';
import type { DetectionEvidence } from './detector/types.ts';
import { DurableEventQueue, type QueueEnvelope } from './queue.ts';

const API_BASE = (import.meta.env.VITE_EXTENSION_API_BASE || 'https://adscontrol.metabulluniverse.si/api/v1').replace(/\/+$/, '');
const HEARTBEAT_ALARM = 'ads-control-heartbeat';
const RETRY_ALARM = 'ads-control-event-retry';
const storage = { get: (key: string) => chrome.storage.local.get(key), set: (value: Record<string, unknown>) => chrome.storage.local.set(value) };
async function getManagedSession(): Promise<DeviceSession | undefined> {
  try {
    const managed = await chrome.storage.managed?.get(['deviceToken', 'deviceId', 'organizationId', 'expiresAt']);
    if (!managed || typeof managed.deviceToken !== 'string' || !managed.deviceToken.trim()) return undefined;
    const token = managed.deviceToken.trim();
    const deviceId = typeof managed.deviceId === 'string' && managed.deviceId.trim() ? managed.deviceId.trim() : 'managed-policy';
    const organizationId = typeof managed.organizationId === 'string' ? managed.organizationId.trim() : '';
    const expiresAt = typeof managed.expiresAt === 'string' && !Number.isNaN(Date.parse(managed.expiresAt))
      ? managed.expiresAt
      : new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
    return { token, deviceId, organizationId, expiresAt };
  } catch {
    return undefined;
  }
}
async function getSessionWithSource(): Promise<{ session: DeviceSession; managed: boolean } | undefined> {
  const local = (await chrome.storage.local.get('deviceSession')).deviceSession as DeviceSession | undefined;
  if (local?.token) return { session: local, managed: false };
  const managed = await getManagedSession();
  return managed ? { session: managed, managed: true } : undefined;
}
const getSession = async (): Promise<DeviceSession | undefined> => (await getSessionWithSource())?.session;
const api = new ExtensionApi(API_BASE, getSession);
const queue = new DurableEventQueue(storage);

function approved(raw: string) {
  return isApprovedBillingUrl(raw);
}

const ACCOUNTS_CACHE_TTL_MS = 5 * 60_000;
const ACCOUNTS_STORAGE_KEY = 'cache:fundingAccounts';
const OWNERS_STORAGE_KEY = 'cache:fundingOwners';
let cachedAccounts: { value: FundingAccount[]; expiresAt: number; token: string } | null = null;
let inFlightAccounts: Promise<FundingAccount[]> | null = null;
let cachedOwners: { value: FundingOwners; expiresAt: number; token: string } | null = null;
let inFlightOwners: Promise<FundingOwners> | null = null;

function clearApiCache() {
  cachedAccounts = null;
  inFlightAccounts = null;
  cachedOwners = null;
  inFlightOwners = null;
  void chrome.storage.session.remove([ACCOUNTS_STORAGE_KEY, OWNERS_STORAGE_KEY]).catch(() => undefined);
}

async function readStoredAccounts(token: string): Promise<FundingAccount[] | null> {
  if (cachedAccounts && cachedAccounts.token === token && cachedAccounts.expiresAt > Date.now()) {
    return cachedAccounts.value;
  }
  const stored = await chrome.storage.session.get(ACCOUNTS_STORAGE_KEY).catch(() => ({})) as Record<string, any>;
  const entry = stored[ACCOUNTS_STORAGE_KEY];
  if (entry && entry.token === token && entry.expiresAt > Date.now() && Array.isArray(entry.value)) {
    cachedAccounts = entry;
    return entry.value;
  }
  return null;
}

async function readStoredOwners(token: string): Promise<FundingOwners | null> {
  if (cachedOwners && cachedOwners.token === token && cachedOwners.expiresAt > Date.now()) {
    return cachedOwners.value;
  }
  const stored = await chrome.storage.session.get(OWNERS_STORAGE_KEY).catch(() => ({})) as Record<string, any>;
  const entry = stored[OWNERS_STORAGE_KEY];
  if (entry && entry.token === token && entry.expiresAt > Date.now() && entry.value?.agency) {
    cachedOwners = entry;
    return entry.value;
  }
  return null;
}

async function getCachedAccounts(token: string): Promise<FundingAccount[]> {
  const hit = await readStoredAccounts(token);
  if (hit) return hit;
  if (!inFlightAccounts) {
    inFlightAccounts = api.request<FundingAccount[]>('/meta-funding/accounts')
      .then((accounts) => {
        const entry = { value: accounts, expiresAt: Date.now() + ACCOUNTS_CACHE_TTL_MS, token };
        cachedAccounts = entry;
        void chrome.storage.session.set({ [ACCOUNTS_STORAGE_KEY]: entry }).catch(() => undefined);
        return accounts;
      })
      .finally(() => {
        inFlightAccounts = null;
      });
  }
  return inFlightAccounts;
}

async function getCachedOwners(token: string, fallback: FundingOwners): Promise<FundingOwners> {
  const hit = await readStoredOwners(token);
  if (hit) return hit;
  if (!inFlightOwners) {
    inFlightOwners = api.request<FundingOwners>('/meta-funding/owners')
      .then((owners) => {
        const entry = { value: owners, expiresAt: Date.now() + ACCOUNTS_CACHE_TTL_MS, token };
        cachedOwners = entry;
        void chrome.storage.session.set({ [OWNERS_STORAGE_KEY]: entry }).catch(() => undefined);
        return owners;
      })
      .catch(() => fallback)
      .finally(() => {
        inFlightOwners = null;
      });
  }
  return inFlightOwners;
}

async function prewarmContext() {
  const session = await getSession();
  if (!session) return { warmed: false };
  const defaultOwners: FundingOwners = { agency: { id: session.organizationId, name: 'Agency Pool' }, clients: [], vendors: [] };
  await Promise.all([
    getCachedAccounts(session.token).catch(() => []),
    getCachedOwners(session.token, defaultOwners).catch(() => defaultOwners)
  ]);
  return { warmed: true };
}

async function fastContext(evidence: DetectionEvidence) {
  const session = await getSession();
  if (!session) return { paired: false, fast: true };
  const [accounts, owners] = await Promise.all([
    readStoredAccounts(session.token),
    readStoredOwners(session.token)
  ]);
  if (!accounts) return { paired: true, fast: false, loading: true };
  const rawMetaId = evidence?.visibleAccountId || evidence?.urlAccountId;
  const normMetaId = normalizeMetaAccountId(rawMetaId) || '';
  const matches = accounts.filter((a) => {
    const aNorm = normalizeMetaAccountId(a.metaAdAccountId) || '';
    return Boolean(normMetaId && aNorm === normMetaId);
  });
  const exactAccountId = matches.length === 1 && !evidence.blocked ? matches[0].id : undefined;
  const defaultOwners: FundingOwners = { agency: { id: session.organizationId, name: 'Agency Pool' }, clients: [], vendors: [] };
  return {
    paired: true,
    fast: true,
    accounts: exactAccountId ? matches : [],
    lots: [],
    requests: [],
    owners: owners || defaultOwners,
    exactAccountId
  };
}

async function claim(code: string, deviceName: string) {
  clearApiCache();
  const session = await api.request<DeviceSession>('/auth/extension/claim', {
    method: 'POST',
    body: JSON.stringify({ code: code.trim(), deviceName: deviceName.trim(), extensionVersion: chrome.runtime.getManifest().version })
  }, false);
  await chrome.storage.local.set({ deviceSession: session });
  void injectExistingMetaTabs().catch(() => undefined);
  return { paired: true, deviceId: session.deviceId, expiresAt: session.expiresAt };
}

async function heartbeat() {
  const resolved = await getSessionWithSource();
  if (!resolved) throw new ApiError(401, 'Pair this browser first.');
  const { session, managed } = resolved;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 3500);
  try {
    const result = await api.request<{ deviceId: string; status: string; lastSeenAt: string; expiresAt: string }>('/auth/extension/heartbeat', {
      method: 'POST',
      body: JSON.stringify({ extensionVersion: chrome.runtime.getManifest().version }),
      signal: controller.signal
    });
    if ((await getSession())?.token === session.token) {
      // Never copy a managed IT policy token into chrome.storage.local so policy token rotations always take effect immediately.
      if (managed) {
        await chrome.storage.local.set({ lastHeartbeatAt: result.lastSeenAt });
      } else {
        await chrome.storage.local.set({ deviceSession: { ...session, expiresAt: result.expiresAt }, lastHeartbeatAt: result.lastSeenAt });
      }
      void drain().catch(() => undefined);
    }
    return result;
  } finally {
    clearTimeout(timeoutId);
  }
}

async function pairingStatus() {
  const session = await getSession();
  if (!session) return { paired: false, status: 'NOT_PAIRED' };
  if (new Date(session.expiresAt).getTime() <= Date.now()) {
    await chrome.storage.local.remove(['deviceSession', 'lastHeartbeatAt']);
    return { paired: false, status: 'EXPIRED', error: 'Device session expired. Pair this browser again.' };
  }
  try {
    const result = await heartbeat();
    return { paired: true, status: 'CONNECTED', online: true, deviceId: session.deviceId, expiresAt: result.expiresAt };
  } catch (error: any) {
    if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
      if ((await getSession())?.token === session.token) await chrome.storage.local.remove(['deviceSession', 'lastHeartbeatAt']);
      return { paired: false, status: 'EXPIRED', error: 'Device session expired or was revoked. Pair again.' };
    }
    return { paired: true, status: 'OFFLINE', online: false, deviceId: session.deviceId, expiresAt: session.expiresAt, error: 'ADS Control API is temporarily unreachable.' };
  }
}

async function disconnect() {
  clearApiCache();
  const resolved = await getSessionWithSource();
  // Only revoke per-profile local tokens; never let one profile revoke a shared IT-managed policy token.
  if (resolved && !resolved.managed) {
    try {
      await api.request(`/auth/extension/devices/${resolved.session.deviceId}`, { method: 'DELETE' });
    } catch (error) {
      if (!(error instanceof ApiError && error.status === 401)) throw error;
    }
  }
  await chrome.storage.local.remove(['deviceSession', 'lastHeartbeatAt']);
  await chrome.storage.session.clear();
  await queue.clear();
  return resolved?.managed
    ? { paired: true, status: 'CONNECTED', managed: true }
    : { paired: false, status: 'DISCONNECTED' };
}

async function context(evidence: DetectionEvidence) {
  const session = await getSession();
  if (!session) return { paired: false };
  try {
    const accounts = await getCachedAccounts(session.token);

    const rawMetaId = evidence?.visibleAccountId || evidence?.urlAccountId;
    const normMetaId = normalizeMetaAccountId(rawMetaId) || '';

    const matches = accounts.filter((a) => {
      const aNorm = normalizeMetaAccountId(a.metaAdAccountId) || '';
      return Boolean(normMetaId && aNorm === normMetaId);
    });

    const exactAccountId = matches.length === 1 && !evidence.blocked ? matches[0].id : undefined;
    const defaultOwners: FundingOwners = { agency: { id: session.organizationId, name: 'Agency Pool' }, clients: [], vendors: [] };
    const safeList = <T,>(promise: Promise<T[]>): Promise<T[]> => promise.catch((err) => {
      if (err instanceof ApiError && err.status === 401) throw err;
      return [];
    });
    const [lots, requests, owners] = exactAccountId
      ? await Promise.all([
          safeList(api.request<FundingSource[]>(`/meta-funding/eligibility?accountId=${encodeURIComponent(exactAccountId)}`)),
          safeList(api.request<FundingSource[]>('/meta-funding/requests')),
          getCachedOwners(session.token, defaultOwners)
        ])
      : [[], [], defaultOwners];

    const eligibleLots = new Map(lots.map((lot) => [lot.id, lot]));
    return {
      paired: true,
      accounts: exactAccountId ? matches : [],
      lots,
      owners,
      requests: requests.filter((request) =>
        ['APPROVED', 'READY'].includes(request.status)
        && (!request.targetAdAccountId || request.targetAdAccountId === exactAccountId)
        && request.fundLotId && eligibleLots.has(request.fundLotId)
        && BigInt(eligibleLots.get(request.fundLotId)?.availableAmountMinor ?? '0') >= BigInt(request.amountMinor ?? '0')
      ),
      exactAccountId
    };
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      clearApiCache();
      if ((await getSession())?.token === session.token) await chrome.storage.local.remove('deviceSession');
      return { paired: false, error: error.message };
    }
    return { paired: true, error: error instanceof Error ? error.message : 'Context fetch failed' };
  }
}

function canonicalPaymentMethod(evidence: DetectionEvidence): 'UPI_QR' | 'UPI_ID' | 'CREDIT_CARD' | 'DEBIT_CARD' | 'CARD' | 'NET_BANKING' | undefined {
  const raw = (evidence.paymentMethod || '').toLowerCase();
  if (evidence.qrVisible) return 'UPI_QR';
  if (evidence.cardLast4) {
    if (raw.includes('credit card')) return 'CREDIT_CARD';
    if (raw.includes('debit card')) return 'DEBIT_CARD';
    return 'CARD';
  }
  if (raw.includes('qr')) return 'UPI_QR';
  if (raw.includes('credit card')) return 'CREDIT_CARD';
  if (raw.includes('debit card')) return 'DEBIT_CARD';
  if (raw.includes('card') || raw.includes('visa') || raw.includes('mastercard') || raw.includes('rupay')) return 'CARD';
  if (raw.includes('net banking') || raw.includes('netbanking')) return 'NET_BANKING';
  if (raw.includes('upi')) return 'UPI_ID';
  return undefined;
}

async function mapPayment(message: any) {
  const e = message.evidence as DetectionEvidence;
  if (e.blocked || (e.urlAccountId && e.visibleAccountId && e.urlAccountId !== e.visibleAccountId)) {
    throw new Error('Account mismatch must be resolved before mapping');
  }
  const mappable = e.dialogState === 'qr-active' || e.dialogState === 'payment-active';
  if (!mappable || !e.amountMinor || e.currencyCode !== 'INR' || !(e.visibleAccountId || e.urlAccountId)) {
    throw new Error('An active payment dialog with an INR amount and account ID is required.');
  }
  if (!['FUNDING_REQUEST', 'FUND_LOT', 'DIRECT_CAPTURE'].includes(message.sourceType)) {
    throw new Error('Select a valid funding source.');
  }
  if (message.sourceType !== 'DIRECT_CAPTURE' && typeof message.sourceId !== 'string') {
    throw new Error('Select a valid funding source.');
  }
  const device = await getSession();
  if (!device) throw new Error('Pair this browser first.');
  if (typeof message.attemptId !== 'string' || !/^[0-9a-f-]{36}$/.test(message.attemptId)) {
    throw new Error('Refresh the Meta tab before mapping funds.');
  }
  const paymentMethod = canonicalPaymentMethod(e);
  const otpVerificationState = paymentMethod && ['CREDIT_CARD', 'DEBIT_CARD', 'CARD', 'NET_BANKING'].includes(paymentMethod)
    ? 'AWAITING_OTP'
    : 'NOT_REQUIRED';
  const compact = (value: string) => value.replace(/-/g, '');
  const sourceKey = message.sourceType === 'DIRECT_CAPTURE'
    ? `d:${(message.ownerType || 'AGENCY').slice(0, 1)}:${compact(String(message.ownerId || device.organizationId))}`
    : compact(String(message.sourceId));
  const idempotencyKey = `map:${compact(message.attemptId)}:${e.snapshotHash}:${compact(String(message.selectedAdAccountId))}:${sourceKey}`.slice(0, 128);
  const body = {
    idempotencyKey,
    detectedMetaAccountId: e.urlAccountId,
    visibleMetaAccountId: e.visibleAccountId,
    selectedAdAccountId: message.selectedAdAccountId,
    detectedAmountMinor: e.amountMinor,
    selectedAmountMinor: e.amountMinor,
    currencyCode: 'INR',
    detectorVersion: e.detectorVersion,
    fundingSourceType: message.sourceType,
    ...(paymentMethod ? { paymentMethod } : {}),
    ...(e.cardLast4 ? { cardLast4: e.cardLast4 } : {}),
    ...(e.paymentInstrumentLabel ? { paymentInstrumentLabel: e.paymentInstrumentLabel } : {}),
    otpVerificationState,
    ...(message.sourceType === 'FUNDING_REQUEST'
      ? { fundingRequestId: message.sourceId }
      : message.sourceType === 'FUND_LOT'
        ? { fundLotId: message.sourceId }
        : {
            ownerType: message.ownerType || 'AGENCY',
            ...(message.ownerType && message.ownerType !== 'AGENCY' && message.ownerId ? { ownerId: message.ownerId } : {})
          })
  };
  const session = await api.request<any>('/meta-funding/sessions/map', { method: 'POST', body: JSON.stringify(body) });
  const metaAccountId = e.visibleAccountId || e.urlAccountId || '';
  const activeRecord = {
    id: session.id,
    expiresAt: session.expiresAt,
    deviceId: device.deviceId,
    metaAccountId,
    paymentMethod,
    cardLast4: e.cardLast4,
    paymentInstrumentLabel: e.paymentInstrumentLabel
  };
  await chrome.storage.session.set({
    [`activeSession:${message.tabId}`]: activeRecord,
    ...(metaAccountId ? { [`activeAccountSession:${metaAccountId}`]: activeRecord } : {})
  });
  await clearStagedCardDraft(message.tabId, metaAccountId);
  return session;
}

interface ActiveSessionRecord {
  id: string;
  expiresAt: string;
  metaAccountId: string;
  deviceId: string;
  paymentMethod?: string;
  cardLast4?: string;
  paymentInstrumentLabel?: string;
}

interface StagedCardDraft {
  attemptId: string;
  deviceId: string;
  metaAccountId: string;
  evidence: DetectionEvidence;
  expiresAt: string;
}

const STAGED_CARD_TTL_MS = 30 * 60 * 1000;

async function clearStagedCardDraft(tabId: number, metaAccountId?: string) {
  const keys = [`stagedCard:${tabId}`, ...(metaAccountId ? [`stagedCardAccount:${metaAccountId}`] : [])];
  await chrome.storage.session.remove(keys);
}

async function stageCardDraft(message: any, tabId: number) {
  const e = message.evidence as DetectionEvidence;
  if (e.dialogState !== 'payment-active' || e.blocked || !e.amountMinor || e.currencyCode !== 'INR') {
    return { staged: false };
  }
  const metaAccountId = normalizeMetaAccountId(e.visibleAccountId || e.urlAccountId);
  const device = await getSession();
  if (!metaAccountId || !device || typeof message.attemptId !== 'string' || !/^[0-9a-f-]{36}$/.test(message.attemptId)) {
    return { staged: false };
  }
  const draft: StagedCardDraft = {
    attemptId: message.attemptId,
    deviceId: device.deviceId,
    metaAccountId,
    evidence: e,
    expiresAt: new Date(Date.now() + STAGED_CARD_TTL_MS).toISOString()
  };
  await chrome.storage.session.set({
    [`stagedCard:${tabId}`]: draft,
    [`stagedCardAccount:${metaAccountId}`]: draft
  });
  return { staged: true };
}

async function resolveStagedCardDraft(tabId: number, metaAccountId?: string) {
  const tabKey = `stagedCard:${tabId}`;
  const accKey = metaAccountId ? `stagedCardAccount:${metaAccountId}` : undefined;
  const stored = await chrome.storage.session.get(accKey ? [tabKey, accKey] : [tabKey]);
  const draft = (stored[tabKey] || (accKey ? stored[accKey] : undefined)) as StagedCardDraft | undefined;
  return { draft, tabKey, accKey };
}

async function materializeStagedCardSession(tabId: number, outcomeEvidence: DetectionEvidence, metaAccountId?: string): Promise<ActiveSessionRecord | undefined> {
  const { draft } = await resolveStagedCardDraft(tabId, metaAccountId);
  const device = await getSession();
  if (!draft || !device || draft.deviceId !== device.deviceId || Date.parse(draft.expiresAt) <= Date.now()) {
    return undefined;
  }
  const canonicalId = normalizeMetaAccountId(metaAccountId || draft.metaAccountId);
  if (!canonicalId || canonicalId !== draft.metaAccountId) return undefined;

  const accounts = await getCachedAccounts(device.token);
  const matches = accounts.filter((a) => normalizeMetaAccountId(a.metaAdAccountId) === canonicalId);
  if (matches.length !== 1) return undefined;

  const selectedAdAccountId = matches[0].id;
  const amountMinor = outcomeEvidence.amountMinor || draft.evidence.amountMinor;
  if (!amountMinor) return undefined;

  const cardLast4 = outcomeEvidence.cardLast4 || draft.evidence.cardLast4;
  const paymentInstrumentLabel = outcomeEvidence.paymentInstrumentLabel || draft.evidence.paymentInstrumentLabel;
  const rawMethod = canonicalPaymentMethod(outcomeEvidence) || canonicalPaymentMethod(draft.evidence) || 'CARD';
  const paymentMethod = cardLast4 && rawMethod === 'UPI_QR' ? 'CARD' : rawMethod;
  const compact = (value: string) => value.replace(/-/g, '');
  const idempotencyKey = `auto:${compact(draft.attemptId)}:${compact(selectedAdAccountId)}:d:A:${compact(device.organizationId)}`.slice(0, 128);

  const session = await api.request<any>('/meta-funding/sessions/map', {
    method: 'POST',
    body: JSON.stringify({
      idempotencyKey,
      detectedMetaAccountId: draft.evidence.urlAccountId || outcomeEvidence.urlAccountId,
      visibleMetaAccountId: draft.evidence.visibleAccountId || outcomeEvidence.visibleAccountId,
      selectedAdAccountId,
      detectedAmountMinor: amountMinor,
      selectedAmountMinor: amountMinor,
      currencyCode: 'INR',
      detectorVersion: outcomeEvidence.detectorVersion || draft.evidence.detectorVersion,
      fundingSourceType: 'DIRECT_CAPTURE',
      ownerType: 'AGENCY',
      paymentMethod,
      ...(cardLast4 ? { cardLast4 } : {}),
      ...(paymentInstrumentLabel ? { paymentInstrumentLabel } : {}),
      otpVerificationState: 'AWAITING_OTP'
    })
  });

  const activeRecord: ActiveSessionRecord = {
    id: session.id,
    expiresAt: session.expiresAt,
    deviceId: device.deviceId,
    metaAccountId: canonicalId,
    paymentMethod,
    cardLast4,
    paymentInstrumentLabel
  };
  await chrome.storage.session.set({
    [`activeSession:${tabId}`]: activeRecord,
    [`activeAccountSession:${canonicalId}`]: activeRecord
  });
  await clearStagedCardDraft(tabId, canonicalId);
  return activeRecord;
}

async function resolveActiveSession(tabId: number, metaAccountId?: string) {
  const tabKey = `activeSession:${tabId}`;
  const accKey = metaAccountId ? `activeAccountSession:${metaAccountId}` : undefined;
  const keys = accKey ? [tabKey, accKey] : [tabKey];
  const stored = await chrome.storage.session.get(keys);
  const active = (stored[tabKey] || (accKey ? stored[accKey] : undefined)) as ActiveSessionRecord | undefined;
  return { active, tabKey, accKey };
}

async function observeOtpState(message: any, tabId: number) {
  const evidence = message.evidence as DetectionEvidence;
  const accountId = normalizeMetaAccountId(evidence.visibleAccountId || evidence.urlAccountId);
  let { active, tabKey, accKey } = await resolveActiveSession(tabId, accountId);
  if (!active && !evidence.blocked) {
    active = await materializeStagedCardSession(tabId, evidence, accountId);
    if (active) accKey = `activeAccountSession:${active.metaAccountId}`;
  }
  if (!active || !evidence.otpState || !['AWAITING_OTP', 'FAILED'].includes(evidence.otpState) || evidence.blocked ||
      (accountId && accountId !== active.metaAccountId) || Date.parse(active.expiresAt) <= Date.now() ||
      (await getSession())?.deviceId !== active.deviceId) {
    return { accepted: false };
  }
  const paymentMethod = canonicalPaymentMethod(evidence) || active.paymentMethod;
  const idempotencyKey = `otp:${active.id}:${evidence.otpState}`;
  await api.request(`/meta-funding/sessions/${active.id}/observe-otp`, {
    method: 'POST',
    body: JSON.stringify({
      idempotencyKey,
      otpVerificationState: evidence.otpState,
      ...(paymentMethod ? { paymentMethod } : {}),
      ...(evidence.cardLast4 || active.cardLast4 ? { cardLast4: evidence.cardLast4 || active.cardLast4 } : {}),
      ...(evidence.paymentInstrumentLabel || active.paymentInstrumentLabel ? { paymentInstrumentLabel: evidence.paymentInstrumentLabel || active.paymentInstrumentLabel } : {}),
      detectorVersion: evidence.detectorVersion
    })
  });
  if (evidence.otpState === 'FAILED') {
    await chrome.storage.session.remove(accKey ? [tabKey, accKey] : [tabKey]);
    await clearStagedCardDraft(tabId, accountId || active.metaAccountId);
  }
  return { accepted: true, released: evidence.otpState === 'FAILED' };
}

async function closeTerminalSession(message: any, tabId: number) {
  const evidence = message.evidence as DetectionEvidence;
  const accountId = normalizeMetaAccountId(evidence.visibleAccountId || evidence.urlAccountId);
  let { active, tabKey, accKey } = await resolveActiveSession(tabId, accountId);
  if (!active && evidence.dialogState === 'failure' && !evidence.blocked) {
    active = await materializeStagedCardSession(tabId, evidence, accountId);
    if (active) accKey = `activeAccountSession:${active.metaAccountId}`;
  }
  if (!active || !['failure', 'expired'].includes(evidence.dialogState) || evidence.blocked ||
      (accountId && accountId !== active.metaAccountId) || (await getSession())?.deviceId !== active.deviceId) {
    await clearStagedCardDraft(tabId, accountId);
    return { accepted: false };
  }
  const action = evidence.dialogState === 'expired' ? 'expire' : 'cancel';
  await api.request(`/meta-funding/sessions/${active.id}/${action}`, { method: 'POST' });
  await chrome.storage.session.remove(accKey ? [tabKey, accKey] : [tabKey]);
  await clearStagedCardDraft(tabId, accountId || active.metaAccountId);
  return { accepted: true, released: true };
}

async function observe(message: any, tabId: number) {
  const evidence = message.evidence as DetectionEvidence;
  const accountId = normalizeMetaAccountId(evidence.visibleAccountId || evidence.urlAccountId);
  let { active, tabKey, accKey } = await resolveActiveSession(tabId, accountId);
  if (!active && evidence.successVisible && !evidence.blocked) {
    active = await materializeStagedCardSession(tabId, evidence, accountId);
    if (active) accKey = `activeAccountSession:${active.metaAccountId}`;
  }
  const effectiveAccountId = accountId || active?.metaAccountId;
  if (!active || !evidence.successVisible || evidence.blocked || effectiveAccountId !== active.metaAccountId ||
      Date.parse(active.expiresAt) <= Date.now() || (await getSession())?.deviceId !== active.deviceId) {
    return { accepted: false };
  }
  const paymentMethod = canonicalPaymentMethod(evidence) || active.paymentMethod;
  const otpVerificationState = evidence.otpState || (paymentMethod && ['CREDIT_CARD', 'DEBIT_CARD', 'CARD', 'NET_BANKING'].includes(paymentMethod) ? 'VERIFIED' : 'NOT_REQUIRED');
  const id = `observe:${active.id}`;
  await queue.enqueue({
    id,
    sessionId: active.id,
    idempotencyKey: id,
    payload: {
      observedAmountMinor: message.evidence.amountMinor,
      visibleMetaAccountId: effectiveAccountId,
      detectorVersion: message.evidence.detectorVersion,
      ...(paymentMethod ? { paymentMethod } : {}),
      ...(evidence.cardLast4 || active.cardLast4 ? { cardLast4: evidence.cardLast4 || active.cardLast4 } : {}),
      ...(evidence.paymentInstrumentLabel || active.paymentInstrumentLabel ? { paymentInstrumentLabel: evidence.paymentInstrumentLabel || active.paymentInstrumentLabel } : {}),
      otpVerificationState
    }
  });
  await chrome.storage.session.remove(accKey ? [tabKey, accKey] : [tabKey]);
  await clearStagedCardDraft(tabId, effectiveAccountId);
  void drain().catch(() => undefined);
  return { accepted: true, queued: true };
}

async function sendEvent(item: QueueEnvelope) {
  await api.request(`/meta-funding/sessions/${item.sessionId}/observe-success`, {
    method: 'POST',
    body: JSON.stringify({ idempotencyKey: item.idempotencyKey, ...item.payload })
  });
}
async function drain() {
  if (await getSession()) return queue.drain(sendEvent);
}

async function injectExistingMetaTabs() {
  const tabs = await chrome.tabs.query({
    url: [
      'https://adsmanager.facebook.com/*',
      'https://business.facebook.com/*',
      'https://www.facebook.com/ads/*',
      'https://www.facebook.com/adsmanager/*',
      'https://www.facebook.com/billing*',
      'https://adsmanager.meta.com/*',
      'https://business.meta.com/*'
    ]
  });
  await Promise.all(tabs.filter((tab) => tab.id !== undefined).map((tab) => ensureContentScript(tab.id!, tab.url)));
}

async function ensureContentScript(tabId: number, url?: string) {
  if (!url || !approved(url)) return;
  const alive = await chrome.tabs.sendMessage(tabId, { type: 'ADS_CONTROL_PING' }, { frameId: 0 }).then(() => true).catch(() => false);
  if (!alive) await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] }).catch(() => undefined);
}

async function ensureAlarms() {
  if (!(await chrome.alarms.get(HEARTBEAT_ALARM))) await chrome.alarms.create(HEARTBEAT_ALARM, { periodInMinutes: 15 });
  if (!(await chrome.alarms.get(RETRY_ALARM))) await chrome.alarms.create(RETRY_ALARM, { periodInMinutes: 1 });
}
void ensureAlarms().catch(() => undefined);
chrome.tabs.onRemoved.addListener((tabId) => { void chrome.storage.session.remove([`activeSession:${tabId}`, `stagedCard:${tabId}`]); });

chrome.runtime.onInstalled.addListener(() => {
  void drain();
  void injectExistingMetaTabs();
});
chrome.runtime.onStartup.addListener(() => {
  void drain();
  void injectExistingMetaTabs();
});
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status === 'complete' || changeInfo.url) void ensureContentScript(tabId, tab.url || changeInfo.url);
});
chrome.tabs.onActivated.addListener(({ tabId }) => {
  void chrome.tabs.get(tabId).then((tab) => ensureContentScript(tabId, tab.url)).catch(() => undefined);
});
chrome.alarms.onAlarm.addListener((a) => {
  if (a.name === HEARTBEAT_ALARM) void pairingStatus();
  if (a.name === RETRY_ALARM) void drain();
});

chrome.runtime.onMessage.addListener((m, s, reply) => {
  const tabId = s.tab?.id;
  const isPopup = s.url === chrome.runtime.getURL('popup.html');
  const isBillingTab = tabId !== undefined && s.frameId === 0 && approved(s.url || '');
  let op: Promise<unknown>;

  if (isPopup && m?.type === 'PAIR' && typeof m.code === 'string' && typeof m.deviceName === 'string') {
    op = claim(m.code, m.deviceName);
  } else if (isPopup && m?.type === 'PAIRING_STATUS') {
    op = pairingStatus();
  } else if (isPopup && m?.type === 'DISCONNECT') {
    op = disconnect();
  } else if (isBillingTab && m?.type === 'PREWARM_CONTEXT') {
    op = prewarmContext();
  } else if (isBillingTab && isDetectionEvidence(m?.evidence) && m.evidence.pageUrl === (s.tab?.url || s.url)) {
    if (m.type === 'GET_FAST_CONTEXT') op = fastContext(m.evidence);
    else if (m.type === 'GET_CONTEXT') op = context(m.evidence);
    else if (m.type === 'STAGE_CARD_DRAFT') op = stageCardDraft(m, tabId);
    else if (m.type === 'CLEAR_CARD_DRAFT') op = clearStagedCardDraft(tabId, normalizeMetaAccountId(m.evidence.visibleAccountId || m.evidence.urlAccountId)).then(() => ({ cleared: true }));
    else if (m.type === 'MAP_TOPUP') op = mapPayment({ ...m, tabId });
    else if (m.type === 'META_TOPUP_OTP_STATE') op = observeOtpState(m, tabId);
    else if (m.type === 'META_TOPUP_TERMINAL') op = closeTerminalSession(m, tabId);
    else if (m.type === 'META_TOPUP_DETECTION') op = observe(m, tabId);
    else op = Promise.reject(new Error('Unsupported message'));
  } else {
    op = Promise.reject(new Error('Request is unavailable on this page'));
  }

  op.then(reply).catch((error) => reply({ error: error instanceof Error ? error.message : 'Request failed' }));
  return true;
});
