/**
 * Adaptive progress for image generation.
 *
 * FLUX on Workers AI answers once, with the finished image. It reports no steps, previews, queue position or timing, so
 * everything here is an estimate from how long earlier images took on this device. The interface marks it with ≈.
 * Only durations are stored, in this browser. Prompts and images never are.
 */
import { FLUX_MODEL, FLUX_OUTPUT_SIZE } from '../flux-contract.ts';

export const IMAGE_PROGRESS = {
  /** Used until this device has its own history. Two safety checks and the render usually fit in it. */
  fallbackMs: 9_000,
  shortestMs: 1_500,
  longestMs: 60_000,
  /** How many recent durations count, and how many are needed before the fallback stops counting. */
  history: 12,
  trusted: 3,
  /** The estimate never passes this. Only a decoded image completes it. */
  cap: 95,
  /** How far past the estimate, and past which wait, the interface says that it is taking longer. */
  slowRatio: 1.6,
  slowMs: 12_000,
} as const;

/** One key for each model and output size, so a change to either starts a fresh history. */
export const IMAGE_SETTINGS = `${FLUX_MODEL}|${FLUX_OUTPUT_SIZE}x${FLUX_OUTPUT_SIZE}`;

const TIMING_KEY = 'hi-image-timing-v1';
const RUN_KEY = 'hi-image-runs-v1';

export type ImageRun = { readonly startedAt: number; readonly estimateMs: number; readonly trusted: boolean };

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

const usable = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0;

/** The median of recent durations without outliers, eased in from the fallback while there are only a few. */
export function estimateDuration(durations: readonly number[], fallback: number = IMAGE_PROGRESS.fallbackMs) {
  const recent = durations.filter(usable).slice(-IMAGE_PROGRESS.history);
  if (!recent.length) return fallback;
  const middle = median(recent);
  const spread = median(recent.map((value) => Math.abs(value - middle)));
  const kept = recent.filter((value) => Math.abs(value - middle) <= Math.max(3 * spread, middle * .5));
  const typical = median(kept.length ? kept : recent);
  const weight = Math.min(1, recent.length / IMAGE_PROGRESS.trusted);
  return Math.min(IMAGE_PROGRESS.longestMs, Math.max(IMAGE_PROGRESS.shortestMs, typical * weight + fallback * (1 - weight)));
}

const AT_ESTIMATE = IMAGE_PROGRESS.cap * (1 - Math.exp(-2.45));

/** Percent for the time that has passed. It always rises, passes about 87 at the estimate and never reaches the cap. */
export function estimatedProgress(elapsedMs: number, estimateMs: number) {
  const ratio = Math.max(0, elapsedMs) / estimateMs;
  if (ratio <= 1) return IMAGE_PROGRESS.cap * (1 - Math.exp(-(1.2 * ratio + 1.25 * ratio * ratio)));
  // A long wait keeps creeping forward, with the same slope where the two curves meet.
  return IMAGE_PROGRESS.cap - (IMAGE_PROGRESS.cap - AT_ESTIMATE) / (1 + 3.7 * (ratio - 1));
}

/** Visual loading stages. They describe the animation, not work that the provider reported. */
export const IMAGE_STAGES = [
  { until: 10, label: 'Preparing your image…' },
  { until: 30, label: 'Composing the scene…' },
  { until: 60, label: 'Creating your image…' },
  { until: 85, label: 'Adding details…' },
  { until: Infinity, label: 'Finishing touches…' },
] as const;

export const SLOW_LABEL = 'Taking a little longer than usual…';

export function isSlow(elapsedMs: number, estimateMs: number) {
  return elapsedMs > IMAGE_PROGRESS.slowMs && elapsedMs > estimateMs * IMAGE_PROGRESS.slowRatio;
}

export function stageLabel(progress: number, slow = false) {
  return slow ? SLOW_LABEL : IMAGE_STAGES.find(({ until }) => progress < until)!.label;
}

/** Whole seconds left, only with enough history on this device and while the estimate still says something useful. */
export function secondsLeft(run: ImageRun, elapsedMs: number) {
  const left = Math.ceil((run.estimateMs - elapsedMs) / 1000);
  return run.trusted && elapsedMs > 1500 && left >= 3 ? left : undefined;
}

function read<T extends object>(key: string): T {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? '{}');
    return (value && typeof value === 'object' && !Array.isArray(value) ? value : {}) as T;
  } catch { return {} as T; }
}

function write(key: string, value: object) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* browser storage is optional */ }
}

export function imageDurations(settings = IMAGE_SETTINGS) {
  const saved = read<Record<string, unknown>>(TIMING_KEY)[settings];
  return Array.isArray(saved) ? saved.filter(usable) : [];
}

export function recordDuration(durationMs: number, settings = IMAGE_SETTINGS) {
  if (!usable(durationMs) || durationMs < 500) return;
  const durations = [...imageDurations(settings), Math.round(durationMs)].slice(-IMAGE_PROGRESS.history);
  // Only the current settings are kept, so the entry cannot grow.
  write(TIMING_KEY, { [settings]: durations });
}

/*
 * Runs in progress, by message id. Kept for as long as the server can still be working, so an app that was closed or
 * put aside continues from the real start time.
 */
const RUN_AGE = 180_000;
const runs = new Map<string, ImageRun>();

function savedRuns() {
  const now = Date.now();
  return Object.fromEntries(Object.entries(read<Record<string, ImageRun>>(RUN_KEY)).filter(([, run]) =>
    usable(run?.startedAt) && usable(run?.estimateMs) && run.startedAt <= now && now - run.startedAt < RUN_AGE));
}

function createRun(id: string, startedAt: number) {
  const durations = imageDurations();
  const run: ImageRun = { startedAt, estimateMs: estimateDuration(durations), trusted: durations.length >= IMAGE_PROGRESS.trusted };
  runs.set(id, run);
  write(RUN_KEY, { ...savedRuns(), [id]: run });
  return run;
}

/** Call when the request is sent. Call the returned function when an image arrives, to add its duration to the history. */
export function startImageRun(id: string) {
  const run = createRun(id, Date.now());
  const started = performance.now();
  let interrupted = document.hidden;
  const hide = () => { interrupted ||= document.hidden; };
  document.addEventListener('visibilitychange', hide);
  return { run, end(completed: boolean) {
    document.removeEventListener('visibilitychange', hide);
    // A sleeping app cannot tell how long the server took.
    if (completed && !interrupted) recordDuration(performance.now() - started);
    endImageRun(id);
  } };
}

/** The run for an image that this view did not request, such as after a reload or from another person or device. */
export function findImageRun(id: string, requestedAt?: string) {
  const now = Date.now();
  const known = runs.get(id) ?? savedRuns()[id];
  if (known && now - known.startedAt < RUN_AGE) {
    runs.set(id, known);
    return known;
  }
  const requested = Date.parse(requestedAt ?? '');
  return createRun(id, requested <= now && now - requested < RUN_AGE / 2 ? requested : now);
}

export function endImageRun(id: string) {
  runs.delete(id);
  const saved = savedRuns();
  if (!(id in saved)) return;
  delete saved[id];
  write(RUN_KEY, saved);
}
