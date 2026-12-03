import { Check, ChevronDown, MessageSquareText } from 'lucide-react';
import type { ResponseMode } from '../design';

type ResponseModePickerProps = {
  mode: ResponseMode;
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
  onSelect: (mode: ResponseMode) => void;
};

const modes: { value: ResponseMode; label: string; description: string }[] = [
  { value: 'standard', label: 'Standard', description: 'Clear, measured replies' },
  { value: 'playful', label: 'Playful', description: 'A lighter, more casual tone' },
];

export function ResponseModePicker({ mode, open, onToggle, onClose, onSelect }: ResponseModePickerProps) {
  const selected = modes.find((item) => item.value === mode)!;

  return (
    <div className="mode-wrap">
      <button
        className={`mode-trigger ${open ? 'is-open' : ''}`}
        onClick={onToggle}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={`Response tone: ${selected.label}`}
        title="Choose response tone"
      >
        <MessageSquareText size={15} strokeWidth={1.8} />
        <span>{selected.label}</span>
        <ChevronDown size={14} />
      </button>
      {open && <>
        <button className="popup-dismiss" aria-label="Close response tone menu" onClick={onClose} />
        <div className="mode-menu" role="menu" aria-label="Choose response tone">
          <div className="menu-eyebrow"><span>Response tone</span></div>
          {modes.map((item) => (
            <button
              key={item.value}
              role="menuitemradio"
              aria-checked={mode === item.value}
              className="mode-option"
              onClick={() => onSelect(item.value)}
            >
              <span className="mode-option-copy"><strong>{item.label}</strong><small>{item.description}</small></span>
              {mode === item.value && <Check size={15} className="selected-check" />}
            </button>
          ))}
          <div className="menu-foot"><MessageSquareText size={14} /><span>Applies when a provider is connected</span></div>
        </div>
      </>}
    </div>
  );
}
