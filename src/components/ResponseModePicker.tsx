import { Brain, Check, ChevronDown, MessageSquareText, Scale } from 'lucide-react';
import type { ResponseMode } from '../design';
import { useCopy } from '../workspace-language';

type ResponseModePickerProps = {
  mode: ResponseMode;
  reasoningAvailable: boolean;
  compareAvailable: boolean;
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
  onSelect: (mode: ResponseMode) => void;
};

const modes = [
  { value: 'standard', label: 'Standard', description: 'Clear, measured replies', Icon: MessageSquareText },
  { value: 'playful', label: 'Playful', description: 'Corny jokes, silly comparisons, and a little cringe', Icon: MessageSquareText },
  { value: 'reasoning', label: 'Extra Reasoning', description: 'Gemma thinks longer on complex questions', Icon: Brain },
  { value: 'compare', label: 'Compare', description: 'Compare products side by side using web sources', Icon: Scale },
] as const;

export function ResponseModePicker({ mode, reasoningAvailable, compareAvailable, open, onToggle, onClose, onSelect }: ResponseModePickerProps) {
  const t = useCopy();
  const available = modes.filter(({ value }) => (value !== 'reasoning' || reasoningAvailable) && (value !== 'compare' || compareAvailable));
  const selected = available.find((item) => item.value === mode) ?? modes[0];

  return (
    <div className="mode-wrap">
      <button
        className={`mode-trigger ${open ? 'is-open' : ''}`}
        onClick={onToggle}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={`${t('Response mode')}: ${t(selected.label)}`}
        title={t('Choose response mode')}
      >
        <selected.Icon size={15} strokeWidth={1.8} />
        <span>{t(selected.label)}</span>
        <ChevronDown size={14} />
      </button>
      {open && <>
        <button className="popup-dismiss" aria-label={t('Close response mode menu')} onClick={onClose} />
        <div className="mode-menu" role="menu" aria-label={t('Choose response mode')}>
          <div className="menu-eyebrow"><span>{t('Response mode')}</span></div>
          {available.map((item) => (
            <button
              key={item.value}
              role="menuitemradio"
              aria-checked={selected.value === item.value}
              className="mode-option"
              onClick={() => onSelect(item.value)}
            >
              <span className="mode-option-copy"><strong>{t(item.label)}</strong><small>{t(item.description)}</small></span>
              {selected.value === item.value && <Check size={15} className="selected-check" />}
            </button>
          ))}
          <div className="menu-foot"><MessageSquareText size={14} /><span>{t('Applies when a provider is connected')}</span></div>
        </div>
      </>}
    </div>
  );
}
