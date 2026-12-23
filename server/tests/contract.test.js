const test = require('node:test');
const assert = require('node:assert');
test('health returns ok', async () => {
  const r = await fetch('https://krikbuzz-live-synb.onrender.com/api/health');
  const d = await r.json(); assert.equal(d.status, 'ok');
});
test('balls have seq', async () => {
  const r = await fetch('https://krikbuzz-live-synb.onrender.com/api/matches/demo/balls?since=0');
  const d = await r.json(); assert.ok(Array.isArray(d.balls));
  if (d.balls.length) assert.ok(typeof d.balls[0].seq === 'number');
});
test('ask refuses future', async () => {
  const r = await fetch('https://krikbuzz-live-synb.onrender.com/api/matches/demo/ask', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({question:'who will win tomorrow?'}) });
  const d = await r.json(); assert.ok(d.answer.toLowerCase().includes("don't have"));
});