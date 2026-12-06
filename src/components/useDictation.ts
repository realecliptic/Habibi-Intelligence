import { useLayoutEffect, useRef, useState } from 'react';
import { recognitionConstructor, speechActivity, useSpeechLanguage, type DictationRecognition } from '../speech';

const errors: Record<string, string> = {
  'not-allowed': 'Microphone access was denied. Check your browser permissions or use keyboard dictation.',
  'service-not-allowed': 'Voice dictation is unavailable. Check your device’s speech settings or use keyboard dictation.',
  'audio-capture': 'No microphone is available. Check your audio input or use keyboard dictation.',
  'no-speech': 'No speech was detected. Try again.',
  network: 'The browser’s speech service could not connect. Try again or use keyboard dictation.',
  'language-not-supported': 'Your browser cannot dictate in this language. Try keyboard dictation.',
};

export function useDictation(input: string, setInput: (value: string) => void, maxLength: number, disabled: boolean) {
  const language = useSpeechLanguage();
  const Recognition = recognitionConstructor();
  const [state, setState] = useState<'idle' | 'starting' | 'listening' | 'finishing'>('idle');
  const [error, setError] = useState('');
  const [interim, setInterim] = useState('');
  const control = useRef<{ recognition: DictationRecognition; timer: number } | null>(null);
  const draft = useRef({ input, setInput, maxLength });
  useLayoutEffect(() => { draft.current = { input, setInput, maxLength }; }, [input, setInput, maxLength]);

  function release(abort: boolean) {
    const capture = control.current;
    if (!capture) return;
    control.current = null;
    window.clearTimeout(capture.timer);
    const recognition = capture.recognition;
    recognition.onstart = recognition.onend = recognition.onerror = recognition.onresult = null;
    if (abort) recognition.abort();
  }

  function finish(abort: boolean, message = '') {
    release(abort);
    setState('idle');
    setInterim('');
    if (message) setError(message);
  }

  useLayoutEffect(() => {
    const cancel = () => finish(true);
    const whenHidden = () => { if (document.hidden) cancel(); };
    speechActivity.addEventListener('reading', cancel);
    window.addEventListener('pagehide', cancel);
    document.addEventListener('visibilitychange', whenHidden);
    return () => {
      speechActivity.removeEventListener('reading', cancel);
      window.removeEventListener('pagehide', cancel);
      document.removeEventListener('visibilitychange', whenHidden);
      release(true);
    };
  }, []);

  useLayoutEffect(() => {
    finish(true);
    setError('');
  }, [disabled, language]);

  function toggle() {
    if (disabled) return;
    if (!Recognition) {
      setError('This browser does not support voice dictation. You can use your keyboard’s microphone instead.');
      return;
    }
    const active = control.current;
    if (active) {
      if (state === 'starting') {
        finish(true);
      } else if (state === 'listening') {
        setState('finishing');
        active.timer = window.setTimeout(() => finish(true), 6000);
        active.recognition.stop();
      }
      return;
    }
    if (draft.current.input.length >= draft.current.maxLength) {
      setError('Your draft has reached the message limit.');
      return;
    }

    let recognition: DictationRecognition;
    const unavailable = 'Voice dictation could not start. Check microphone permissions or use keyboard dictation.';
    try {
      recognition = new Recognition();
    } catch {
      setError(unavailable);
      return;
    }
    speechActivity.dispatchEvent(new Event('dictating'));
    setError('');
    setState('starting');
    recognition.lang = language;
    recognition.continuous = true;
    recognition.interimResults = true;

    const capture = { recognition, timer: window.setTimeout(() => finish(true, unavailable), 15000) };
    control.current = capture;
    recognition.onstart = () => {
      window.clearTimeout(capture.timer);
      setState('listening');
    };
    recognition.onend = () => finish(false);
    recognition.onerror = ({ error: code }) => finish(true, code === 'aborted' ? '' : errors[code] ?? unavailable);
    recognition.onresult = (event) => {
      const results = Array.from(event.results).slice(event.resultIndex);
      const combine = (final: boolean) => results.filter((result) => result.isFinal === final)
        .map((result) => result[0]?.transcript.trim() ?? '').filter(Boolean).join(' ');
      const addition = combine(true);
      const current = draft.current;
      if (addition) {
        const separator = current.input && !/\s$/u.test(current.input) ? ' ' : '';
        const value = current.input + (separator + addition).slice(0, Math.max(0, current.maxLength - current.input.length))
          .replace(/[\uD800-\uDBFF]$/u, '');
        draft.current = { ...current, input: value };
        current.setInput(value);
        if (value.length >= current.maxLength || value.length < current.input.length + separator.length + addition.length) {
          finish(true, 'Your draft has reached the message limit.');
          return;
        }
      }
      setInterim(combine(false));
    };
    try { recognition.start(); } catch { finish(true, unavailable); }
  }

  return { state, error, interim, toggle };
}
