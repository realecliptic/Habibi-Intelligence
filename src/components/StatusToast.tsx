import { Info, X } from 'lucide-react';

export function StatusToast({ message, onDismiss }: { message: string; onDismiss: () => void }) {
  return (
    <div className="toast" role="status">
      <Info size={16} className="toast-icon" />
      <span>{message}</span>
      <button aria-label="Dismiss message" title="Dismiss message" onClick={onDismiss}><X size={15} /></button>
    </div>
  );
}
