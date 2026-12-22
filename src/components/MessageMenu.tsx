import { Ellipsis, type AppIcon } from '../icons';
import { useState } from 'react';
import { useCopy } from '../workspace-language';
import { usePresence } from '../mobile-ui-v3/motion';
import { useToolbarPopover } from './useToolbarPopover';

export type MessageAction = { label: string; icon: AppIcon; run: () => void; disabled?: boolean; danger?: boolean };

const PANEL_WIDTH = 236;
const EDGE = 12;

/** The installed app's overflow menu for one message. */
export function MessageMenu({ actions, timestamp }: { actions: MessageAction[]; timestamp?: string }) {
  const t = useCopy();
  const { panelId, root, trigger, open, close, toggle, onBlur } = useToolbarPopover();
  const { mounted, closing } = usePresence(open);
  const [place, setPlace] = useState({ above: false, left: 0 });
  if (!actions.length) return null;
  return <div className="message-menu" ref={root} onBlur={onBlur}>
    <button type="button" ref={trigger} className="message-menu-trigger" aria-label={t('Message actions')} aria-expanded={open}
      aria-controls={open ? panelId : undefined} onClick={(event) => {
        const { left, right, bottom } = event.currentTarget.getBoundingClientRect();
        // Centre on the button, then keep the whole panel on screen.
        const wanted = (left + right - PANEL_WIDTH) / 2;
        const clamped = Math.max(EDGE, Math.min(wanted, window.innerWidth - PANEL_WIDTH - EDGE));
        setPlace({ above: bottom > window.innerHeight * .55, left: clamped - left });
        toggle();
      }}><Ellipsis size={18} aria-hidden="true" /></button>
    {open && <button type="button" className="popup-dismiss" tabIndex={-1} aria-label={t('Close')} onClick={close} />}
    {mounted && <>
      <div className="glass-surface message-menu-panel" id={panelId} data-side={place.above ? 'above' : 'below'}
        data-closing={closing || undefined} inert={closing}
        style={{ width: PANEL_WIDTH, left: place.left, transformOrigin: `${22 - place.left}px ${place.above ? '100%' : '0'}` }}>
        {timestamp && <p>{timestamp}</p>}
        {actions.map(({ label, icon: Icon, run, disabled, danger }) => <button type="button" key={label} disabled={disabled}
          className={danger ? 'danger-action' : undefined} onClick={() => { close(); run(); }}>
          <span>{label}</span><Icon size={18} aria-hidden="true" /></button>)}
      </div>
    </>}
  </div>;
}
