# Mindscribe AI

AI-powered Chrome extension for smart replies and text enhancement — works across Fiverr, LinkedIn, WhatsApp, Telegram, Discord, Slack, Messenger, Instagram DMs, and any text field on the web. Backends: Groq, local Ollama, and an assisted ChatGPT Web handoff mode.

## Features

### Smart Reply (💬)
Reads the conversation context and generates a tailored reply with one click. Appears only on chat/messaging pages — never on irrelevant pages.

Supported platforms:
- Fiverr Inbox
- LinkedIn Messaging
- WhatsApp Web
- Telegram Web
- Discord (channels & DMs)
- Slack
- Facebook Messenger
- Instagram DMs

Reply length, tone, and content adapt to the conversation automatically. Short client messages get short replies; long detailed messages get full contextual responses. Tone adjusts by platform — professional for LinkedIn/Fiverr, conversational for WhatsApp/Discord.

### Text Enhancement
Select any text on any website and get instant AI-powered rewrites:
- Improve — cleaner phrasing, same meaning
- Rewrite — fresh take, same intent
- Proofread — fix grammar and spelling
- Formal / Casual / Concise modes
- Translate & Reply — detect language, reply in kind

### Smart Autocomplete
Suggests completions as you type based on context.

## ChatGPT Web assisted mode

Choose **ChatGPT Web** under Backend to use your existing logged-in `chatgpt.com` session without an API key. Mindscribe prepares the same action/smart-reply prompt, opens or focuses ChatGPT, and inserts it into an empty ChatGPT composer. It deliberately **does not press Send and does not inspect or scrape assistant-message DOM**. Review and send the prompt yourself. When ChatGPT finishes, use ChatGPT's normal **Copy** action and then click **Apply copied response to Mindscribe** in the handoff panel. That explicit human confirmation reads only the clipboard text you chose to copy and writes it back to the original field. If that field changed meanwhile, Mindscribe refuses to overwrite it. Existing ChatGPT drafts are never overwritten. Auto-suggest stays disabled in this assisted backend so typing cannot create surprise handoffs.

Groq and Ollama remain the fully automatic/streaming backends.

## Setup

1. Clone this repo
2. Go to `chrome://extensions/` (or `brave://extensions/`)
3. Enable **Developer Mode** → **Load unpacked** → select this folder
4. Open the extension popup and paste your [Groq API key](https://console.groq.com) (free)

## Configuration

Open the extension popup to set:
- Groq API key (up to 3 keys, auto-rotated on rate limit)
- Reply tone: Auto / Professional / Friendly / Casual
- Backend: Groq / Ollama / ChatGPT Web (assisted)
- Model selection applies to API/local backends; ChatGPT Web uses the model selected in the ChatGPT UI

## License

MIT

