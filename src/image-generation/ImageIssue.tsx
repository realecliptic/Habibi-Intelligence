import { CircleAlert, Pencil, RotateCcw, Square } from '../icons';
import { useCopy } from '../workspace-language';
import { imageError } from './error-codes';

export type ImageProblem = { promptId: string; code: string; message: string };

/** Takes the canvas's place when no image was made. Nothing is requested again until the person asks. */
export function ImageIssue({ problem, onRetry, onRevise }: { problem: ImageProblem; onRetry?: () => void; onRevise?: () => void }) {
  const t = useCopy();
  const stopped = problem.code === 'stopped';
  const error = stopped ? undefined : imageError(problem.code);
  return <div className="image-issue" role={stopped ? 'status' : 'alert'}>
    <span className="image-issue-icon" aria-hidden="true">{stopped ? <Square size={17} fill="currentColor" strokeWidth={0} /> : <CircleAlert size={22} />}</span>
    <p>{t(error?.message ?? problem.message)}</p>
    {error && <small className="image-issue-code">{t('Error code')} <bdi>{error.reference}</bdi></small>}
    <div>
      {onRetry && !error?.final && <button type="button" className="workspace-action" onClick={onRetry}><RotateCcw size={15} aria-hidden="true" />{t('Retry image')}</button>}
      {onRevise && <button type="button" className="workspace-action" onClick={onRevise}><Pencil size={15} aria-hidden="true" />{t('Revise prompt')}</button>}
    </div>
  </div>;
}
