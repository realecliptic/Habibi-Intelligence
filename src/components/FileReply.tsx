import { Download, FileText } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { FILE_MIME, type GeneratedFile } from '../generated-file-contract';
import { accountHeaders } from '../useWorkspace';
import { useCopy } from '../workspace-language';
import { API_PATH } from '../workspace-contract';

export function FileReply({ file, path }: { file: GeneratedFile; path?: string }) {
  const t = useCopy();
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const request = useRef<AbortController>(null);
  useEffect(() => () => request.current?.abort(), [path]);

  async function download() {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setFailed(false);
    try {
      let blob: Blob;
      // Never open generated HTML or source code as a page in the workspace.
      if (file.data) {
        const bytes = Uint8Array.from(atob(file.data), (character) => character.charCodeAt(0));
        blob = new Blob([bytes], { type: 'application/octet-stream' });
      } else {
        if (!path) throw new Error();
        const response = await fetch(API_PATH + path, {
          headers: accountHeaders(), cache: 'no-store', signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12_000)]),
        });
        if (!response.ok || response.headers.get('Content-Type') !== FILE_MIME[file.format]) throw new Error();
        blob = new Blob([await response.arrayBuffer()], { type: 'application/octet-stream' });
      }
      if (controller.signal.aborted) return;
      if (blob.size !== file.size) throw new Error();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = file.name;
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
    } catch {
      if (!controller.signal.aborted) setFailed(true);
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setLoading(false);
    }
  }

  return <div className="generated-file">
    <FileText size={20} aria-hidden="true" />
    <div>
      <strong>{file.name}</strong>
      <small>{file.format.toUpperCase()} · {file.size < 1024 ? `${file.size} B` : `${Math.ceil(file.size / 1024)} KB`}</small>
    </div>
    <button type="button" className="workspace-action" disabled={loading || (!path && !file.data)}
      aria-label={`${t('Download')} ${file.name}`} onClick={() => void download()}>
      <Download size={15} aria-hidden="true" />{t(loading ? 'Downloading…' : 'Download')}
    </button>
    {failed && <small role="alert">{t('Could not download this file. Try again.')}</small>}
  </div>;
}
