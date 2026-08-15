# Source Assimilation

Primary upstream is `NadirAliOfficial/mindscribe-ai`, currently inspected and integrated through commit `910657360720d82c6aba20256b8d7a57f5fde403`.

The fork deliberately keeps upstream's field detection, chat-context extraction, prompt construction, toolbar UI, Groq transport, and Ollama transport. The ChatGPT Web work is a small provider seam rather than a rewrite of `content.js`.

Local deviation on branch `chatgpt/chatgpt-web-assisted-v0`:

- adds `chatgpt-web` as an explicit backend;
- prepares the same Mindscribe action/smart-reply messages and hands them to a logged-in `chatgpt.com` tab;
- inserts only into an empty ChatGPT composer and never overwrites an existing draft;
- does not automatically submit the ChatGPT prompt;
- does not inspect or scrape ChatGPT assistant-message DOM;
- keeps the handoff pending until the human explicitly copies the chosen ChatGPT response and clicks **Apply copied response to Mindscribe**;
- imports only that explicitly copied clipboard text and refuses to overwrite a source field that changed after handoff;
- disables background auto-suggest while this assisted backend is active;
- keeps Groq/Ollama unchanged for automatic streaming.

Acceptance checks:

```text
node --check background.js
node --check content.js
node --check popup.js
node --check chatgpt_handoff.js
node test.js
node test_typoscore.js
node test_chatgpt_web_contract.js
git diff --check
```

The existing Torsionfield ScriptCat ConversationSurface remains a behaviour/reliability oracle for draft refusal, exact-conversation correlation, one-submit semantics, and unknown-outcome handling. Its automatic ChatGPT response extraction is intentionally not transplanted into this branch. The transplanted completion path is instead a human-confirmed clipboard handoff with revision-style source-field refusal.
