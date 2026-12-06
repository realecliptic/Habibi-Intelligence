import { useEffect, useRef, useState } from 'react';
import { speechActivity, speechParts, spokenText, useSpeechLanguage } from '../speech';

export function useReadAloud() {
  const language = useSpeechLanguage();
  const queue = useRef<SpeechSynthesisUtterance[]>([]);
  const activeReply = useRef<string | number | null>(null);
  const [reading, setReading] = useState<string | number | null>(null);
  const [failed, setFailed] = useState(false);
  const supported = typeof window.speechSynthesis?.speak === 'function' && typeof window.SpeechSynthesisUtterance === 'function';

  function cancel() {
    const hadSpeech = queue.current.length > 0;
    queue.current = [];
    activeReply.current = null;
    if (hadSpeech) window.speechSynthesis.cancel();
  }

  function stop() {
    cancel();
    setReading(null);
  }

  useEffect(() => {
    setReading(null);
    speechActivity.addEventListener('dictating', stop);
    window.addEventListener('pagehide', stop);
    return () => {
      speechActivity.removeEventListener('dictating', stop);
      window.removeEventListener('pagehide', stop);
      cancel();
    };
  }, [language]);

  function toggle(reply: string | number, content: HTMLElement) {
    const wasReading = activeReply.current === reply;
    cancel();
    setReading(null);
    setFailed(false);
    if (wasReading) return;

    const parts = speechParts(spokenText(content), language);
    if (!parts.length) return;
    speechActivity.dispatchEvent(new Event('reading'));
    const synth = window.speechSynthesis;
    const voices = synth.getVoices().filter((voice) => voice.localService);
    const localVoice = voices.find((voice) => voice.lang === language) ??
      voices.find((voice) => voice.lang.split('-')[0] === language.split('-')[0]);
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
      setFailed(true);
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

  return { supported, reading, failed, stop, toggle };
}
