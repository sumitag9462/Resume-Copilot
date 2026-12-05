import test from 'node:test';
import assert from 'node:assert/strict';
import { readChatStream } from '../src/api/readChatStream.js';
function fragments(parts) {
  return new ReadableStream({ start(c) { for (const part of parts) c.enqueue(part); c.close(); } });
}
test('every byte boundary preserves UTF-8 and complete events', async () => {
  const data = new TextEncoder().encode(': ping\r\n\r\ndata: {"text":"résumé"}\r\n\r\ndata: {"done":true}\n\n');
  for (let cut = 0; cut <= data.length; cut++) {
    let text = '';
    await readChatStream(fragments([data.slice(0, cut), data.slice(cut)]), s => text += s);
    assert.equal(text, 'résumé');
  }
});
for (const event of ['data: {', 'data: !\n\n', 'data: {"error":"failure"}\n\n']) {
  test('reject incomplete or invalid event ' + event.trim(), async () => {
    await assert.rejects(readChatStream(fragments([new TextEncoder().encode(event)]), () => {}));
  });
}
