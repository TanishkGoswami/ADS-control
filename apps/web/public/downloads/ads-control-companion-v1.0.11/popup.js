(function(){const a=document.createElement("link").relList;if(a&&a.supports&&a.supports("modulepreload"))return;for(const e of document.querySelectorAll('link[rel="modulepreload"]'))o(e);new MutationObserver(e=>{for(const r of e)if(r.type==="childList")for(const i of r.addedNodes)i.tagName==="LINK"&&i.rel==="modulepreload"&&o(i)}).observe(document,{childList:!0,subtree:!0});function n(e){const r={};return e.integrity&&(r.integrity=e.integrity),e.referrerPolicy&&(r.referrerPolicy=e.referrerPolicy),e.crossOrigin==="use-credentials"?r.credentials="include":e.crossOrigin==="anonymous"?r.credentials="omit":r.credentials="same-origin",r}function o(e){if(e.ep)return;e.ep=!0;const r=n(e);fetch(e.href,r)}})();const y=["act","account_id","ad_account_id","asset_id","payment_account_id","selected_account_id"],v=["facebook.com","meta.com"];function w(t){try{const a=new URL(t);if(a.protocol!=="https:")return!1;const n=a.hostname.toLowerCase();if(!v.some(s=>n===s||n.endsWith(`.${s}`)))return!1;if(n.includes("adsmanager")||n.includes("business"))return!0;const e=a.pathname.toLowerCase(),r=["/billing","/billing_hub","/payments","/payment_settings","/ads","/adsmanager","/manage"].some(s=>e.includes(s)),i=y.some(s=>!!a.searchParams.get(s));return r||i}catch{return!1}}const c=document.querySelector("#app"),S='<svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><circle cx="8.5" cy="8.5" r="4.75"/><path d="m12 12 3.5 3.5"/></svg>';async function f(t){return chrome.runtime.sendMessage(t).catch(a=>({error:a instanceof Error?a.message:"Request failed"}))}const u=t=>String(t??"").replace(/[&<>"']/g,a=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[a]);function m(t,a="muted"){return`
    <header class="toolbar">
      <div class="brand">
        <span class="brand-icon">
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="m12 3 8 4.5-8 4.5-8-4.5L12 3Zm-8 9 8 4.5 8-4.5m-16 5 8 4.5 8-4.5"/></svg>
        </span>
        <span>Ads Control Companion</span>
      </div>
      <span id="conn-status" class="status status--${a}" role="status">${t}</span>
    </header>`}function l(t,a,n,o=""){t.innerHTML=`<div class="notice notice--${a}">
    <strong>${u(n)}</strong>
    ${o?`<p>${u(o)}</p>`:""}
  </div>`}async function C(t,a){const n=a.querySelector("span");a.disabled=!0,n.textContent="Scanning…",l(t,"neutral","Looking for a Meta payment dialog");try{const[o]=await chrome.tabs.query({active:!0,currentWindow:!0});if((o==null?void 0:o.id)===void 0||!w(o.url??"")){l(t,"neutral","Open a Meta Billing tab","Switch to the tab with the payment dialog, then scan again.");return}let e=await chrome.tabs.sendMessage(o.id,{type:"ADS_CONTROL_SCAN"},{frameId:0}).catch(()=>null);if(e||(await chrome.scripting.executeScript({target:{tabId:o.id},files:["content.js"]}).catch(()=>null),e=await chrome.tabs.sendMessage(o.id,{type:"ADS_CONTROL_SCAN"},{frameId:0}).catch(()=>null)),e!=null&&e.visible){const r=e.accountName?`${e.accountName} (${e.account})`:e.account;l(t,"success",e.qrVisible?"Payment QR detected":"Payment dialog detected",[r,e.amount].filter(Boolean).join(" · "))}else l(t,"neutral","No payment dialog detected",(e==null?void 0:e.error)||"Open Add Funds or the UPI payment dialog in Meta Billing and try again.")}catch(o){l(t,"error","Could not scan this tab",o instanceof Error?o.message:void 0)}finally{a.disabled=!1,n.textContent="Scan current tab"}}const h={checking:"Checking",online:"Connected",offline:"Offline"};function b(t,a){const n=c.querySelector("#conn-status");n.className=`status status--${t}`,n.textContent=h[t],c.querySelector("#offline-note").hidden=t!=="offline";const o=c.querySelector("#device-expiry");o.textContent=a?new Date(a).toLocaleDateString(void 0,{dateStyle:"medium"}):"—"}function g(t,a,n,o="online"){c.innerHTML=`
    ${m(h[o],o)}
    <section class="content" aria-labelledby="panel-title">
      <div class="intro">
        <h1 id="panel-title">Payment assistant</h1>
        <p>Open a payment dialog in Meta Billing to detect its QR code.</p>
      </div>
      <p id="offline-note" class="notice notice--neutral" hidden>ADS Control is offline. Check that the local API is running on port 4000.</p>

      <label class="toggle-row" for="auto-detect-switch">
        <span class="toggle-copy">
          <strong>Detect QR automatically</strong>
          <span>Show the assistant when a payment dialog opens.</span>
        </span>
        <span class="switch">
          <input type="checkbox" role="switch" id="auto-detect-switch" aria-label="Detect QR automatically" ${n?"checked":""}>
          <span class="slider" aria-hidden="true"></span>
        </span>
      </label>

      <button id="scan-btn" class="primary" type="button">${S}<span>Scan current tab</span></button>
      <div id="scan-feedback" class="feedback" aria-live="polite"></div>

      <details class="device">
        <summary>Browser details</summary>
        <dl>
          <dt>Device ID</dt><dd class="device-id">${u(t||"Connected browser")}</dd>
          <dt>Session expires</dt><dd id="device-expiry"></dd>
        </dl>
        <button id="disconnect-btn" class="disconnect" type="button">Disconnect browser</button>
        <div id="device-feedback" class="feedback" aria-live="polite"></div>
      </details>
    </section>`,b(o,a);const e=c.querySelector("#auto-detect-switch"),r=c.querySelector("#scan-feedback");e.addEventListener("change",async()=>{const d=e.checked;e.disabled=!0;try{await chrome.storage.local.set({autoDetectQr:d})}catch{e.checked=!d,l(r,"error","Could not save the preference","Try switching auto-detect again.")}finally{e.disabled=!1}});const i=c.querySelector("#scan-btn");i.addEventListener("click",()=>void C(r,i));const s=c.querySelector("#disconnect-btn");s.addEventListener("click",async()=>{if(!confirm("Disconnect this browser from ADS Control?"))return;s.disabled=!0,s.textContent="Disconnecting…";const d=await f({type:"DISCONNECT"});(d==null?void 0:d.status)==="DISCONNECTED"?p({tone:"neutral",text:"Browser disconnected. Generate a new code to pair again."}):(s.disabled=!1,s.textContent="Disconnect browser",l(c.querySelector("#device-feedback"),"error","Could not disconnect",d==null?void 0:d.error))})}function p(t){c.innerHTML=`
    ${m("Not paired")}
    <section class="content" aria-labelledby="panel-title">
      <div class="intro">
        <h1 id="panel-title">Pair this browser</h1>
        <p id="pair-help">In ADS Control, go to <strong>Meta Funding → Devices</strong> and generate a pairing code.</p>
      </div>
      <form class="pair-form">
        <label class="field">
          <span>Pairing code</span>
          <input type="text" name="code" autocomplete="off" autocapitalize="none" spellcheck="false" required placeholder="Paste your pairing code" aria-describedby="pair-help">
        </label>
        <label class="field">
          <span>Device name</span>
          <input type="text" name="deviceName" required value="This browser">
        </label>
        <p id="pair-feedback" class="notice notice--${(t==null?void 0:t.tone)||"error"}" role="status" ${t?"":"hidden"}>${u(t==null?void 0:t.text)}</p>
        <button class="primary" type="submit">Pair browser</button>
      </form>
    </section>`;const a=c.querySelector("form"),n=c.querySelector("#pair-feedback");a.addEventListener("submit",async o=>{o.preventDefault();const e=new FormData(a),r=a.querySelector("button");r.disabled=!0,r.textContent="Pairing…",n.hidden=!0;const i=await f({type:"PAIR",code:e.get("code"),deviceName:e.get("deviceName")});if(i!=null&&i.paired){const{autoDetectQr:s}=await chrome.storage.local.get("autoDetectQr").catch(()=>({autoDetectQr:!0}));g(i.deviceId,i.expiresAt,s!==!1)}else n.className="notice notice--error",n.hidden=!1,n.textContent=(i==null?void 0:i.error)||"Could not pair this browser. Try again.",r.disabled=!1,r.textContent="Pair browser"})}async function D(){var o;const{deviceSession:t,autoDetectQr:a}=await chrome.storage.local.get(["deviceSession","autoDetectQr"]);if(!t||Date.parse(t.expiresAt)<=Date.now()){p(t?{tone:"neutral",text:"Your session expired. Generate a new code to reconnect."}:void 0);return}g(t.deviceId,t.expiresAt,a!==!1,"checking");const n=await f({type:"PAIRING_STATUS"});!c.querySelector("#scan-btn")||(o=c.querySelector("#disconnect-btn"))!=null&&o.disabled||((n==null?void 0:n.paired)===!1?p(n.error?{tone:"neutral",text:n.error}:void 0):b((n==null?void 0:n.online)===!0?"online":"offline",(n==null?void 0:n.expiresAt)||t.expiresAt))}D().catch(()=>p({tone:"error",text:"Could not read browser settings. Reopen the extension and try again."}));
