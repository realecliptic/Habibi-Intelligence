export const FILE_FORMATS = ['txt', 'md', 'docx', 'pdf', 'pptx', 'xlsx', 'csv', 'json', 'yaml', 'html', 'css', 'py', 'js', 'ts', 'sql', 'zip'] as const;
export type FileFormat = typeof FILE_FORMATS[number];

export const FILE_LIMIT = 2 * 1024 * 1024;
export const FILE_JOB_LIMIT = 5 * 1024 * 1024;
export const FILES_PER_JOB = 5;

export const FILE_MIME: Record<FileFormat, string> = {
  txt: 'text/plain', md: 'text/markdown', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pdf: 'application/pdf', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', csv: 'text/csv', json: 'application/json',
  yaml: 'application/yaml', html: 'text/html', css: 'text/css', py: 'text/plain', js: 'text/javascript',
  ts: 'text/plain', sql: 'text/plain', zip: 'application/zip',
};

export type GeneratedFile = { id: string; name: string; format: FileFormat; size: number; data?: string };

const request = /^(?:(?:please|(?:can|could|would) you)\s+)*(?:create|make|generate|produce|prepare|give|build|save|export|convert|turn|download|write)\b/iu;
const instruction = /^Create file \(\.([a-z]+)\):\s*/iu;
const formats: [FileFormat, RegExp][] = [
  ['docx', /\b(?:docx|word document|microsoft word)\b/iu], ['pptx', /\b(?:pptx|powerpoint|presentation|slide deck)\b/iu],
  ['xlsx', /\b(?:xlsx|spreadsheet|excel workbook)\b/iu], ['pdf', /\bpdf\b/iu], ['csv', /\bcsv\b/iu],
  ['json', /\bjson\s+file\b/iu], ['yaml', /\bya?ml\s+file\b/iu], ['md', /\bmarkdown\s+file\b/iu],
  ['txt', /\b(?:text file|plain text file)\b/iu], ['py', /\bpython\s+file\b/iu],
  ['js', /\bjavascript\s+file\b/iu], ['ts', /\btypescript\s+file\b/iu], ['sql', /\bsql\s+file\b/iu],
  ['html', /\bhtml\s+file\b/iu], ['css', /\bcss\s+file\b/iu], ['zip', /\bzip\b/iu],
];

export function fileFormat(value: unknown): value is FileFormat {
  return typeof value === 'string' && FILE_FORMATS.some((format) => format === value);
}

export function fileInstruction(format: FileFormat, input: string) {
  return `Create file (.${format}): ${input.replace(instruction, '').trimStart()}`;
}

export function fileRequest(text: string) {
  const prompt = text.trim();
  const selected = instruction.exec(prompt);
  const format = selected?.[1].toLowerCase();
  if (selected && fileFormat(format)) return { formats: [format], prompt: prompt.slice(selected[0].length) };
  const action = request.exec(prompt);
  if (!action) return;
  const target = prompt.slice(action[0].length).trim();
  const destination = /\b(?:as|into)\s+(.+)$/iu.exec(target)?.[1] ??
    (/\b(?:export|save|convert)\b/iu.test(action[0]) ? /\bto\s+(.+)$/iu.exec(target)?.[1] : undefined);
  const descriptor = [target, destination].filter(Boolean)
    .map((part) => part!.split(/\b(?:about|that|which|of|from|using|with|to)\b/iu)[0]).join(' ');
  if (!destination && /\b(?:parser|interpreter|library|converter|viewer|renderer|reader)\b/iu.test(descriptor) &&
    !/\b(?:downloadable|files?)\b/iu.test(descriptor)) return;
  const explicit = FILE_FORMATS.filter((extension) => new RegExp(`\\.${extension}\\b`, 'iu').test(descriptor));
  const named = formats.filter(([, pattern]) => pattern.test(descriptor)).map(([extension]) => extension);
  const options = [...new Set([...explicit, ...named])];
  if (options.includes('zip')) return { formats: ['zip' as const], prompt };
  if (options.length) return { formats: options, prompt };
  if (/^(?:me\s+)?(?:(?:a|an|the|this|my)\s+)?(?:downloadable\s+)?(?:document|file)\b/iu.test(target)) {
    return { formats: ['docx' as const], prompt };
  }
}
