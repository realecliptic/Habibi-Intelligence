import { X } from '../icons';
import { useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { useCopy } from '../workspace-language';
import { motionReduced } from './context';
import { useSwipeDismiss } from './useSwipeDismiss';

/** Arrow-key movement for floating menus, matching the browser layout's menus. */
export function menuKeys(event: KeyboardEvent<HTMLElement>, close: () => void) {
  if (event.key === 'Tab') { close(); return; }
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
  event.preventDefault();
  const rows = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled), a'));
  const current = rows.indexOf(document.activeElement as HTMLElement);
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? rows.length - 1
    : (current + (event.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length;
  rows[next]?.focus();
}

/** A bottom sheet. Drag it down, tap outside, use the close button or press Escape to dismiss it. */
export function Sheet({ title, onClose, children, className = '' }: { title: ReactNode; onClose: () => void; children: ReactNode; className?: string }) {
  const t = useCopy();
  const closing = useRef(false);
  const sheet = useSwipeDismiss<HTMLDialogElement>('down', dismiss, true);

  function dismiss() {
    const element = sheet.current;
    if (closing.current) return;
    closing.current = true;
    if (!element || motionReduced()) { onClose(); return; }
    element.dataset.closing = 'true';
    element.animate([{ transform: element.style.transform || 'translate3d(0, 0, 0)' }, { transform: 'translate3d(0, 110%, 0)' }],
      { duration: 240, easing: 'cubic-bezier(.4, 0, .8, .4)', fill: 'forwards' }).finished.then(onClose, onClose);
  }

  useLayoutEffect(() => {
    const element = sheet.current;
    if (element && !element.open) element.showModal();
    return () => element?.close();
  }, [sheet]);

  return <dialog className={`sheet glass-surface ${className}`} ref={sheet} aria-labelledby="sheet-title"
    onCancel={(event) => { event.preventDefault(); dismiss(); }}
    // Android closes a dialog itself, without asking first, when Back is pressed twice in a row.
    onClose={() => { if (!closing.current) onClose(); }}
    onClick={(event) => { if (event.target === event.currentTarget) dismiss(); }}>
    <div className="sheet-body">
      <header className="sheet-header" data-drag-handle>
        <span className="sheet-grabber" aria-hidden="true" />
        <h2 id="sheet-title">{title}</h2>
        <button type="button" className="sheet-close" aria-label={t('Close')} onClick={dismiss}><X size={16} aria-hidden="true" /></button>
      </header>
      <div className="sheet-content">{children}</div>
    </div>
  </dialog>;
}
