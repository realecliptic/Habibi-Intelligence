import { useContext } from 'react';
import { WorkspaceLanguage } from './workspace-language';
import { LANGUAGE_DETAILS } from './workspace-contract';
import { SPEECH_TRANSLATION_LIMIT } from './speech-contract';

export const speechActivity = new EventTarget();

export function useSpeechLanguage() {
  return LANGUAGE_DETAILS[useContext(WorkspaceLanguage)].locale;
}

interface RecognitionResult {
  isFinal: boolean;
  0?: { transcript: string };
}

export interface DictationRecognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onresult: ((event: { resultIndex: number; results: ArrayLike<RecognitionResult> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

type RecognitionConstructor = new () => DictationRecognition;
export function recognitionConstructor() {
  const browser = window as Window & {
    SpeechRecognition?: RecognitionConstructor;
    webkitSpeechRecognition?: RecognitionConstructor;
  };
  return browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
}

const block = 'p, h1, h2, h3, h4, h5, h6, li, blockquote, pre, figcaption, tr, td, th, br';

export function spokenText(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? '';
  if (!(node instanceof HTMLElement)) return '';
  if (node.classList.contains('katex')) return node.querySelector('annotation')?.textContent ?? '';
  if (node.hidden || node.getAttribute('aria-hidden') === 'true' || 'speechSkip' in node.dataset) return '';
  const content = Array.from(node.childNodes, spokenText).join('');
  return node.matches(block) ? content + '\n' : content;
}

export function speechParts(text: string, language: string): string[] {
  const cleaned = text.replace(/\s+/gu, ' ').trim();
  const sentences = typeof Intl.Segmenter === 'function'
    ? new Intl.Segmenter(language, { granularity: 'sentence' }).segment(cleaned)
    : [{ segment: cleaned }];
  const parts: string[] = [];
  for (const { segment } of sentences) {
    // Short utterances avoid browsers stopping partway through long replies.
    parts.push(...(segment.match(/.{1,220}(?:\s|$)|.{1,220}/gu) ?? []).map((part) => part.trim()).filter(Boolean));
  }
  return parts;
}

export function speechTranslationParts(text: string): string[] {
  const parts = [];
  let remaining = text.trim();
  while (remaining.length > SPEECH_TRANSLATION_LIMIT) {
    const limit = remaining.slice(0, SPEECH_TRANSLATION_LIMIT);
    const newline = limit.lastIndexOf('\n');
    const space = limit.lastIndexOf(' ');
    const split = newline >= limit.length * 0.8 ? newline
      : space >= limit.length * 0.8 ? space : /[\uD800-\uDBFF]$/u.test(limit) ? limit.length - 1 : limit.length;
    parts.push(remaining.slice(0, split));
    remaining = remaining.slice(split).trimStart();
  }
  if (remaining) parts.push(remaining);
  return parts;
}
