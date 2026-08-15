(() => {
  "use strict";
  if (window.top !== window) return;

  const PENDING_KEY = "te_chatgpt_pending_handoff";
  let applying = false;

  function showStatus(message, kind = "ok") {
    document.getElementById("te-chatgpt-handoff-status")?.remove();
    const box = document.createElement("div");
    box.id = "te-chatgpt-handoff-status";
    box.setAttribute("role", "status");
    box.style.cssText = [
      "position:fixed", "right:18px", "bottom:18px", "z-index:2147483647",
      "max-width:360px", "padding:10px 12px", "border-radius:9px",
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
    if (!el || !prompt) return false;
    if (composerText(el)) return false;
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

  async function clearPending(id) {
    const current = await getPending();
    if (current?.id === id) await chrome.storage.local.remove(PENDING_KEY);
  }

  async function applyPending() {
    if (applying) return;
    applying = true;
    try {
      const pending = await getPending();
      if (!pending?.prompt) return;
      if (Date.now() - Number(pending.createdAt || 0) > 5 * 60 * 1000) {
        await clearPending(pending.id);
        showStatus("Mindscribe discarded an expired ChatGPT handoff.", "warn");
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
      await clearPending(pending.id);
      showStatus("Mindscribe prompt inserted. Review it and press Send yourself. Mindscribe does not read ChatGPT output.");
    } finally {
      applying = false;
    }
  }

  chrome.runtime.onMessage.addListener((message) => {
    if (message?.type === "te-chatgpt-handoff-ready") applyPending();
  });

  applyPending();
})();
