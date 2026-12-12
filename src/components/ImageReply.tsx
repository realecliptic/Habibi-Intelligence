import { Download, Maximize, Pencil, RotateCcw, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { API_PATH } from '../workspace-contract';
import { FLUX_MODEL, type GeneratedImage } from '../flux-contract';
import { accountHeaders } from '../useWorkspace';
import { useCopy } from '../workspace-language';

export function ImageReply({ image, file, busy, regenerate, revise }: {
  image: GeneratedImage;
  file?: string;
  busy?: boolean;
  regenerate?: () => void;
  revise?: () => void;
}) {
  const t = useCopy();
  const [url, setUrl] = useState('');
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!file || image.data) return;
    const controller = new AbortController();
    let object = '';
    setUrl('');
    setFailed(false);
    void fetch(API_PATH + file, { headers: accountHeaders(), cache: 'no-store', signal: controller.signal }).then(async (response) => {
      if (!response.ok || response.headers.get('Content-Type') !== 'image/jpeg') throw new Error();
      const blob = await response.blob();
      if (!controller.signal.aborted) {
        object = URL.createObjectURL(blob);
        setUrl(object);
      }
    }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => { controller.abort(); if (object) URL.revokeObjectURL(object); };
  }, [file, image.data, attempt]);
  const src = image.data ? 'data:image/jpeg;base64,' + image.data : url;
  return <figure className="generated-image">
    {src ? <img src={src} width={image.width} height={image.height} alt={t('Generated image')} />
      : <p role="status">{t(failed ? 'This image could not be loaded.' : 'Loading image…')}
        {failed && <button type="button" className="workspace-action" onClick={() => setAttempt(attempt + 1)}>{t('Retry')}</button>}</p>}
    <figcaption>{t(image.model === FLUX_MODEL ? 'Generated with FLUX.2 Klein 4B' : 'Generated with FLUX.1 Schnell')}</figcaption>
    <div className="message-tools image-tools">
      {src && <>
        <a href={src} download="habibi-flux-image.jpg"><Download size={15} />{t('Download')}</a>
        <button type="button" onClick={() => dialog.current?.showModal()}><Maximize size={15} />{t('Expand')}</button>
      </>}
      {regenerate && <button type="button" disabled={busy} onClick={regenerate}><RotateCcw size={15} />{t('Regenerate')}</button>}
      {revise && <button type="button" disabled={busy} onClick={revise}><Pencil size={15} />{t('Revise prompt')}</button>}
    </div>
    <dialog ref={dialog} className="generated-image-dialog" aria-label={t('Generated image')} onClick={(event) => {
      if (event.currentTarget === event.target) event.currentTarget.close();
    }}>
      <button type="button" className="icon-button" aria-label={t('Close')} onClick={() => dialog.current?.close()}><X size={19} /></button>
      {src && <img src={src} alt={t('Generated image')} />}
    </dialog>
  </figure>;
}
