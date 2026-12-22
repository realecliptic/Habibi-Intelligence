import { Brain, Check, ChevronDown, Info, MessageSquareText, Scale, Smile } from 'lucide-react';
import { useEffect, useId, useRef } from 'react';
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
  { value: 'playful', label: 'Playful', description: 'Corny jokes, silly comparisons, and a little cringe', Icon: Smile },
  { value: 'reasoning', label: 'Extra Reasoning', description: 'Gemma thinks longer on complex questions', Icon: Brain },
  { value: 'compare', label: 'Compare', description: 'Compare products side by side using web sources', Icon: Scale },
] as const;

export function availableModes(mode: ResponseMode, reasoningAvailable: boolean, compareAvailable: boolean) {
  const available = modes.filter(({ value }) => (value !== 'reasoning' || reasoningAvailable) && (value !== 'compare' || compareAvailable));
  return { available, selected: available.find((item) => item.value === mode) ?? modes[0] };
}

/** The response mode list, shared by the toolbar menu and the installed app's combined menu. */
export function ModeOptions({ modes, selected, onSelect }: {
  modes: ReturnType<typeof availableModes>['available']; selected: ResponseMode; onSelect: (mode: ResponseMode) => void;
}) {
  const t = useCopy();
  return modes.map((item) => {
    const checked = selected === item.value;
    return (
      <button
        key={item.value}
        role="menuitemradio"
        aria-checked={checked}
        tabIndex={-1}
        className="mode-option"
        data-mode={item.value}
        onClick={() => onSelect(item.value)}
      >
        <span className="mode-option-icon" aria-hidden="true"><item.Icon size={17} strokeWidth={1.8} /></span>
        <span className="mode-option-copy"><strong>{t(item.label)}</strong><small>{t(item.description)}</small></span>
        <span className="mode-option-radio" aria-hidden="true">{checked && <Check size={12} strokeWidth={3} />}</span>
      </button>
    );
  });
}

export function ResponseModePicker({ mode, reasoningAvailable, compareAvailable, open, onToggle, onClose, onSelect }: ResponseModePickerProps) {
  const t = useCopy();
  const menuId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const { available, selected } = availableModes(mode, reasoningAvailable, compareAvailable);

  useEffect(() => {
    if (!open || !menu.current) return;
    const current = menu.current.querySelector<HTMLButtonElement>('button[aria-checked="true"]');
    (current ?? menu.current.querySelector<HTMLButtonElement>('button'))?.focus();
  }, [open]);

  return (
    <div className="mode-wrap">
      <button
        ref={trigger}
        className={`mode-trigger ${open ? 'is-open' : ''}`}
        onClick={onToggle}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-controls={open ? menuId : undefined}
        aria-label={`${t('Response mode')}: ${t(selected.label)}`}
        title={t('Choose response mode')}
      >
        <selected.Icon size={15} strokeWidth={1.8} />
        <span>{t(selected.label)}</span>
        <ChevronDown size={14} />
      </button>
      {open && <>
        <button className="popup-dismiss" tabIndex={-1} aria-label={t('Close response mode menu')} onClick={onClose} />
        <div className="mode-menu" role="menu" id={menuId} ref={menu} aria-label={t('Choose response mode')}
          onKeyDown={(event) => {
            if (event.key === 'Escape' || event.key === 'Tab') {
              if (event.key === 'Escape') event.preventDefault();
              onClose();
              trigger.current?.focus();
              return;
            }
            if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
            event.preventDefault();
            const rows = Array.from(menu.current?.querySelectorAll<HTMLButtonElement>('.mode-option') ?? []);
            const current = rows.indexOf(document.activeElement as HTMLButtonElement);
            const next = event.key === 'Home' ? 0 : event.key === 'End' ? rows.length - 1 :
              (current + (event.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length;
            rows[next]?.focus();
          }}>
          <div className="mode-menu-head" aria-hidden="true">{t('Response mode')}</div>
          <div className="mode-options">
            <ModeOptions modes={available} selected={selected.value} onSelect={(value) => { onSelect(value); trigger.current?.focus(); }} />
          </div>
          <div className="menu-foot"><Info size={13} aria-hidden="true" /><span>{t('Applies to your next message')}</span></div>
        </div>
      </>}
    </div>
  );
}
