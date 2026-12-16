# Chrome Web Store Publishing & Multi-Profile Auto-Install Guide

This guide covers publishing **Ads Control Companion (`v1.0.14`)** as an **Unlisted** Chrome Web Store extension and automatically carrying it across **every Chrome profile** (Windows, Linux, and macOS).

---

## 1. Upload Package
Upload this ready-to-submit ZIP to the [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole):
- `apps/web/public/downloads/ads-control-companion-v1.0.14.zip`

### Store Listing Settings
- **Visibility:** `Unlisted` *(hidden from public Chrome Web Store search; only accessible via direct link or managed policy)*
- **Privacy Policy URL:** `https://adscontrol.metabulluniverse.si/privacy`
- **Single Purpose Description:**
  > Matches Meta Ads Manager billing top-up dialogs (UPI QR, Card, and Net Banking) with approved funding sources in an organization's ADS Control workspace for operational reconciliation.

### Permission Justifications (Copy-Paste Into Google Review Form)
- **`storage`:** Stores the operator's paired ADS Control device credential, cached organization ad account list, and a durable retry queue for payment observation events. Also supports optional `chrome.storage.managed` policy provisioning by IT admins.
- **`alarms`:** Periodically renews the paired device heartbeat every 15 minutes and retries queued payment observation deliveries every 1 minute if the network briefly disconnects.
- **`activeTab`:** Allows the operator to manually trigger a one-time scan of the currently active Meta Ads Billing tab from the extension popup.
- **`scripting`:** Ensures the payment assistant content script attaches to already-open Meta Ads Manager / Business Billing tabs immediately after pairing or extension updates.
- **`tabs`:** Identifies open Meta Ads Manager / Business Billing tabs so the companion can initialize on approved billing URLs and bind observations to the correct tab session.
- **Host permissions (`adsmanager.facebook.com`, `business.facebook.com`, `www.facebook.com/ads*`, `www.facebook.com/billing*`, `adsmanager.meta.com`, `business.meta.com`, `adscontrol.metabulluniverse.si`):** Required strictly to detect Meta Ads billing payment dialogs (reading only ad account ID/name, INR amount, payment method, masked card last-4 display text, and dialog status — never card numbers, CVV, expiry, or OTPs) and send signed observations to the organization's ADS Control API over HTTPS.
- **Remote Code:** `No, I am not using Remote code` (all JavaScript and CSS is bundled statically inside the uploaded ZIP).

### Data Usage Disclosures (Privacy Practices Tab)
- Check only: **Financial and payment information** *(strictly limited to Meta ad account top-up amounts, payment method label, and Meta's already-masked last-4 display string — no PAN/CVV/OTP)* and **Website content** *(strictly Meta Ads Manager billing dialog metadata)*.
- Certify all 3 checkboxes: data is **not sold**, **not used outside core single purpose**, and **not used for creditworthiness/lending**.

### Reviewer Test Instructions (Paste in "Notes for reviewer")
> This is an internal B2B companion extension for MetaBull Universe's ADS Control platform (`https://adscontrol.metabulluniverse.si`). It activates only when a user opens an authorized Meta Ads Manager / Business Billing payment dialog and pairs the browser using a one-time pairing code generated inside ADS Control (Meta Funding → Extension Devices). It is strictly read-only on Meta pages and never accesses card numbers, CVV, expiry dates, or OTP inputs.

---

## 2. Auto-Install Across EVERY Chrome Profile (Windows, Linux, macOS)

Once Google approves the listing (typically 1–3 business days), copy your 32-character **Extension ID** (referred to below as `YOUR_EXTENSION_ID`).

### Option A — Windows, macOS & Linux via Free Google Chrome Browser Cloud Management (CBCM) *(Recommended)*
1. Go to [Google Admin Console — Chrome Browser Cloud Management](https://admin.google.com/ac/chrome/browsers) (free tier available for Chrome management).
2. Generate a **Browser Enrollment Token** and enroll each agency PC once (Google provides ready-made Windows `.reg`, macOS `.mobileconfig`, and Linux token files).
3. In **Devices → Chrome → Apps & extensions → Users & browsers**, click **+ → Add from Chrome Web Store**, paste `YOUR_EXTENSION_ID`, and set Installation Policy to **Force install**.
4. Result: Every existing and newly created Chrome profile on all enrolled Windows, Linux, and macOS PCs will automatically install and auto-update **Ads Control Companion**.

### Option B — Direct Linux Policy (Zero Cloud Console Needed on Linux)
Create `/etc/opt/chrome/policies/managed/ads-control.json` (requires `sudo`):
```json
{
  "ExtensionInstallForcelist": [
    "YOUR_EXTENSION_ID;https://clients2.google.com/service/update2/crx"
  ]
}
```
Restart Chrome and verify at `chrome://policy`. Every Chrome profile on the Linux machine will automatically have the extension installed and updated.

### Option C — Optional Zero-Pairing Across All Profiles on One PC (`chrome.storage.managed`)
If an operator uses 15+ Chrome profiles on one PC and wants **every profile pre-connected automatically** without pairing each profile:
1. Pair once to obtain a device token, or configure **Policy for extensions** in CBCM (or under `/etc/opt/chrome/policies/managed/ads-control-storage.json` on Linux):
```json
{
  "3rdparty": {
    "extensions": {
      "YOUR_EXTENSION_ID": {
        "deviceToken": "YOUR_PAIRED_DEVICE_TOKEN",
        "deviceId": "YOUR_DEVICE_ID",
        "organizationId": "YOUR_ORG_ID"
      }
    }
  }
}
```
Every Chrome profile on that PC will automatically connect using that managed credential (and revoking the device in ADS Control revokes all profiles on that PC in 1 click).
