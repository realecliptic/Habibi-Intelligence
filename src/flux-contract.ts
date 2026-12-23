export const LEGACY_FLUX_MODEL = '@cf/black-forest-labs/flux-1-schnell';
export const FLUX_MODEL = '@cf/black-forest-labs/flux-2-klein-4b';
export const FLUX_NAME = 'FLUX.2 Klein 4B';
// Keep the persisted usage category stable so limits still count both models.
export const FLUX_USAGE_PROVIDER = 'FLUX.1 Schnell';
export const LEGACY_FLUX_RELAY_PATH = '/__habibi/ai/flux';
export const FLUX_RELAY_PATH = '/__habibi/ai/flux-2';
export const FLUX_OUTPUT_SIZE = 1024;
export const FLUX_PROMPT_LIMIT = 2048;
export const FLUX_IMAGE_LIMIT = 2 * 1024 * 1024;
export const WORKERS_NEURON_BUDGET = 9500;
export const GEMMA_NEURON_RESERVATION = 200;
// Reserve for a 1024 × 1024 render plus both moderation checks and rounding.
export const FLUX_NEURON_RESERVATION = 200;

/** How many web photos FLUX gets to draw a named product, vehicle or place from. */
export const REFERENCE_LIMIT = 3;
/** Tells the Pi whether the web search it set aside was needed. */
export const REFERENCE_SEARCH_HEADER = 'X-HI-Image-Search';
/** The pages whose photos were used, as URI-encoded JSON. */
export const REFERENCE_SOURCES_HEADER = 'X-HI-Image-Sources';
export type ImageReferenceSource = { url: string; title: string };
/** `web` looks a named thing up first. `unavailable` refuses to guess one, because no search is left. Without either, FLUX draws from memory. */
export type ImageLookup = 'web' | 'unavailable';

const SAVED_IMAGE = 'Generated image';

/** The pages are kept in the text of the image reply, so they follow it through sharing, copies and exports. */
export function imageReplyText(sources: readonly { url: string }[]) {
  return [SAVED_IMAGE, ...sources.map(({ url }, index) => `[Source ${index + 1}](<${url}>)`)].join('\n');
}

export function imageReplySources(text: string) {
  return text.startsWith(SAVED_IMAGE + '\n')
    ? [...text.matchAll(/^\[Source \d\]\(<(https?:\/\/[^<>\s]+)>\)$/gmu)].slice(0, REFERENCE_LIMIT).map(([, url]) => url) : [];
}

export type GeneratedImage = { width: number; height: number; model?: typeof FLUX_MODEL; promptId?: string; data?: string };
export type ImageSettings = { configured: boolean; personal: boolean; guest: boolean; daily: number; guestDaily: number; sharedDaily: number };
export type ImageAnalytics = ImageSettings & { today: number; month: number; failed: number; guestToday: number; neurons: number; sharedNeurons: number };

export function imageIntent(input: string) {
  const text = input.trim();
  if (/^(?:(?:can|could|would) you\s+|please\s+)?(?:edit|retouch|modify|upscale|inpaint|outpaint)\s+(?:(?:this|the|my|that|an?|attached|uploaded)\s+)*(?:image|photo|picture)\b/iu.test(text)) return 'edit';
  if (/\b(?:in|using|with)\s+(?:css|html|svg|ascii|python|javascript)\b|\b(?:code|script|markup)\s+(?:for|to)\b/iu.test(text)) return;
  return /^(?:(?:can|could|would) you\s+|please\s+)?(?:(?:generate|create|make|draw|paint|render|design)\s+(?:me\s+)?(?:(?:an?|the|one|new)\s+)?(?:image|picture|illustration|painting|drawing|photo|poster|logo|wallpaper)\b|draw\s+(?:me\s+)?(?:an?|the)\s+[^\n]+|(?:wygeneruj|stwórz|narysuj)\s+(?:(?:mi|nowy)\s+)?(?:obraz|obrazek|ilustrację|plakat|logo)\b)/iu.test(text)
    ? 'generate' : undefined;
}

export function validFluxPrompt(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= FLUX_PROMPT_LIMIT &&
    !/[\uD800-\uDFFF]/u.test(value) && !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/u.test(value);
}

export function fluxImageSize(bytes: Uint8Array) {
  const end = bytes.length - 2;
  if (bytes.length < 16 || bytes.length > FLUX_IMAGE_LIMIT ||
      bytes[0] !== 255 || bytes[1] !== 216 || bytes[end] !== 255 || bytes[end + 1] !== 217) return;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let dimensions: { width: number; height: number } | undefined;
  for (let offset = 2; offset + 4 < end;) {
    if (bytes[offset] !== 255) return;
    const marker = bytes[offset + 1];
    const length = view.getUint16(offset + 2);
    if (length < 2 || offset + 2 + length >= end) return;
    if ([192, 193, 194].includes(marker)) {
      if (length < 8) return;
      const height = view.getUint16(offset + 5);
      const width = view.getUint16(offset + 7);
      if (!width || !height || width > 2048 || height > 2048) return;
      dimensions = { width, height };
    }
    if (marker === 218) return dimensions;
    offset += 2 + length;
  }
}

export function fluxNeuronEstimate({width, height}: {width: number; height: number}, looked = false) {
  // A lookup adds two short Gemma answers, up to five photos to choose from and up to three FLUX inputs.
  return Math.ceil((looked ? 65 : 25) + 26.05 * Math.ceil(width / 512) * Math.ceil(height / 512));
}
