import { useContext, useLayoutEffect, useRef, useState } from 'react';
import { BrandMark } from '../components/BrandMark';
import { motionReduced } from '../mobile-ui-v3/context';
import { LANGUAGE_DETAILS } from '../workspace-contract';
import { useCopy, WorkspaceLanguage } from '../workspace-language';
import { estimatedProgress, isSlow, secondsLeft, stageLabel, type ImageRun } from './progress';
import { returnRenderer, takeRenderer } from './renderer';

const FINISH_MS = 220;
const RING = 2 * Math.PI * 8;
const between = (from: number, to: number, value: number) => {
  const part = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return part * part * (3 - 2 * part);
};

/**
 * The canvas and its progress capsule. It fills the frame that the finished image will take. Each frame is written
 * straight to the page. React renders only when the stage changes, and nothing outside this component does.
 */
export function ImageStage({ run, finishing = false }: { run: ImageRun; finishing?: boolean }) {
  const t = useCopy();
  const language = useContext(WorkspaceLanguage);
  const host = useRef<HTMLDivElement>(null);
  const mark = useRef<HTMLDivElement>(null);
  const ring = useRef<SVGCircleElement>(null);
  const percent = useRef<HTMLSpanElement>(null);
  const remaining = useRef<HTMLElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const finish = useRef<{ from: number; at: number }>(undefined);
  const text = useRef({ percent: '', remaining: '' });
  const [label, setLabel] = useState(() => {
    const elapsed = Date.now() - run.startedAt;
    return stageLabel(estimatedProgress(elapsed, run.estimateMs), isSlow(elapsed, run.estimateMs));
  });

  useLayoutEffect(() => {
    if (finishing) finish.current ??= { from: estimatedProgress(Date.now() - run.startedAt, run.estimateMs), at: performance.now() };
  }, [finishing, run]);

  useLayoutEffect(() => {
    const element = host.current;
    if (!element) return;
    const { locale } = LANGUAGE_DETAILS[language];
    const percentage = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 0 });
    const seconds = new Intl.NumberFormat(locale, { style: 'unit', unit: 'second', unitDisplay: 'narrow' });
    const still = motionReduced();
    const renderer = takeRenderer();
    element.prepend(renderer.canvas);
    let drawn = '';

    // Every value comes from the clock, so a paused or reopened app continues from the time that really passed.
    const update = (paint: boolean) => {
      const elapsed = Math.max(0, Date.now() - run.startedAt);
      const estimate = estimatedProgress(elapsed, run.estimateMs);
      const end = finish.current;
      const part = end ? Math.min(1, (performance.now() - end.at) / FINISH_MS) : 0;
      const progress = end ? end.from + (100 - end.from) * (1 - (1 - part) ** 3) : estimate;
      const slow = !end && isSlow(elapsed, run.estimateMs);
      const next = stageLabel(progress, slow);
      setLabel(next);
      const whole = end ? Math.round(progress) : Math.floor(progress);
      const shown = (whole === 100 ? '' : '≈') + percentage.format(whole / 100);
      if (shown !== text.current.percent) {
        text.current.percent = shown;
        percent.current!.textContent = shown;
        bar.current!.setAttribute('aria-valuenow', String(whole));
        bar.current!.setAttribute('aria-valuetext', shown);
      }
      const left = end ? undefined : secondsLeft(run, elapsed);
      const time = left ? t('About {time} left').replace('{time}', seconds.format(left)) : '';
      if (time !== text.current.remaining) {
        text.current.remaining = time;
        remaining.current!.textContent = time;
      }
      ring.current!.style.strokeDashoffset = String(RING * (1 - progress / 100));
      if (!paint) return;
      const leaving = between(11, 34, progress);
      mark.current!.style.opacity = String(1 - leaving);
      mark.current!.style.transform = `scale(${1 + leaving * .34}) rotate(${(still ? 0 : elapsed / 1000 * 5) % 360}deg)`;
      renderer.draw(still ? 20 : elapsed / 1000, progress);
    };

    if (still) {
      // One calm picture for each stage. Only the numbers move.
      const step = () => {
        const stage = stageLabel(estimatedProgress(Date.now() - run.startedAt, run.estimateMs));
        update(stage !== drawn);
        drawn = stage;
      };
      step();
      const timer = window.setInterval(step, 500);
      return () => { clearInterval(timer); returnRenderer(renderer); };
    }

    let frame = 0;
    let visible = true;
    const loop = (now: number) => {
      frame = requestAnimationFrame(loop);
      if (renderer.frame(now)) update(true);
    };
    const settle = () => {
      cancelAnimationFrame(frame);
      frame = 0;
      if (visible && !document.hidden) frame = requestAnimationFrame(loop);
    };
    const observer = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; settle(); });
    observer.observe(element);
    document.addEventListener('visibilitychange', settle);
    update(true);
    settle();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      document.removeEventListener('visibilitychange', settle);
      returnRenderer(renderer);
    };
    // The copy function is new on every render, and the language decides what it returns.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run, language]);

  return <div className={`image-stage${finishing ? ' is-finishing' : ''}`} ref={host}>
    <div className="image-stage-mark" aria-hidden="true"><div ref={mark}><BrandMark size={74} /></div></div>
    <div className="image-capsule">
      <svg className="image-ring" width="22" height="22" viewBox="0 0 22 22" aria-hidden="true">
        <circle cx="11" cy="11" r="8" /><circle ref={ring} cx="11" cy="11" r="8" strokeDasharray={RING} strokeDashoffset={RING} />
      </svg>
      <span className="image-percent" ref={percent} aria-hidden="true" />
      <span className="image-status" aria-hidden="true"><span key={label}>{t(label)}</span><small ref={remaining} /></span>
    </div>
    <div ref={bar} className="response-status-accessible" role="progressbar" aria-label={t('Creating your image…')} aria-valuemin={0} aria-valuemax={100} />
    <span className="response-status-accessible" role="status">{t(label)}</span>
  </div>;
}
