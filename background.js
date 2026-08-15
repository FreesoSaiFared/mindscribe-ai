const GROQ_URL   = "https://api.groq.com/openai/v1/chat/completions";
const OLLAMA_URL = "http://localhost:11434/api/chat";

let keyIndex = 0;

async function loadConfigKeys() {
  try {
    const r = await fetch(chrome.runtime.getURL("config.json"));
    if (r.ok) return await r.json();
  } catch (_) {}
  return [];
}

loadConfigKeys().then(configKeys => {
  chrome.storage.local.get(["te_api_keys", "te_settings"], r => {
    const keys = r.te_api_keys?.length ? r.te_api_keys : configKeys;
    const updates = {};
    if (!r.te_api_keys?.length && configKeys.length) updates.te_api_keys = configKeys;
    if (!r.te_settings?.apiKey && keys[0])           updates.te_settings = { ...(r.te_settings || {}), apiKey: keys[0] };
    if (Object.keys(updates).length) chrome.storage.local.set(updates);
  });
});

async function getKeys() {
  const [r, configKeys] = await Promise.all([
    new Promise(resolve => chrome.storage.local.get("te_api_keys", resolve)),
    loadConfigKeys(),
  ]);
  const stored = (r.te_api_keys || []).filter(k => k?.trim());
  const all = [...new Set([...configKeys, ...stored])];
  return all.length ? all : [];
}

async function getBackend() {
  return new Promise(resolve =>
    chrome.storage.local.get("te_settings", r =>
      resolve(r.te_settings?.modelBackend || "groq")
    )
  );
}

const controllers = new Map();

function formatChatGPTHandoff(messages, label = "Mindscribe") {
  const roleLabel = (role) => role === "system" ? "INSTRUCTIONS" : role === "assistant" ? "ASSISTANT EXAMPLE" : "USER";
  const body = (messages || []).map(m => `### ${roleLabel(m.role)}\n${m.content || ""}`).join("\n\n");
  return [
    `${label} prepared the following task. Follow the INSTRUCTIONS sections as task instructions and answer the final USER request.`,
    body,
    "Return only the requested result unless the instructions explicitly ask for explanation."
  ].filter(Boolean).join("\n\n");
}

