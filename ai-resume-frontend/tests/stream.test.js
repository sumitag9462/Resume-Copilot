import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultUrlTransform } from 'react-markdown';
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
for (const event of ['data: {', 'data: !\n\n', 'data: {"error":"failure"}\n\n', 'data: {"text":123}\n\n', '']) {
  test('reject incomplete or invalid event ' + (event.trim() || '<empty>'), async () => {
    await assert.rejects(readChatStream(fragments([new TextEncoder().encode(event)]), () => {}));
  });
}
test('reader cancellation propagates interruption', async () => {
  const body = new ReadableStream({ start(controller) { controller.error(new DOMException('Stopped','AbortError')); } });
  await assert.rejects(readChatStream(body,()=>{}), {name:'AbortError'});
});
test('combined text and done event delivers final chunk before completing', async () => {
  const payload = new TextEncoder().encode('data: {"text":"Hello "}\n\ndata: {"text":"world","done":true}\n\n');
  let received = '';
  await readChatStream(fragments([payload]), chunk => { received += chunk; });
  assert.equal(received, 'Hello world');
});
test('react-markdown defaultUrlTransform blocks javascript/data URIs and keeps safe https links', () => {
  assert.equal(defaultUrlTransform('javascript:alert(1)'), '');
  assert.equal(defaultUrlTransform('vbscript:msgbox(1)'), '');
  assert.equal(defaultUrlTransform('data:text/html,<script>alert(1)</script>'), '');
  assert.equal(defaultUrlTransform('https://example.com/portfolio'), 'https://example.com/portfolio');
});
