import { CircleAlert, Pencil, RotateCcw, Square } from '../icons';
import { useCopy } from '../workspace-language';
import { imageErrorCode } from './error-codes';

export type ImageProblem = { promptId: string; code: string; message: string };

/** Asking again with the same words or on the same day cannot help with these. */
const FINAL = new Set(['image_prompt_blocked', 'image_safety_blocked', 'image_model_refused', 'image_prompt_invalid', 'image_disabled', 'image_limit',
  'workers_ai_allowance', 'image_storage_limit', 'image_model_unavailable', 'message_limit']);

/** Takes the canvas's place when no image was made. Nothing is requested again until the person asks. */
export function ImageIssue({ problem, onRetry, onRevise }: { problem: ImageProblem; onRetry?: () => void; onRevise?: () => void }) {
  const t = useCopy();
  const stopped = problem.code === 'stopped';
  const reference = imageErrorCode(problem.code);
  return <div className="image-issue" role={stopped ? 'status' : 'alert'}>
    <span className="image-issue-icon" aria-hidden="true">{stopped ? <Square size={17} fill="currentColor" strokeWidth={0} /> : <CircleAlert size={22} />}</span>
    <p>{t(problem.message)}</p>
    {reference && <small className="image-issue-code">{t('Error code')} <bdi>{reference}</bdi></small>}
    <div>
      {onRetry && !FINAL.has(problem.code) && <button type="button" className="workspace-action" onClick={onRetry}><RotateCcw size={15} aria-hidden="true" />{t('Retry image')}</button>}
      {onRevise && <button type="button" className="workspace-action" onClick={onRevise}><Pencil size={15} aria-hidden="true" />{t('Revise prompt')}</button>}
    </div>
  </div>;
}