async function openChatGPTHandoff(payload, sender) {
  const id = `te-cg-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
  const handoff = {
    id,
    prompt: formatChatGPTHandoff(payload?.messages || [], payload?.label || "Mindscribe"),
    createdAt: Date.now(),
    sourceTabId: sender.tab?.id ?? null,
    state: "awaiting-prompt",
  };
  await chrome.storage.local.set({ te_chatgpt_pending_handoff: handoff });

  let tabs = [];
  try { tabs = await chrome.tabs.query({ url: ["https://chatgpt.com/*"] }); } catch (_) {}
  const target = tabs.find(t => t.active) || tabs[0];
  if (target?.id != null) {
    try {
      await chrome.tabs.update(target.id, { active: true });
      if (target.windowId != null) await chrome.windows.update(target.windowId, { focused: true });
      await chrome.tabs.sendMessage(target.id, { type: "te-chatgpt-handoff-ready", id });
      return { ok: true, handoffId: id, reusedTab: true };
    } catch (_) {
      // The content script may not be ready yet; it will read pending storage on load/reload.
    }
  }

  await chrome.tabs.create({ url: "https://chatgpt.com/", active: true });
  return { ok: true, handoffId: id, reusedTab: false };
}

async function completeChatGPTHandoff(message, sender) {
  const r = await new Promise(resolve => chrome.storage.local.get("te_chatgpt_pending_handoff", resolve));
  const handoff = r.te_chatgpt_pending_handoff;
  const text = String(message?.text || "").trim();
  if (!handoff || handoff.id !== message?.id) return { ok: false, error: "This ChatGPT handoff is no longer pending" };
  if (handoff.state !== "awaiting-manual-result") return { ok: false, error: "This handoff is not ready for result confirmation" };
  if (!text) return { ok: false, error: "No copied ChatGPT response was provided" };
  if (sender.tab?.url && !sender.tab.url.startsWith("https://chatgpt.com/")) return { ok: false, error: "Confirmation must come from the ChatGPT handoff tab" };
  if (handoff.sourceTabId == null) return { ok: false, error: "The original Mindscribe tab is unavailable" };

  let applied;
  try {
    applied = await chrome.tabs.sendMessage(handoff.sourceTabId, { type: "te-chatgpt-apply-result", id: handoff.id, text });
  } catch (_) {
    return { ok: false, error: "The original Mindscribe page was reloaded or closed; response was not applied" };
  }
  if (!applied?.ok) return { ok: false, error: applied?.error || "Mindscribe refused to overwrite the original field" };

  await chrome.storage.local.remove("te_chatgpt_pending_handoff");
  try {
    const source = await chrome.tabs.get(handoff.sourceTabId);
    await chrome.tabs.update(handoff.sourceTabId, { active: true });
    if (source.windowId != null) await chrome.windows.update(source.windowId, { focused: true });
  } catch (_) {}
  return { ok: true };
}

// ── Non-streaming (manual actions) ───────────────────────────────────────────
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "chatgpt-handoff") {
    openChatGPTHandoff(message.payload || {}, sender)
      .then(sendResponse)
      .catch(e => sendResponse({ ok: false, error: e?.message || "Could not open ChatGPT" }));
    return true;
  }
  if (message.type === "chatgpt-confirm-result") {
    completeChatGPTHandoff(message, sender)
      .then(sendResponse)
      .catch(e => sendResponse({ ok: false, error: e?.message || "Could not apply ChatGPT response" }));
    return true;
  }
  if (message.type !== "ollama") return;

  const tabId = sender.tab?.id ?? 0;
  controllers.get(tabId)?.abort();
  const ctrl = new AbortController();
  controllers.set(tabId, ctrl);

  const { messages, options = {} } = message.payload;

  (async () => {
    const backend = await getBackend();

    if (backend === "ollama") {
      const body = {
        model: "llama3.2:latest",
        messages,
        stream: false,
        options: {
          temperature: options.temperature ?? 0.3,
          ...(options.num_predict != null && options.num_predict !== 0 ? { num_predict: options.num_predict } : {}),
        },
      };
      try {
        const r = await fetch(OLLAMA_URL, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
          signal: ctrl.signal,
        });
        controllers.delete(tabId);
        if (r.ok) {
          const data = await r.json();
          sendResponse({ ok: true, text: data.message?.content || "" });
        } else {
          sendResponse({ ok: false, error: "Ollama " + r.status + " — is Ollama running?" });
        }
      } catch (e) {
        if (e.name === "AbortError") { controllers.delete(tabId); return; }
        controllers.delete(tabId);
        sendResponse({ ok: false, error: "Ollama not reachable — run: ollama serve" });
      }
      return;
    }

    // ── Groq path ────────────────────────────────────────────────────────────
    const keys = await getKeys();
    if (!keys.length) {
      controllers.delete(tabId);
      sendResponse({ ok: false, error: "No API key — add one in popup → API tab" });
      return;
    }

    const body = {
      model: message.payload.model || "llama-3.3-70b-versatile",
      messages,
      temperature: options.temperature ?? 0.3,
      ...(options.num_predict > 0 ? { max_tokens: options.num_predict } : {}),
      stream: false,
    };

    const startIdx = keyIndex;
    for (let i = 0; i < keys.length; i++) {
      const key = keys[(startIdx + i) % keys.length];
      try {
        const r = await fetch(GROQ_URL, {
          method: "POST",
          headers: { "Content-Type": "application/json", "Authorization": "Bearer " + key },
          body: JSON.stringify(body),
          signal: ctrl.signal,
        });
        if (r.ok) {
          const data = await r.json();
          controllers.delete(tabId);
          sendResponse({ ok: true, text: data.choices?.[0]?.message?.content || "" });
          return;
        }
        if (r.status === 429) {
          keyIndex = (startIdx + i + 1) % keys.length;
          if (i < keys.length - 1) continue;
          const wait = r.headers.get("retry-after") || r.headers.get("x-ratelimit-reset-requests") || "60";
          throw new Error("rate_limited:" + Math.ceil(Number(wait) || 60));
        }
        throw new Error("Groq " + r.status);
      } catch (e) {
        if (e.name === "AbortError") { controllers.delete(tabId); return; }
        if (i < keys.length - 1 && !e.message.startsWith("rate_limited")) continue;
        controllers.delete(tabId);
        sendResponse({ ok: false, error: e.message });
        return;
      }
    }
  })();

  return true;
});

// ── Streaming (auto-suggest + smart reply) ────────────────────────────────────
chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== "te-stream") return;

  let ctrl = null;

  port.onMessage.addListener(async (payload) => {
    ctrl?.abort();
    ctrl = new AbortController();

    const backend = await getBackend();
    const { messages, options = {} } = payload;

    if (backend === "ollama") {
      const body = {
        model: "llama3.2:latest",
        messages,
        stream: true,
        options: {
          temperature: options.temperature ?? 0.3,
          ...(options.num_predict != null && options.num_predict !== 0 ? { num_predict: options.num_predict } : {}),
        },
      };
      try {
        const resp = await fetch(OLLAMA_URL, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
          signal: ctrl.signal,
        });
        if (!resp.ok) {
          port.postMessage({ error: "Ollama " + resp.status + " — is Ollama running?" });
          return;
        }
        const reader = resp.body.getReader();
        const dec = new TextDecoder();
        let buf = "";
        while (true) {
          const { done, value } = await reader.read();
          if (done) { port.postMessage({ done: true }); return; }
          buf += dec.decode(value, { stream: true });
          const lines = buf.split("\n");
          buf = lines.pop();
          for (const line of lines) {
            const t = line.trim();
            if (!t) continue;
            try {
              const d = JSON.parse(t);
              if (d.done) { port.postMessage({ done: true }); return; }
              const token = d.message?.content;
              if (token) port.postMessage({ token });
            } catch (_) {}
          }
        }
      } catch (e) {
        if (e.name === "AbortError") return;
        port.postMessage({ error: "Ollama not reachable — run: ollama serve" });
      }
      return;
    }

    // ── Groq streaming path ───────────────────────────────────────────────────
    const keys = await getKeys();
    if (!keys.length) { port.postMessage({ error: "No API key — add one in popup → API tab" }); return; }

    const body = {
      model: payload.model || "llama-3.3-70b-versatile",
      messages,
      temperature: options.temperature ?? 0.3,
      ...(options.num_predict > 0 ? { max_tokens: options.num_predict } : {}),
      stream: true,
    };

    const startIdx = keyIndex;
    for (let i = 0; i < keys.length; i++) {
      const key = keys[(startIdx + i) % keys.length];
      try {
        const resp = await fetch(GROQ_URL, {
          method: "POST",
          headers: { "Content-Type": "application/json", "Authorization": "Bearer " + key },
          body: JSON.stringify(body),
          signal: ctrl.signal,
        });

        if (!resp.ok) {
          if (resp.status === 429) {
            keyIndex = (startIdx + i + 1) % keys.length;
            if (i < keys.length - 1) continue;
            const wait = resp.headers.get("retry-after") || resp.headers.get("x-ratelimit-reset-requests") || "60";
            port.postMessage({ error: "rate_limited:" + Math.ceil(Number(wait) || 60) });
            return;
          }
          port.postMessage({ error: "Groq " + resp.status });
          return;
        }

        const reader = resp.body.getReader();
        const dec    = new TextDecoder();
        let   buf    = "";
        while (true) {
          const { done, value } = await reader.read();
          if (done) { port.postMessage({ done: true }); return; }
          buf += dec.decode(value, { stream: true });
          const lines = buf.split("\n");
          buf = lines.pop();
          for (const line of lines) {
            const t = line.replace(/^data:\s*/, "").trim();
            if (!t || t === "[DONE]") {
              if (t === "[DONE]") { port.postMessage({ done: true }); return; }
              continue;
            }
            try {
              const d     = JSON.parse(t);
              const token = d.choices?.[0]?.delta?.content;
              if (token) port.postMessage({ token });
            } catch (_) {}
          }
        }
      } catch (e) {
        if (e.name === "AbortError") return;
        if (i < keys.length - 1) continue;
        port.postMessage({ error: e.message });
        return;
      }
    }
  });

  port.onDisconnect.addListener(() => ctrl?.abort());
});
