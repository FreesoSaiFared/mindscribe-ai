const fs = require('fs');
const assert = require('assert');

const content = fs.readFileSync('content.js', 'utf8');
const bg = fs.readFileSync('background.js', 'utf8');
const bridge = fs.readFileSync('chatgpt_handoff.js', 'utf8');
const manifest = JSON.parse(fs.readFileSync('manifest.json', 'utf8'));

assert(content.includes('CFG.modelBackend === "chatgpt-web"'), 'explicit actions must route to ChatGPT Web');
assert(content.includes('CFG.modelBackend !== "chatgpt-web"'), 'auto-suggest must stay disabled');
assert(bg.includes('message.type === "chatgpt-handoff"'), 'background must accept handoffs');
assert(bg.includes('message.type === "chatgpt-confirm-result"'), 'background must accept explicit human confirmation');
assert(content.includes('message?.type !== "te-chatgpt-apply-result"'), 'source page must accept confirmed result write-back');
assert(content.includes('current !== pending.originalText'), 'source field must refuse overwrite after local change');
assert(manifest.permissions.includes('clipboardRead'), 'explicit copy-confirm flow needs clipboardRead permission');
assert(manifest.content_scripts.some(x => (x.js || []).includes('chatgpt_handoff.js') && (x.matches || []).includes('https://chatgpt.com/*')), 'manifest must load ChatGPT handoff bridge');

for (const forbidden of [/data-message-author-role/i, /backend-api/i, /api\/auth\/session/i, /\.click\s*\(/, /requestSubmit\s*\(/, /form\.submit\s*\(/]) {
  assert(!forbidden.test(bridge), `bridge contains automatic extraction/submission pattern: ${forbidden}`);
}

const draftGuard = bridge.indexOf('if (composerText(composer))');
const insert = bridge.indexOf('if (!insertPrompt(composer, pending.prompt))');
assert(draftGuard >= 0 && insert > draftGuard, 'draft refusal must happen before prompt insertion');
assert(bridge.includes('Apply copied response to Mindscribe'), 'bridge must expose an explicit confirmation action');
assert(bridge.includes('navigator.clipboard.readText()'), 'confirmation must import only user-copied text');
assert(bridge.includes('awaiting-manual-result'), 'handoff must persist until human confirmation');
assert(bridge.includes('HANDOFF_MAX_AGE_MS'), 'pending handoffs must expire');

console.log('ChatGPT Web human-confirmed handoff contract: PASS');
