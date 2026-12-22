import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, EyeOff } from '../icons';
import { useCopy } from '../workspace-language';
import './sensitive-content.css';

/** Whether this reader reduces sensitive content. On unless the account says otherwise, so a missing answer stays careful. */
export const ReduceSensitive = createContext(true);

/**
 * Holds permitted content back until the reader asks for it. It only ever covers content that already passed every safety
 * check: anything refused never reaches the browser, so there is nothing here to reveal. Leave out the children while the
 * content is still being prepared.
 */
export function SensitiveContent({ children }: { children?: ReactNode }) {
  const t = useCopy();
  const reduce = useContext(ReduceSensitive);
  const [shown, setShown] = useState(false);
  const content = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const toggled = useRef(false);
  useEffect(() => {
    // The pressed button has gone, so the focus follows to what took its place.
    if (toggled.current) (shown ? content.current : button.current)?.focus({ preventScroll: true });
    toggled.current = false;
  }, [shown]);
  const toggle = (value: boolean) => { toggled.current = true; setShown(value); };

  if (!reduce) return children;
  if (shown) return <div className="sensitive-shown" ref={content} tabIndex={-1} role="group" aria-label={t('Sensitive content')}>
    {children}
    <button type="button" className="sensitive-action" data-speech-skip onClick={() => toggle(false)}><EyeOff size={15} aria-hidden="true" />{t('Hide content')}</button>
  </div>;
  return <div className="sensitive-cover" role="group" aria-label={t('Sensitive content')} data-speech-skip>
    <div className="sensitive-lines" aria-hidden="true"><i /><i /><i /><i /><i /></div>
    <div className="sensitive-panel">
      <span className="sensitive-icon" aria-hidden="true"><EyeOff size={21} /></span>
      <div><strong>{t('Sensitive content')}</strong><p>{t('This content may contain disturbing material.')}</p></div>
      {children && <button type="button" className="sensitive-action" ref={button} onClick={() => toggle(true)}>{t('Show content')}</button>}
    </div>
  </div>;
}

const covered = [
  'Graphic violence, gore and detailed descriptions of injuries',
  'Sexually explicit material',
  'Explicit descriptions of self-harm',
  'Strong language, hate speech and degrading language',
  'Other disturbing or needlessly distressing content',
];

export function SensitiveContentSetting({ guest, onChange }: { guest: boolean; onChange: (value: boolean) => void }) {
  const t = useCopy();
  const reduce = useContext(ReduceSensitive);
  return <>
    <label className="accessibility-option sensitive-setting" htmlFor="reduce-sensitive">
      <span><strong id="reduce-sensitive-name">{t('Reduce sensitive content')}</strong>
        <small id="reduce-sensitive-description">{t('Limit potentially disturbing, explicit or graphic content in AI responses, generated images and search results.')}</small></span>
      <input id="reduce-sensitive" type="checkbox" checked={guest || reduce} disabled={guest} aria-labelledby="reduce-sensitive-name"
        aria-describedby="reduce-sensitive-description" onChange={(event) => onChange(event.currentTarget.checked)} />
    </label>
    {guest && <p className="personalization-note">{t('This is always on in the guest workspace.')}</p>}
    <details className="sensitive-details">
      <summary>{t('What this covers')}<ChevronDown size={14} aria-hidden="true" /></summary>
      <ul>{covered.map((item) => <li key={item}>{t(item)}</li>)}</ul>
      <p>{t('Education, history, science, medicine and news stay available, in calm and non-graphic language.')}</p>
      <p>{t('It applies from your next message, image or search. Shared chats and the guest workspace always use it.')}</p>
      <p>{t('No filter catches everything. Some sensitive content can still appear, and some harmless requests may be treated too carefully.')}</p>
      <p>{t('Turning it off doesn’t remove the safety rules of this workspace or of the AI services.')}</p>
    </details>
  </>;
}
