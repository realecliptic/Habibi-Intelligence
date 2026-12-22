import { useCopy } from '../workspace-language';
import { Check, ChevronDown, Sparkles } from 'lucide-react';
import { useEffect, useId, useRef } from 'react';
import { models, type Model, type ModelInfo } from '../design';
import { KEY_PROVIDERS, type KeyProvider } from '../workspace-contract';

type ModelPickerProps = {
  currentModel: ModelInfo;
  selectedModel: Model;
  available: readonly Model[];
  paused: readonly Model[];
  personalIntegrations?: boolean;
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
  onSelect: (model: Model) => void;
};

export function ModelPicker({ currentModel, selectedModel, available, paused, personalIntegrations, open, onToggle, onClose, onSelect }: ModelPickerProps) {
  const t = useCopy();
  const menuId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open || !menu.current) return;
    const selected = menu.current.querySelector<HTMLButtonElement>('button[aria-checked="true"]:not(:disabled)');
    (selected ?? menu.current.querySelector<HTMLButtonElement>('button:not(:disabled)'))?.focus();
  }, [open]);

  return (
    <div className="model-wrap">
      <button ref={trigger} className={`model-trigger ${open ? 'is-open' : ''}`} onClick={onToggle} aria-expanded={open}
        aria-haspopup="menu" aria-controls={open ? menuId : undefined}>
        <ProviderMark model={currentModel} />
        <span className="model-name">{currentModel.label ?? selectedModel}</span>
        {available.includes(currentModel.name) && <span className="model-online-dot" title={t('Available')} />}
        <ChevronDown size={15} aria-hidden="true" />
      </button>
      {open && <>
        <button className="popup-dismiss" tabIndex={-1} aria-label={t('Close provider menu')} onClick={onClose} />
        <div className="model-menu" role="menu" aria-label={t('Choose a provider')} id={menuId} ref={menu}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault();
              onClose();
              trigger.current?.focus();
              return;
            }
            if (event.key === 'Tab') { onClose(); trigger.current?.focus(); return; }
            if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
            event.preventDefault();
            const rows = Array.from(menu.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? []);
            const current = rows.indexOf(document.activeElement as HTMLButtonElement);
            const next = event.key === 'Home' ? 0 : event.key === 'End' ? rows.length - 1 :
              (current + (event.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length;
            rows[next]?.focus();
          }}>
          <ModelOptions selectedModel={selectedModel} available={available} paused={paused} personalIntegrations={personalIntegrations}
            onSelect={(model) => { onSelect(model); trigger.current?.focus(); }} />
        </div>
      </>}
    </div>
  );
}

/** The grouped provider list, shared by the toolbar menu and the installed app's combined menu. */
export function ModelOptions({ selectedModel, available, paused, personalIntegrations, onSelect }: Pick<ModelPickerProps,
  'selectedModel' | 'available' | 'paused' | 'personalIntegrations' | 'onSelect'>) {
  const t = useCopy();
  const online = models.filter(({ name }) => available.includes(name));
  const groups = [
    { label: t('Available'), items: online },
    { label: t(online.length ? 'Not available here' : 'Models'), items: models.filter(({ name }) => !available.includes(name)) },
  ];

  return <>
    {groups.filter(({ items }) => items.length).map(({ items, label }) => (
      <div role="group" aria-label={label} className="model-group" key={label}>
        <div className="model-group-heading" aria-hidden="true">{label}</div>
        {items.map((model) => (
          <button role="menuitemradio" aria-checked={selectedModel === model.name} className="model-option" key={model.name}
            tabIndex={-1} onClick={() => onSelect(model.name)} disabled={model.name === 'Claude' && !personalIntegrations}>
            <ProviderMark model={model} />
            <span className="model-option-name"><strong>{model.label ?? model.name}</strong><small>{model.vendor}</small></span>
            <ProviderAvailability model={model} online={available.includes(model.name)} paused={paused.includes(model.name)} personalIntegrations={personalIntegrations} />
            <span className="model-option-indicator" aria-hidden="true">{selectedModel === model.name && <Check size={14} />}</span>
          </button>
        ))}
      </div>
    ))}
  </>;
}

export function ProviderAvailability({ model, online, paused, personalIntegrations }: {
  model: ModelInfo; online: boolean; paused?: boolean; personalIntegrations?: boolean;
}) {
  const t = useCopy();
  const keyRequired = personalIntegrations && KEY_PROVIDERS.includes(model.name as KeyProvider);
  return <span className={`availability provider-status${online ? ' online' : paused || model.name === 'Claude' ? ' soon' : ''}`}>
    {t(online ? 'Available' : paused ? 'Paused' : keyRequired ? 'API key required' : model.status)}
  </span>;
}

export function ProviderMark({ model }: { model: ModelInfo }) {
  return model.logo
    ? <img className="provider-mark" src={model.logo} alt="" width={25} height={25} />
    : <span className="provider-mark gemma-mark" aria-hidden="true"><Sparkles size={18} /></span>;
}
