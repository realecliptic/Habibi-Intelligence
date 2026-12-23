import { Download, Maximize, Pencil, RotateCcw, X } from '../icons';
import '../image-generation/image-generation.css';
import { useEffect, useRef, useState } from 'react';
import { API_PATH } from '../workspace-contract';
import { FLUX_MODEL, FLUX_OUTPUT_SIZE, imageReplySources, type GeneratedImage } from '../flux-contract';
import { ImageStage } from '../image-generation/ImageStage';
import type { ImageRun } from '../image-generation/progress';
import { motionReduced } from '../mobile-ui-v3/context';
import { accountHeaders } from '../useWorkspace';
import { safeSourceUrl } from '../web-search-contract';
import { useCopy } from '../workspace-language';

const REVEAL_MS = 820;

/**
 * A generated image and its controls. With no image yet, it holds the same space and shows the canvas. A run given with
 * the image is the one that has just produced it, so the canvas stays until the image is decoded and then dissolves.
 */
export function ImageReply({ image, text = '', run, onRevealed, file, busy, regenerate, revise }: {
  image?: GeneratedImage;
  /** The saved reply, which names the pages the reference photos came from. */
  text?: string;
  run?: ImageRun;
  onRevealed?: () => void;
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
  const picture = useRef<HTMLImageElement>(null);
  // The run belongs to this message from the start. Later renders of the conversation must not restart the reveal.
  const [stage, setStage] = useState<'waiting' | 'revealing' | 'done'>(run ? 'waiting' : 'done');
  const [origin] = useState(run);
  const data = image?.data;
  useEffect(() => {
    if (!file || data) return;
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
  }, [file, data, attempt]);
  const src = data ? 'data:image/jpeg;base64,' + data : url;

  useEffect(() => {
    const element = picture.current;
    if (stage !== 'waiting' || !src || !element) return;
    let current = true;
    void element.decode().then(() => {
      // Nobody is watching a hidden page, and reduced motion goes straight to the image.
      if (current) setStage(document.hidden || motionReduced() ? 'done' : 'revealing');
    }, () => { if (current) setFailed(true); });
    return () => { current = false; };
  }, [stage, src]);

  useEffect(() => {
    if (stage !== 'revealing') return;
    const timer = window.setTimeout(() => setStage('done'), REVEAL_MS);
    return () => clearTimeout(timer);
  }, [stage]);

  const revealed = useRef(onRevealed);
  revealed.current = onRevealed;
  const finished = Boolean(image && origin && (stage === 'done' || failed));
  useEffect(() => { if (finished) revealed.current?.(); }, [finished]);

  const { width, height } = image ?? { width: FLUX_OUTPUT_SIZE, height: FLUX_OUTPUT_SIZE };
  const sources = imageReplySources(text).flatMap((url) => safeSourceUrl(url) ?? []);
  const staged = origin && stage !== 'done' && !failed;
  return <figure className="generated-image" data-stage={staged ? stage : undefined} data-handover={image && origin ? true : undefined}>
    {src && !failed || staged ? <div className="image-frame" style={{ aspectRatio: `${width} / ${height}` }}>
      {src && <img ref={picture} src={src} width={width} height={height} alt={t('Generated image')} />}
      {staged && <ImageStage run={origin} finishing={stage === 'revealing'} />}
    </div>
      : <p role="status">{t(failed ? 'This image could not be loaded.' : 'Loading image…')}
        {failed && <button type="button" className="workspace-action" onClick={() => { setFailed(false); setAttempt(attempt + 1); }}>{t('Retry')}</button>}</p>}
    <figcaption>{t(!image || image.model === FLUX_MODEL ? 'Generated with FLUX.2 Klein 4B' : 'Generated with FLUX.1 Schnell')}
      {sources.length > 0 && <span className="image-sources">{t('Based on photos from')}{sources.map((url) =>
        <a key={url} href={url} target="_blank" rel="noopener noreferrer"><bdi>{new URL(url).hostname.replace(/^www\./u, '')}</bdi></a>)}</span>}</figcaption>
    <div className="message-tools image-tools">
      {(src || staged) && <>
        <a href={src || undefined} download="habibi-flux-image.jpg"><Download size={15} />{t('Download')}</a>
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
