import { Check, ChevronDown, Sparkles } from 'lucide-react';
import { models, type Model, type ModelInfo } from '../design';

type ModelPickerProps = {
  currentModel: ModelInfo;
  selectedModel: Model;
  available: readonly Model[];
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
  onSelect: (model: Model) => void;
};

export function ModelPicker({ currentModel, selectedModel, available, open, onToggle, onClose, onSelect }: ModelPickerProps) {
  return (
    <div className="model-wrap">
      <button className={`model-trigger ${open ? 'is-open' : ''}`} onClick={onToggle} aria-expanded={open} aria-haspopup="menu">
        <ProviderMark model={currentModel} />
        <span className="model-name">{currentModel.label ?? selectedModel}</span>
        <span className="model-status">{available.includes(currentModel.name) ? 'Available' : currentModel.status}</span>
        <ChevronDown size={14} />
      </button>
      {open && <>
        <button className="popup-dismiss" aria-label="Close provider menu" onClick={onClose} />
        <div className="model-menu" role="menu" aria-label="Choose a provider">
          <div className="menu-eyebrow"><span>Providers</span><span>Availability</span></div>
          {models.map((model) => (
            <button
              role="menuitemradio"
              aria-checked={selectedModel === model.name}
              className="model-option"
              key={model.name}
              onClick={() => onSelect(model.name)}
              disabled={model.name === 'Claude'}
            >
              <ProviderMark model={model} />
              <span className="model-option-name"><strong>{model.label ?? model.name}</strong><small>{model.vendor}</small></span>
              <span className={`availability ${model.name === 'Claude' ? 'soon' : ''}`}>{available.includes(model.name) ? 'Available' : model.status}</span>
              {selectedModel === model.name && <Check size={15} className="selected-check" />}
            </button>
          ))}
        </div>
      </>}
    </div>
  );
}

export function ProviderMark({ model }: { model: ModelInfo }) {
  return model.logo
    ? <img className="provider-mark" src={model.logo} alt="" width={25} height={25} />
    : <span className="provider-mark gemma-mark" aria-hidden="true"><Sparkles size={18} /></span>;
}
