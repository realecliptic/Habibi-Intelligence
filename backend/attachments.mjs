import {
  attachmentTextCost, DOCUMENT_EXTENSIONS, MAX_ATTACHMENTS, UPLOAD_IMAGE_BASE64_LIMIT, UPLOAD_IMAGE_BYTES,
} from '../src/attachment-contract.ts';
import { MESSAGE_LIMIT } from '../src/workspace-contract.ts';
import { WorkspaceError } from './storage.mjs';

const invalid = () => { throw new WorkspaceError(400, 'invalid_attachment'); };
const safeName = (name) => typeof name === 'string' && name.trim() && name.length <= 100 &&
  name.isWellFormed() && !/[\p{Cc}/\\]/u.test(name);

function validJpeg(bytes) {
  if (bytes.length < 16 || bytes.readUInt16BE(0) !== 0xffd8 || bytes.readUInt16BE(bytes.length - 2) !== 0xffd9) return false;
  let offset = 2;
  while (offset + 4 <= bytes.length && bytes[offset] === 0xff) {
    const marker = bytes[offset + 1];
    const length = bytes.readUInt16BE(offset + 2);
    if (length < 2 || offset + 2 + length > bytes.length) return false;
    if (marker === 0xc0 || marker === 0xc2) {
      if (length < 8) return false;
      const height = bytes.readUInt16BE(offset + 5);
      const width = bytes.readUInt16BE(offset + 7);
      return width > 0 && height > 0 && width <= 1600 && height <= 1600;
    }
    offset += 2 + length;
  }
  return false;
}

export function validatedImage(item) {
  if (!safeName(item?.name) || typeof item.data !== 'string' || item.data.length > UPLOAD_IMAGE_BASE64_LIMIT ||
      item.data.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/u.test(item.data)) invalid();
  const bytes = Buffer.from(item.data, 'base64');
  if (bytes.length > UPLOAD_IMAGE_BYTES || bytes.toString('base64') !== item.data || !validJpeg(bytes)) invalid();
  return { kind: 'image', name: item.name, data: item.data };
}

export function validatedAttachments(value) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > MAX_ATTACHMENTS ||
      value.filter((item) => item?.kind === 'image').length > 1) invalid();
  return value.map((item) => {
    if (item?.kind === 'image') return validatedImage(item);
    if (!safeName(item?.name) || !DOCUMENT_EXTENSIONS.includes(item.name.split('.').at(-1).toLowerCase()) ||
        ![undefined, 'document'].includes(item.kind) || typeof item.text !== 'string' ||
        !item.text.trim() || !item.text.isWellFormed() || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/u.test(item.text)) invalid();
    return { name: item.name, text: item.text, ...(item.truncated === true && { truncated: true }) };
  });
}

export function validateAttachedText(value, files) {
  if (typeof value !== 'string' || !value.isWellFormed() || (!value.trim() && !files.length) ||
      value.trim().length + attachmentTextCost(files) > MESSAGE_LIMIT) {
    throw new WorkspaceError(400, 'invalid_text');
  }
  return value.trim();
}
