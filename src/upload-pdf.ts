import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

GlobalWorkerOptions.workerSrc = workerUrl;

export async function pdfText(file: File, budget: number): Promise<{ text: string; truncated: boolean }> {
  const task = getDocument({ data: await file.arrayBuffer(), useSystemFonts: false, useWasm: false,
    disableFontFace: true, disableRange: true, disableAutoFetch: true, isOffscreenCanvasSupported: false });
  const deadline = window.setTimeout(() => { void task.destroy().catch(() => undefined); }, 15000);
  try {
    const document = await task.promise;
    const pages = Math.min(document.numPages, 30);
    let text = '';
    for (let number = 1; number <= pages; number += 1) {
      const page = await document.getPage(number);
      const { items } = await page.getTextContent();
      const content = items.map((item) => 'str' in item ? item.str + (item.hasEOL ? '\n' : ' ') : '').join('').trim();
      if (content) text += `Page ${number}\n${content}\n\n`;
      if (text.length > budget) return { text, truncated: true };
    }
    return { text, truncated: pages < document.numPages };
  } catch {
    throw new Error('This PDF could not be read. Check whether it is password protected or try a smaller file.');
  } finally {
    window.clearTimeout(deadline);
    await task.destroy().catch(() => undefined);
  }
}
