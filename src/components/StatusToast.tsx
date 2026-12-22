import { Info, X } from '../icons';
import { useCopy } from '../workspace-language';

export function StatusToast({ message, reference, onDismiss }: { message: string; reference?: string; onDismiss: () => void }) {
  const t = useCopy();
  return (
    <div className="toast" role={reference ? 'alert' : 'status'}>
      <Info size={16} className="toast-icon" />
      <span>{message}{reference && <small className="toast-code">{t('Error code')} <bdi>{reference}</bdi></small>}</span>
      <button aria-label="Dismiss message" title="Dismiss message" onClick={onDismiss}><X size={15} /></button>
    </div>
  );
}
