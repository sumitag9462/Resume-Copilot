// The transport may split a UTF-8 character, JSON value, or event delimiter.
export async function readChatStream(body, onText) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let pending = '';
  try {
    while (true) {
      const { value, done } = await reader.read();
      pending += done ? decoder.decode() : decoder.decode(value, { stream: true });
      let delimiter;
      while ((delimiter = /\r?\n\r?\n/.exec(pending))) {
        const block = pending.slice(0, delimiter.index);
        pending = pending.slice(delimiter.index + delimiter[0].length);
        const data = block.split(/\r?\n/).filter(line => line.startsWith('data:'))
          .map(line => line.slice(5).trimStart()).join('\n');
        if (!data) continue;
        const event = JSON.parse(data);
        if (event.error) throw new Error(event.error);
        if (typeof event.text === 'string' && event.text.length > 0) {
          onText(event.text);
        }
        if (event.done === true) return;
        if (typeof event.text !== 'string') throw new Error('Invalid stream event.');
      }
      if (done) throw new Error('Connection ended before the reply was complete.');
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
