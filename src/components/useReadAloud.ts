import { useContext, useEffect, useRef, useState } from 'react';
import { WorkspaceLanguage } from '../workspace-language';
import { speechActivity, speechParts, speechTranslationParts, spokenText, useSpeechLanguage } from '../speech';
import { SPEECH_TRANSLATION_PATH } from '../speech-contract';
import { workspaceRequest } from '../useWorkspace';

// Some systems still label Norwegian and Filipino voices with older codes.
const voiceAliases: Partial<Record<string, string>> = { nb: 'no', fil: 'tl', he: 'iw', id: 'in' };

export function useReadAloud() {
  const language = useSpeechLanguage();
  const languageCode = useContext(WorkspaceLanguage);
  const queue = useRef<SpeechSynthesisUtterance[]>([]);
  const activeReply = useRef<string | number | null>(null);
  const translation = useRef<AbortController | null>(null);
  const lastTranslation = useRef<{ source: string; language: string; text: string } | null>(null);
  const [reading, setReading] = useState<string | number | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [failed, setFailed] = useState<'translation' | 'playback' | 'voice' | null>(null);
  const supported = typeof window.speechSynthesis?.speak === 'function' && typeof window.SpeechSynthesisUtterance === 'function';

  function cancel() {
    translation.current?.abort();
    translation.current = null;
    const hadSpeech = queue.current.length > 0;
    queue.current = [];
    activeReply.current = null;
    if (hadSpeech) window.speechSynthesis.cancel();
  }

  function stop() {
    cancel();
    setReading(null);
    setPreparing(false);
  }

  useEffect(() => {
    stop();
    setFailed(null);
    speechActivity.addEventListener('dictating', stop);
    window.addEventListener('pagehide', stop);
    return () => {
      speechActivity.removeEventListener('dictating', stop);
      window.removeEventListener('pagehide', stop);
      cancel();
      lastTranslation.current = null;
    };
  }, [language]);

  async function toggle(reply: string | number, content: HTMLElement) {
    const wasReading = activeReply.current === reply;
    stop();
    setFailed(null);
    if (wasReading) return;

    const source = spokenText(content).trim();
    if (!source) return;
    speechActivity.dispatchEvent(new Event('reading'));
    const synth = window.speechSynthesis;
    const base = language.split('-')[0]!;
    const matches = (voice: SpeechSynthesisVoice) => {
      const spoken = voice.lang.split(/[-_]/u)[0]!;
      return spoken === base || spoken === voiceAliases[base];
    };
    // An empty list only means the browser hasn't reported its voices yet.
    const installed = synth.getVoices();
    if (installed.length && !installed.some(matches)) { setFailed('voice'); return; }
    const cached = lastTranslation.current;
    let text: string;
    if (cached?.source === source && cached.language === language) {
      text = cached.text;
    } else {
      const controller = new AbortController();
      translation.current = controller;
      activeReply.current = reply;
      setReading(reply);
      setPreparing(true);
      try {
        // WebKit requires a synchronous speech call from the tap before async playback.
        const silence = new SpeechSynthesisUtterance(' ');
        silence.lang = language;
        silence.volume = 0;
        synth.speak(silence);
        const translated = [];
        for (const part of speechTranslationParts(source)) {
          const result = await workspaceRequest<{ text: string }>(SPEECH_TRANSLATION_PATH, 'POST',
            { text: part, language: languageCode }, controller.signal);
          controller.signal.throwIfAborted();
          if (!result.text?.trim()) throw new Error('Empty translation');
          translated.push(result.text);
        }
        text = translated.join('\n');
        lastTranslation.current = { source, language, text };
      } catch {
        if (!controller.signal.aborted) {
          stop();
          setFailed('translation');
        }
        return;
      }
      translation.current = null;
      setPreparing(false);
    }

    const parts = speechParts(text, language);
    if (!parts.length) { stop(); return; }
    const voices = synth.getVoices().filter((voice) => voice.localService);
    const localVoice = voices.find((voice) => voice.lang === language) ??
      voices.find(matches);
    const utterances = parts.map((part) => {
      const utterance = new SpeechSynthesisUtterance(part);
      utterance.lang = language;
      if (localVoice) utterance.voice = localVoice;
      return utterance;
    });
    const fail = () => {
      if (queue.current !== utterances) return;
      cancel();
      setReading(null);
      setFailed('playback');
    };
    utterances.forEach((utterance) => { utterance.onerror = fail; });
    utterances.at(-1)!.onend = () => {
      if (queue.current !== utterances) return;
      queue.current = [];
      activeReply.current = null;
      setReading(null);
    };
    queue.current = utterances;
    activeReply.current = reply;
    setReading(reply);
    try {
      for (const utterance of utterances) {
        if (queue.current !== utterances) break;
        synth.speak(utterance);
      }
    } catch {
      fail();
    }
  }

  return { supported, reading, preparing, failed, stop, toggle };
}
