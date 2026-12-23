import { CircleAlert, Image as ImageIcon, Pencil, RotateCcw, Sparkles, Square } from '../icons';
import { useCopy } from '../workspace-language';
import { chatError } from '../chat-errors';
import { imageError } from '../image-generation/error-codes';

export type ReplyProblem = { promptId: string; code: string; message: string };

/** Takes the place of the reply or image that did not arrive. Nothing is requested again until the person asks. */
export function ReplyIssue({ problem, image, onRetry, onRevise }: { problem: ReplyProblem; image?: boolean; onRetry?: (guess?: boolean) => void; onRevise?: (change?: string) => void }) {
  const t = useCopy();
  const stopped = problem.code === 'stopped';
  const error = stopped ? undefined : image ? imageError(problem.code) : chatError(problem.code);
  return <div className="image-issue" role={stopped ? 'status' : 'alert'}>
    <span className="image-issue-icon" aria-hidden="true">{stopped ? <Square size={17} fill="currentColor" strokeWidth={0} /> : <CircleAlert size={22} />}</span>
    <p>{t(error?.message ?? problem.message)}</p>
    {error && <small className="image-issue-code">{t('Error code')} <bdi>{error.reference}</bdi></small>}
    <div>
      {onRevise && problem.code === 'image_sensitive' && <button type="button" className="workspace-action"
        onClick={() => onRevise('\n' + t('Show it in a calm, gentle way, without violence, blood or frightening details.'))}><Sparkles size={15} aria-hidden="true" />{t('Try a calmer version')}</button>}
      {onRetry && !error?.final && <button type="button" className="workspace-action" onClick={() => onRetry()}><RotateCcw size={15} aria-hidden="true" />{t(image ? 'Retry image' : 'Try reply again')}</button>}
      {onRetry && ['image_reference_missing', 'image_reference_unavailable'].includes(problem.code) && <button type="button" className="workspace-action"
        onClick={() => onRetry(true)}><ImageIcon size={15} aria-hidden="true" />{t('Create anyway')}</button>}
      {onRevise && <button type="button" className="workspace-action" onClick={() => onRevise()}><Pencil size={15} aria-hidden="true" />{t('Revise prompt')}</button>}
    </div>
  </div>;
}
