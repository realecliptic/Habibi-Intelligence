import { BODY_LIMIT, TEMPORARY_BODY_LIMIT, TEMPORARY_GENERATION_PATH } from './workspace-contract.ts';

export const MAX_ATTACHMENTS = 2;
export const ATTACHMENT_TEXT_BUDGET = 5_000;
export const UPLOAD_IMAGE_BYTES = 384 * 1024;
export const UPLOAD_IMAGE_BASE64_LIMIT = 4 * Math.ceil(UPLOAD_IMAGE_BYTES / 3);
export const DOCUMENT_EXTENSIONS = ['txt', 'md', 'csv', 'tsv', 'json', 'log', 'pdf', 'docx'] as const;
export const DOCUMENT_ACCEPT = DOCUMENT_EXTENSIONS.map((extension) => '.' + extension).join(',');
export const IMAGE_ACCEPT = 'image/jpeg,image/png,image/webp,image/gif,image/avif,image/heic,image/heif,.heic,.heif';
export const IMAGE_UPLOAD_LIMIT = 24 * 1024 * 1024;
export const DOCUMENT_UPLOAD_LIMIT = 10 * 1024 * 1024;

export type ImageAttachment = { kind: 'image'; name: string; data: string };
export type TextAttachment = { kind?: 'document'; name: string; text: string; truncated?: true };
export type ChatAttachment = ImageAttachment | TextAttachment;

export function attachmentTextCost(files: readonly ChatAttachment[]) {
  return files.reduce((total, file) => total + file.name.length + 32 + (file.kind === 'image' ? 0 : file.text.length), 0);
}

export function messageWithAttachments(text: string, files: readonly ChatAttachment[] = []) {
  if (!files.length) return text;
  const excerpts = files.map((file) => file.kind === 'image'
    ? 'Image attachment: ' + file.name
    : 'File: ' + file.name + '\n' + file.text + (file.truncated ? '\n[Excerpt ends here]' : ''));
  return [text || 'Please review the attachments.', ...excerpts].join('\n\n');
}

export function messageBodyLimit(path: string, method: string) {
  if (method !== 'POST') return BODY_LIMIT;
  if (path === TEMPORARY_GENERATION_PATH) return TEMPORARY_BODY_LIMIT + UPLOAD_IMAGE_BASE64_LIMIT;
  if (/^\/conversations(?:\/[^/]+\/messages)?$|^\/sharing\/[^/]+\/[^/]+\/messages$/u.test(path)) {
    return BODY_LIMIT + UPLOAD_IMAGE_BASE64_LIMIT;
  }
  return BODY_LIMIT;
}
