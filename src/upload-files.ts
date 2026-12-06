import {
  DOCUMENT_EXTENSIONS, DOCUMENT_UPLOAD_LIMIT, IMAGE_UPLOAD_LIMIT, UPLOAD_IMAGE_BYTES,
  type ImageAttachment, type TextAttachment,
} from './attachment-contract';

function displayName(file: File) {
  const name = file.name.replace(/[\p{Cc}/\\]/gu, '').trim();
  const extension = name.slice(name.lastIndexOf('.'));
  return name.length <= 100 ? name : name.slice(0, 100 - Math.min(12, extension.length)) + extension.slice(-12);
}

function imageFrom(file: File) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => { URL.revokeObjectURL(url); resolve(image); };
    image.onerror = () => { URL.revokeObjectURL(url); reject(new Error('This image could not be opened. Try JPEG, PNG or WebP.')); };
    image.src = url;
  });
}

export async function prepareImage(file: File): Promise<ImageAttachment> {
  if (file.size > IMAGE_UPLOAD_LIMIT) throw new Error('Choose an image under 24 MB.');
  if (file.type === 'image/svg+xml' || /\.svgz?$/iu.test(file.name)) throw new Error('Choose a photo or a supported raster image.');
  const image = await imageFrom(file);
  if (image.naturalWidth * image.naturalHeight > 64_000_000) throw new Error('This image has too many pixels. Resize it and try again.');
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  if (!context) throw new Error('This browser could not resize the image.');
  for (const [edge, quality] of [[1440, .85], [1440, .72], [1100, .78], [900, .72]]) {
    const scale = Math.min(1, edge / Math.max(image.naturalWidth, image.naturalHeight));
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const url = canvas.toDataURL('image/jpeg', quality);
    const data = url.slice('data:image/jpeg;base64,'.length);
    const bytes = data.length / 4 * 3 - (data.endsWith('==') ? 2 : Number(data.endsWith('=')));
    if (url.startsWith('data:image/jpeg;base64,') && bytes <= UPLOAD_IMAGE_BYTES) {
      return { kind: 'image', name: displayName(file) || 'Photo.jpg', data };
    }
  }
  throw new Error('This image is too large after resizing. Try a smaller image.');
}

const wordNamespace = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const strictWordNamespace = 'http://purl.oclc.org/ooxml/wordprocessingml/main';

async function docxText(file: File) {
  const { unzipSync } = await import('fflate');
  const archive = unzipSync(new Uint8Array(await file.arrayBuffer()), {
    filter: (entry) => entry.name === 'word/document.xml' && entry.originalSize > 0 && entry.originalSize <= 4 * 1024 * 1024 &&
      entry.size <= file.size,
  });
  if (!archive['word/document.xml']) throw new Error('This Word document is unreadable or too complex.');
  const xml = new TextDecoder('utf-8', { fatal: true }).decode(archive['word/document.xml']);
  if (/<!DOCTYPE|<!ENTITY/iu.test(xml)) throw new Error('This Word document is unreadable or too complex.');
  const document = new DOMParser().parseFromString(xml, 'application/xml');
  const namespace = document.documentElement.namespaceURI;
  if (namespace !== wordNamespace && namespace !== strictWordNamespace) throw new Error('This Word document is unreadable or too complex.');
  return Array.from(document.getElementsByTagNameNS(namespace, 'p'), (paragraph) =>
    Array.from(paragraph.getElementsByTagNameNS(namespace, 't'), (span) => span.textContent).join('')).join('\n');
}

export async function prepareDocument(file: File, budget: number): Promise<TextAttachment> {
  const extension = file.name.split('.').at(-1)?.toLowerCase();
  if (!DOCUMENT_EXTENSIONS.some((type) => type === extension)) throw new Error('Choose a PDF, Word document, or supported text file.');
  if (file.size > DOCUMENT_UPLOAD_LIMIT) throw new Error('Choose a document under 10 MB.');
  const name = displayName(file);
  const remaining = budget - name.length - 32;
  if (remaining < 1) throw new Error('There is no room for another document excerpt in this message.');
  let extracted: { text: string; truncated?: boolean };
  if (extension === 'pdf') {
    const { pdfText } = await import('./upload-pdf');
    extracted = await pdfText(file, remaining);
  } else {
    const decoder = new TextDecoder('utf-8', { fatal: true });
    const text = extension === 'docx' ? await docxText(file) : decoder.decode(await file.arrayBuffer());
    extracted = { text };
  }
  const text = extracted.text.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/gu, ' ').trim();
  if (!text) throw new Error(extension === 'pdf' ? 'This PDF has no readable text. For a scan, upload an image of the page.' : 'This file does not contain readable text.');
  const excerpt = text.slice(0, remaining).replace(/[\uD800-\uDBFF]$/u, '').trimEnd();
  if (!excerpt) throw new Error('There is no room for another document excerpt in this message.');
  return { kind: 'document', name, text: excerpt, ...((extracted.truncated || text.length > remaining) && { truncated: true }) };
}
