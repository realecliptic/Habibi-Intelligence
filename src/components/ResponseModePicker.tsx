import { Check, ChevronDown, MessageSquareText } from 'lucide-react';
import type { ResponseMode } from '../design';
import { useCopy } from '../workspace-language';

type ResponseModePickerProps = {
  mode: ResponseMode;
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
  onSelect: (mode: ResponseMode) => void;
};

const modes: { value: ResponseMode; label: string; description: string }[] = [
  { value: 'standard', label: 'Standard', description: 'Clear, measured replies' },
  { value: 'playful', label: 'Playful', description: 'Corny jokes, silly comparisons, and a little cringe' },
];

export function ResponseModePicker({ mode, open, onToggle, onClose, onSelect }: ResponseModePickerProps) {
  const t = useCopy();
  const selected = modes.find((item) => item.value === mode)!;

  return (
    <div className="mode-wrap">
      <button
        className={`mode-trigger ${open ? 'is-open' : ''}`}
        onClick={onToggle}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={`${t('Response tone')}: ${t(selected.label)}`}
        title={t('Choose response tone')}
      >
        <MessageSquareText size={15} strokeWidth={1.8} />
        <span>{t(selected.label)}</span>
        <ChevronDown size={14} />
      </button>
      {open && <>
        <button className="popup-dismiss" aria-label={t('Close response tone menu')} onClick={onClose} />
        <div className="mode-menu" role="menu" aria-label={t('Choose response tone')}>
          <div className="menu-eyebrow"><span>{t('Response tone')}</span></div>
          {modes.map((item) => (
            <button
              key={item.value}
              role="menuitemradio"
              aria-checked={mode === item.value}
              className="mode-option"
              onClick={() => onSelect(item.value)}
            >
              <span className="mode-option-copy"><strong>{t(item.label)}</strong><small>{t(item.description)}</small></span>
              {mode === item.value && <Check size={15} className="selected-check" />}
            </button>
          ))}
          <div className="menu-foot"><MessageSquareText size={14} /><span>{t('Applies when a provider is connected')}</span></div>
        </div>
      </>}
    </div>
  );
}
