var __defProp = Object.defineProperty;
var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
var __publicField = (obj, key, value) => __defNormalProp(obj, typeof key !== "symbol" ? key + "" : key, value);
(function() {
  "use strict";
  class ApiError extends Error {
    constructor(status, message) {
      super(message);
      this.status = status;
    }
  }
  class ExtensionApi {
    constructor(baseUrl, getSession2) {
      this.baseUrl = baseUrl;
      this.getSession = getSession2;
    }
    async request(path, init = {}, authenticated = true) {
      const session = authenticated ? await this.getSession() : void 0;
      const response = await fetch(`${this.baseUrl}${path}`, {
        ...init,
        signal: init.signal ?? AbortSignal.timeout(2e4),
        headers: { "Content-Type": "application/json", ...session ? { Authorization: `Bearer ${session.token}` } : {}, ...init.headers }
      }).catch(() => {
        throw new Error("Could not reach the ADS Control API. Check that the local API is running on port 4000.");
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new ApiError(response.status, (Array.isArray(body.message) ? body.message.join("; ") : body.message) || `Ads Control API returned ${response.status}`);
      }
      return response.status === 204 ? void 0 : response.json();
    }
  }
  const ACCOUNT_KEYS = ["act", "account_id", "ad_account_id", "asset_id", "payment_account_id", "selected_account_id"];
  const APPROVED_HOST_SUFFIXES = ["facebook.com", "meta.com"];
  function normalizeMetaAccountId(value) {
    if (!value) return void 0;
    const digits = value.trim().replace(/^act_/i, "");
    return /^\d{5,32}$/.test(digits) ? digits : void 0;
  }
  function isApprovedBillingUrl(rawUrl) {
    try {
      const url = new URL(rawUrl);
      if (url.protocol !== "https:") return false;
      const hostname = url.hostname.toLowerCase();
      const isMetaHost = APPROVED_HOST_SUFFIXES.some((suffix) => hostname === suffix || hostname.endsWith(`.${suffix}`));
      if (!isMetaHost) return false;
      if (hostname.includes("adsmanager") || hostname.includes("business")) return true;
      const path = url.pathname.toLowerCase();
      const isBillingOrAdsPath = ["/billing", "/billing_hub", "/payments", "/payment_settings", "/ads", "/adsmanager", "/manage"].some((segment) => path.includes(segment));
      const hasAccountParam = ACCOUNT_KEYS.some((k) => Boolean(url.searchParams.get(k)));
      return isBillingOrAdsPath || hasAccountParam;
    } catch {
      return false;
    }
  }
  function isDetectionEvidence(value) {
    if (!value || typeof value !== "object") return false;
    const candidate = value;
    const allowed = /* @__PURE__ */ new Set([
      "pageUrl",
      "urlAccountId",
      "visibleAccountId",
      "visibleAccountName",
      "amountText",
      "amountMinor",
      "paymentMethod",
      "currencyCode",
      "qrVisible",
      "dialogState",
      "successVisible",
      "signalNames",
      "confidence",
      "blocked",
      "requiresConfirmation",
      "detectorVersion",
      "snapshotHash"
    ]);
    return Object.keys(candidate).every((key) => allowed.has(key)) && typeof candidate.pageUrl === "string" && typeof candidate.qrVisible === "boolean" && Array.isArray(candidate.signalNames) && typeof candidate.snapshotHash === "string";
  }
  const KEY = "topupEventQueue";
  const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1e3;
  class DurableEventQueue {
    constructor(store, now = () => Date.now(), random = Math.random) {
      __publicField(this, "draining", false);
      __publicField(this, "writeTail", Promise.resolve());
      __publicField(this, "store");
      __publicField(this, "now");
      __publicField(this, "random");
      this.store = store;
      this.now = now;
      this.random = random;
    }
    async list() {
      const value = await this.store.get(KEY);
      return Array.isArray(value[KEY]) ? value[KEY] : [];
    }
    update(transform) {
      const write = this.writeTail.then(async () => {
        await this.store.set({ [KEY]: transform(await this.list()) });
      });
      this.writeTail = write.catch(() => void 0);
      return write;
    }
    async enqueue(input) {
      await this.update((items) => {
        const now = this.now();
        const retained = items.filter((item) => now - item.createdAt < MAX_AGE_MS);
        if (retained.some((item) => item.id === input.id)) return retained;
        return [...retained, { ...input, createdAt: now, attempts: 0, nextAttemptAt: now }].slice(-100);
      });
    }
    clear() {
      return this.update(() => []);
    }
    async drain(send) {
      if (this.draining) return { sent: 0, paused: false };
      this.draining = true;
      let sent = 0;
      let paused = false;
      try {
        await this.writeTail;
        const now = this.now();
        const source = (await this.list()).filter((item) => now - item.createdAt < MAX_AGE_MS);
        const updates = /* @__PURE__ */ new Map();
        for (let index = 0; index < source.length; index += 1) {
          const item = source[index];
          if (item.nextAttemptAt > now) continue;
          try {
            await send(item);
            sent += 1;
            updates.set(item.id, null);
          } catch (error) {
            if ((error == null ? void 0 : error.status) === 401 || (error == null ? void 0 : error.status) === 403) {
              paused = true;
              break;
            }
            const attempts = item.attempts + 1;
            updates.set(item.id, { ...item, attempts, nextAttemptAt: now + Math.min(15 * 6e4, 2 ** attempts * 5e3) + Math.floor(this.random() * 1e3) });
          }
        }
        await this.update((items) => items.flatMap((item) => {
          if (now - item.createdAt >= MAX_AGE_MS) return [];
          const update = updates.get(item.id);
          return update === null ? [] : [update ?? item];
        }));
        return { sent, paused };
      } finally {
        this.draining = false;
      }
    }
  }
  const API_BASE = "http://127.0.0.1:4000/api/v1";
  const HEARTBEAT_ALARM = "ads-control-heartbeat";
  const RETRY_ALARM = "ads-control-event-retry";
  const storage = { get: (key) => chrome.storage.local.get(key), set: (value) => chrome.storage.local.set(value) };
  const getSession = async () => (await chrome.storage.local.get("deviceSession")).deviceSession;
  const api = new ExtensionApi(API_BASE, getSession);
  const queue = new DurableEventQueue(storage);
  function approved(raw) {
    return isApprovedBillingUrl(raw);
  }
  async function claim(code, deviceName) {
    const session = await api.request("/auth/extension/claim", {
      method: "POST",
      body: JSON.stringify({ code: code.trim(), deviceName: deviceName.trim(), extensionVersion: chrome.runtime.getManifest().version })
    }, false);
    await chrome.storage.local.set({ deviceSession: session });
    void injectExistingMetaTabs().catch(() => void 0);
    return { paired: true, deviceId: session.deviceId, expiresAt: session.expiresAt };
  }
  async function heartbeat() {
    var _a;
    const session = await getSession();
    if (!session) throw new ApiError(401, "Pair this browser first.");
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 3500);
    try {
      const result = await api.request("/auth/extension/heartbeat", {
        method: "POST",
        body: JSON.stringify({ extensionVersion: chrome.runtime.getManifest().version }),
        signal: controller.signal
      });
      if (((_a = await getSession()) == null ? void 0 : _a.token) === session.token) {
        await chrome.storage.local.set({ deviceSession: { ...session, expiresAt: result.expiresAt }, lastHeartbeatAt: result.lastSeenAt });
        void drain().catch(() => void 0);
      }
      return result;
    } finally {
      clearTimeout(timeoutId);
    }
  }
  async function pairingStatus() {
    var _a;
    const session = await getSession();
    if (!session) return { paired: false, status: "NOT_PAIRED" };
    if (new Date(session.expiresAt).getTime() <= Date.now()) {
      await chrome.storage.local.remove(["deviceSession", "lastHeartbeatAt"]);
      return { paired: false, status: "EXPIRED", error: "Device session expired. Pair this browser again." };
    }
    try {
      const result = await heartbeat();
      return { paired: true, status: "CONNECTED", online: true, deviceId: session.deviceId, expiresAt: result.expiresAt };
    } catch (error) {
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
        if (((_a = await getSession()) == null ? void 0 : _a.token) === session.token) await chrome.storage.local.remove(["deviceSession", "lastHeartbeatAt"]);
        return { paired: false, status: "EXPIRED", error: "Device session expired or was revoked. Pair again." };
      }
      return { paired: true, status: "OFFLINE", online: false, deviceId: session.deviceId, expiresAt: session.expiresAt, error: "ADS Control API is temporarily unreachable." };
    }
  }
  async function disconnect() {
    const session = await getSession();
    if (session) {
      try {
        await api.request(`/auth/extension/devices/${session.deviceId}`, { method: "DELETE" });
      } catch (error) {
        if (!(error instanceof ApiError && error.status === 401)) throw error;
      }
    }
    await chrome.storage.local.remove(["deviceSession", "lastHeartbeatAt"]);
    await chrome.storage.session.clear();
    await queue.clear();
    return { paired: false, status: "DISCONNECTED" };
  }
  async function context(evidence) {
    var _a;
    const session = await getSession();
    if (!session) return { paired: false };
    try {
      const accounts = await api.request("/meta-funding/accounts");
      const rawMetaId = (evidence == null ? void 0 : evidence.visibleAccountId) || (evidence == null ? void 0 : evidence.urlAccountId);
      const normMetaId = normalizeMetaAccountId(rawMetaId) || "";
      const matches = accounts.filter((a) => {
        const aNorm = normalizeMetaAccountId(a.metaAdAccountId) || "";
        return Boolean(normMetaId && aNorm === normMetaId);
      });
      const exactAccountId = matches.length === 1 && !evidence.blocked ? matches[0].id : void 0;
      const [lots, requests] = exactAccountId ? await Promise.all([
        api.request(`/meta-funding/eligibility?accountId=${encodeURIComponent(exactAccountId)}`),
        api.request("/meta-funding/requests")
      ]) : [[], []];
      const eligibleLots = new Map(lots.map((lot) => [lot.id, lot]));
      return {
        paired: true,
        accounts: exactAccountId ? matches : [],
        lots,
        requests: requests.filter(
          (request) => {
            var _a2;
            return ["APPROVED", "READY"].includes(request.status) && (!request.targetAdAccountId || request.targetAdAccountId === exactAccountId) && request.fundLotId && eligibleLots.has(request.fundLotId) && BigInt(((_a2 = eligibleLots.get(request.fundLotId)) == null ? void 0 : _a2.availableAmountMinor) ?? "0") >= BigInt(request.amountMinor ?? "0");
          }
        ),
        exactAccountId
      };
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        if (((_a = await getSession()) == null ? void 0 : _a.token) === session.token) await chrome.storage.local.remove("deviceSession");
        return { paired: false, error: error.message };
      }
      return { paired: true, error: error instanceof Error ? error.message : "Context fetch failed" };
    }
  }
  async function mapPayment(message) {
    const e = message.evidence;
    if (e.blocked || e.urlAccountId && e.visibleAccountId && e.urlAccountId !== e.visibleAccountId) {
      throw new Error("Account mismatch must be resolved before mapping");
    }
    if (e.dialogState !== "qr-active" || !e.amountMinor || e.currencyCode !== "INR" || !(e.visibleAccountId || e.urlAccountId)) {
      throw new Error("An active payment dialog with an INR amount and account ID is required.");
    }
    if (!["FUNDING_REQUEST", "FUND_LOT"].includes(message.sourceType) || typeof message.sourceId !== "string") {
      throw new Error("Select a valid funding source.");
    }
    const device = await getSession();
    if (!device) throw new Error("Pair this browser first.");
    if (typeof message.attemptId !== "string" || !/^[0-9a-f-]{36}$/.test(message.attemptId)) {
      throw new Error("Refresh the Meta tab before mapping funds.");
    }
    const idempotencyKey = `map:${message.attemptId}:${e.snapshotHash}:${message.selectedAdAccountId}:${message.sourceId}`;
    const body = {
      idempotencyKey,
      detectedMetaAccountId: e.urlAccountId,
      visibleMetaAccountId: e.visibleAccountId,
      selectedAdAccountId: message.selectedAdAccountId,
      detectedAmountMinor: e.amountMinor,
      selectedAmountMinor: e.amountMinor,
      currencyCode: "INR",
      detectorVersion: e.detectorVersion,
      fundingSourceType: message.sourceType,
      ...message.sourceType === "FUNDING_REQUEST" ? { fundingRequestId: message.sourceId } : { fundLotId: message.sourceId }
    };
    const session = await api.request("/meta-funding/sessions/map", { method: "POST", body: JSON.stringify(body) });
    await chrome.storage.session.set({ [`activeSession:${message.tabId}`]: {
      id: session.id,
      expiresAt: session.expiresAt,
      deviceId: device.deviceId,
      metaAccountId: e.visibleAccountId || e.urlAccountId
    } });
    return session;
  }
  async function observe(message, tabId) {
    var _a;
    const key = `activeSession:${tabId}`;
    const active = (await chrome.storage.session.get(key))[key];
    const evidence = message.evidence;
    const accountId = evidence.visibleAccountId || evidence.urlAccountId;
    if (!active || !evidence.successVisible || evidence.blocked || accountId !== active.metaAccountId || Date.parse(active.expiresAt) <= Date.now() || ((_a = await getSession()) == null ? void 0 : _a.deviceId) !== active.deviceId) {
      return { accepted: false };
    }
    const id = `observe:${active.id}`;
    await queue.enqueue({
      id,
      sessionId: active.id,
      idempotencyKey: id,
      payload: {
        observedAmountMinor: message.evidence.amountMinor,
        visibleMetaAccountId: accountId,
        detectorVersion: message.evidence.detectorVersion
      }
    });
    await chrome.storage.session.remove(key);
    void drain().catch(() => void 0);
    return { accepted: true, queued: true };
  }
  async function sendEvent(item) {
    await api.request(`/meta-funding/sessions/${item.sessionId}/observe-success`, {
      method: "POST",
      body: JSON.stringify({ idempotencyKey: item.idempotencyKey, ...item.payload })
    });
  }
  async function drain() {
    if (await getSession()) return queue.drain(sendEvent);
  }
  async function injectExistingMetaTabs() {
    const tabs = await chrome.tabs.query({
      url: ["https://*.facebook.com/*", "https://*.meta.com/*", "https://facebook.com/*", "https://business.facebook.com/*", "https://adsmanager.facebook.com/*"]
    });
    await Promise.all(tabs.filter((tab) => tab.id !== void 0).map((tab) => ensureContentScript(tab.id, tab.url)));
  }
  async function ensureContentScript(tabId, url) {
    if (!url || !approved(url)) return;
    const alive = await chrome.tabs.sendMessage(tabId, { type: "ADS_CONTROL_PING" }, { frameId: 0 }).then(() => true).catch(() => false);
    if (!alive) await chrome.scripting.executeScript({ target: { tabId }, files: ["content.js"] }).catch(() => void 0);
  }
  async function ensureAlarms() {
    if (!await chrome.alarms.get(HEARTBEAT_ALARM)) await chrome.alarms.create(HEARTBEAT_ALARM, { periodInMinutes: 15 });
    if (!await chrome.alarms.get(RETRY_ALARM)) await chrome.alarms.create(RETRY_ALARM, { periodInMinutes: 1 });
  }
  void ensureAlarms().catch(() => void 0);
  chrome.tabs.onRemoved.addListener((tabId) => {
    void chrome.storage.session.remove(`activeSession:${tabId}`);
  });
  chrome.runtime.onInstalled.addListener(() => {
    void drain();
    void injectExistingMetaTabs();
  });
  chrome.runtime.onStartup.addListener(() => {
    void drain();
    void injectExistingMetaTabs();
  });
  chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    if (changeInfo.status === "complete" || changeInfo.url) void ensureContentScript(tabId, tab.url || changeInfo.url);
  });
  chrome.tabs.onActivated.addListener(({ tabId }) => {
    void chrome.tabs.get(tabId).then((tab) => ensureContentScript(tabId, tab.url)).catch(() => void 0);
  });
  chrome.alarms.onAlarm.addListener((a) => {
    if (a.name === HEARTBEAT_ALARM) void pairingStatus();
    if (a.name === RETRY_ALARM) void drain();
  });
  chrome.runtime.onMessage.addListener((m, s, reply) => {
    var _a, _b;
    const tabId = (_a = s.tab) == null ? void 0 : _a.id;
    const isPopup = s.url === chrome.runtime.getURL("popup.html");
    const isBillingTab = tabId !== void 0 && s.frameId === 0 && approved(s.url || "");
    let op;
    if (isPopup && (m == null ? void 0 : m.type) === "PAIR" && typeof m.code === "string" && typeof m.deviceName === "string") {
      op = claim(m.code, m.deviceName);
    } else if (isPopup && (m == null ? void 0 : m.type) === "PAIRING_STATUS") {
      op = pairingStatus();
    } else if (isPopup && (m == null ? void 0 : m.type) === "DISCONNECT") {
      op = disconnect();
    } else if (isBillingTab && isDetectionEvidence(m == null ? void 0 : m.evidence) && m.evidence.pageUrl === (((_b = s.tab) == null ? void 0 : _b.url) || s.url)) {
      if (m.type === "GET_CONTEXT") op = context(m.evidence);
      else if (m.type === "MAP_TOPUP") op = mapPayment({ ...m, tabId });
      else if (m.type === "META_TOPUP_DETECTION") op = observe(m, tabId);
      else op = Promise.reject(new Error("Unsupported message"));
    } else {
      op = Promise.reject(new Error("Request is unavailable on this page"));
    }
    op.then(reply).catch((error) => reply({ error: error instanceof Error ? error.message : "Request failed" }));
    return true;
  });
})();
