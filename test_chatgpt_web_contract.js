const fs = require('fs');
const assert = require('assert');

const content = fs.readFileSync('content.js', 'utf8');
const bg = fs.readFileSync('background.js', 'utf8');
const bridge = fs.readFileSync('chatgpt_handoff.js', 'utf8');
const manifest = JSON.parse(fs.readFileSync('manifest.json', 'utf8'));

assert(content.includes('CFG.modelBackend === "chatgpt-web"'), 'content script must route explicit actions to ChatGPT Web');
assert(content.includes('CFG.modelBackend !== "chatgpt-web"'), 'auto-suggest must be disabled in assisted mode');
assert(bg.includes('message.type === "chatgpt-handoff"'), 'background must accept ChatGPT handoffs');
assert(manifest.content_scripts.some(x => (x.js || []).includes('chatgpt_handoff.js') && (x.matches || []).includes('https://chatgpt.com/*')), 'manifest must load ChatGPT handoff bridge');

for (const forbidden of [/data-message-author-role/i, /backend-api/i, /api\/auth\/session/i, /\.click\s*\(/, /requestSubmit\s*\(/, /form\.submit\s*\(/]) {
  assert(!forbidden.test(bridge), `bridge contains forbidden automatic extraction/submission pattern: ${forbidden}`);
}

const draftGuard = bridge.indexOf('if (composerText(composer))');
const insert = bridge.indexOf('if (!insertPrompt(composer, pending.prompt))');
assert(draftGuard >= 0 && insert > draftGuard, 'draft refusal must happen before prompt insertion');
assert(bridge.includes('Mindscribe does not read ChatGPT output.'), 'bridge must make its output-extraction boundary visible');
assert(bridge.includes('5 * 60 * 1000'), 'pending handoffs must expire');

console.log('ChatGPT Web assisted-mode contract: PASS');
