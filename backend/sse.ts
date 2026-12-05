export async function* serverEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  let pending = '';
  let lines: string[] = [];
  const reader = body.getReader();
  const decoder = new TextDecoder();
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      pending += decoder.decode(value, { stream: true });
      let end: number;
      while ((end = pending.indexOf('\n')) !== -1) {
        const line = pending.slice(0, end).replace(/\r$/u, '');
        pending = pending.slice(end + 1);
        if (line === '') {
          if (lines.length) yield lines.join('\n');
          lines = [];
        } else if (line.startsWith('data:')) {
          lines.push(line.slice(5).trimStart());
        }
      }
      if (pending.length + lines.reduce((size, line) => size + line.length, 0) > 64_000) throw new Error('Provider event too large');
    }
    pending += decoder.decode();
    if (pending.startsWith('data:')) lines.push(pending.slice(5).trimStart());
    if (lines.length) yield lines.join('\n');
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}
