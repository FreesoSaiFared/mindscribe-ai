(() => {
  "use strict";
  if (window.top !== window) return;

  const PENDING_KEY = "te_chatgpt_pending_handoff";
  const HANDOFF_MAX_AGE_MS = 30 * 60 * 1000;
  let applying = false;

  function showStatus(message, kind = "ok") {
    document.getElementById("te-chatgpt-handoff-status")?.remove();
    const box = document.createElement("div");
    box.id = "te-chatgpt-handoff-status";
    box.setAttribute("role", "status");
    box.style.cssText = [
      "position:fixed", "right:18px", "bottom:18px", "z-index:2147483647",
      "max-width:380px", "padding:10px 12px", "border-radius:9px",
      "font:12px/1.4 system-ui,sans-serif", "background:#171717", "color:#eee",
      `border:1px solid ${kind === "warn" ? "#a16207" : "#3f3f46"}`,
      "box-shadow:0 8px 28px rgba(0,0,0,.35)"
    ].join(";");
    box.textContent = message;
    document.documentElement.appendChild(box);
    setTimeout(() => box.remove(), 8000);
  }

  function findComposer() {
    const direct = document.querySelector("#prompt-textarea");
    if (direct) return direct;
    return document.querySelector('textarea[placeholder*="Message" i], [contenteditable="true"][data-virtualkeyboard], form [contenteditable="true"]');
  }

  function composerText(el) {
    if (!el) return "";
    if ("value" in el) return String(el.value || "").trim();
    return String(el.innerText || el.textContent || "").trim();
  }

  function insertPrompt(el, prompt) {
    if (!el || !prompt || composerText(el)) return false;
    el.focus();
    if ("value" in el) {
      const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value")?.set;
      if (setter) setter.call(el, prompt); else el.value = prompt;
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
      return composerText(el).length > 0;
    }

    let inserted = false;
    try { inserted = document.execCommand("insertText", false, prompt); } catch (_) {}
    if (!inserted || !composerText(el)) {
      el.textContent = prompt;
      try {
        el.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: prompt }));
      } catch (_) {
        el.dispatchEvent(new Event("input", { bubbles: true }));
      }
    }
    return composerText(el).length > 0;
  }

  async function getPending() {
    return new Promise(resolve => chrome.storage.local.get(PENDING_KEY, r => resolve(r[PENDING_KEY] || null)));
  }

  async function setPending(next) {
    await chrome.storage.local.set({ [PENDING_KEY]: next });
  }

  async function clearPending(id) {
    const current = await getPending();
    if (current?.id === id) await chrome.storage.local.remove(PENDING_KEY);
  }

  function runtimeSendMessage(message) {
    return new Promise((resolve, reject) => {
      chrome.runtime.sendMessage(message, response => {
        if (chrome.runtime.lastError) return reject(new Error(chrome.runtime.lastError.message));
        if (!response?.ok) return reject(new Error(response?.error || "Mindscribe could not apply the response"));
        resolve(response);
      });
    });
  }

  function removeConfirmPanel() {
    document.getElementById("te-chatgpt-confirm-panel")?.remove();
  }

  function makeButton(label) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.style.cssText = "border:1px solid #555;background:#f4f4f4;color:#111;border-radius:7px;padding:8px 10px;font:600 12px system-ui,sans-serif;cursor:pointer";
    return button;
  }

  function showConfirmPanel(pending) {
    removeConfirmPanel();
    const panel = document.createElement("section");
    panel.id = "te-chatgpt-confirm-panel";
    panel.style.cssText = "position:fixed;right:18px;bottom:18px;z-index:2147483646;width:360px;box-sizing:border-box;padding:14px;border:1px solid #484848;border-radius:12px;background:#171717;color:#eee;box-shadow:0 10px 36px rgba(0,0,0,.4);font:13px/1.45 system-ui,sans-serif";

    const title = document.createElement("div");
    title.textContent = "Mindscribe human confirmation";
    title.style.cssText = "font-weight:700;margin-bottom:7px";
    const copy = document.createElement("div");
    copy.textContent = "Send the prompt yourself. When ChatGPT finishes, use ChatGPT's Copy action, then click below. Mindscribe will only import the text you explicitly copied.";
    copy.style.cssText = "color:#d4d4d8;margin-bottom:10px";

    const apply = makeButton("Apply copied response to Mindscribe");
    const fallback = document.createElement("textarea");
    fallback.placeholder = "If clipboard access is blocked, paste the response here.";
    fallback.style.cssText = "display:none;width:100%;min-height:92px;box-sizing:border-box;margin-top:10px;padding:8px;border:1px solid #555;border-radius:7px;background:#0f0f0f;color:#eee;font:12px/1.4 system-ui,sans-serif;resize:vertical";
    const applyPasted = makeButton("Apply pasted response");
    applyPasted.style.display = "none";
    applyPasted.style.marginTop = "8px";

    async function submitText(text) {
      const clean = String(text || "").trim();
      if (!clean) throw new Error("No copied response found");
      apply.disabled = true;
      applyPasted.disabled = true;
      await runtimeSendMessage({ type: "chatgpt-confirm-result", id: pending.id, text: clean });
      removeConfirmPanel();
      showStatus("Confirmed ChatGPT response applied to the original Mindscribe field.");
    }

    apply.addEventListener("click", async () => {
      try {
        const text = await navigator.clipboard.readText();
        await submitText(text);
      } catch (error) {
        apply.disabled = false;
        applyPasted.disabled = false;
        fallback.style.display = "block";
        applyPasted.style.display = "inline-block";
        showStatus(`${error?.message || "Clipboard access failed"}. Paste the copied response into the confirmation box.`, "warn");
        fallback.focus();
      }
    });

    applyPasted.addEventListener("click", async () => {
      try { await submitText(fallback.value); }
      catch (error) {
        apply.disabled = false;
        applyPasted.disabled = false;
        showStatus(error?.message || "Could not apply response", "warn");
      }
    });

    panel.append(title, copy, apply, fallback, applyPasted);
    document.documentElement.appendChild(panel);
  }

  async function markAwaitingResult(pending) {
    const next = { ...pending, state: "awaiting-manual-result", promptInsertedAt: Date.now() };
    await setPending(next);
    showConfirmPanel(next);
  }

  async function applyPending() {
    if (applying) return;
    applying = true;
    try {
      const pending = await getPending();
      if (!pending?.prompt) return;
      if (Date.now() - Number(pending.createdAt || 0) > HANDOFF_MAX_AGE_MS) {
        await clearPending(pending.id);
        removeConfirmPanel();
        showStatus("Mindscribe discarded an expired ChatGPT handoff.", "warn");
        return;
      }
      if (pending.state === "awaiting-manual-result") {
        showConfirmPanel(pending);
        return;
      }

      const deadline = Date.now() + 15000;
      let composer = findComposer();
      while (!composer && Date.now() < deadline) {
        await new Promise(r => setTimeout(r, 250));
        composer = findComposer();
      }
      if (!composer) {
        showStatus("Mindscribe could not find the ChatGPT composer. The handoff remains pending.", "warn");
        return;
      }
      if (composerText(composer)) {
        showStatus("Mindscribe did not overwrite the existing ChatGPT draft. Clear or save it, then retry the action.", "warn");
        return;
      }
      if (!insertPrompt(composer, pending.prompt)) {
        showStatus("Mindscribe could not insert the prompt. The handoff remains pending.", "warn");
        return;
      }

      await markAwaitingResult(pending);
      showStatus("Mindscribe prompt inserted. Review and send it yourself; result import requires another explicit confirmation.");
    } finally {
      applying = false;
    }
  }

  chrome.runtime.onMessage.addListener((message) => {
    if (message?.type === "te-chatgpt-handoff-ready") applyPending();
  });

  applyPending();
})();
