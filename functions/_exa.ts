import { verifyGemmaRequest } from '../src/gemma-relay-contract';
import { COMPARE_EXCERPT_LIMIT, COMPARE_SEARCH_TIMEOUT, COMPARE_SOURCE_LIMIT, WEB_HIGHLIGHT_LIMIT, WEB_QUERY_LIMIT, WEB_RESULT_LIMIT, WEB_SEARCH_TIMEOUT, safeSourceUrl, webSnippet, type WebSource } from '../src/web-search-contract';
import { workspaceError } from './_workspace';

export async function readBounded(body: ReadableStream<Uint8Array> | null, limit: number) {
  if (!body) return;
  const reader = body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let total = 0;
  let text = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return text + decoder.decode();
      total += value.length;
      if (total > limit) { await reader.cancel(); return; }
      text += decoder.decode(value, { stream: true });
    }
  } finally { reader.releaseLock(); }
}

export async function relayExa(request: Request, relayKey: string | undefined, apiKey: string | undefined) {
  const time = request.headers.get('X-HI-Search-Time') ?? '';
  const signature = request.headers.get('X-HI-Search-Signature') ?? '';
  if (request.method !== 'POST' || !relayKey || !/^[a-f0-9]{64}$/u.test(relayKey) ||
      !/^\d{10,12}$/u.test(time) || !/^[a-f0-9]{64}$/u.test(signature)) return workspaceError(404, 'route_not_found');
  if (request.headers.get('Content-Type')?.split(';')[0] !== 'application/json') return workspaceError(415, 'json_required');
  try {
    const body = await readBounded(request.body, 2048);
    if (!body) return workspaceError(413, 'body_too_large');
    if (!await verifyGemmaRequest(relayKey, time, signature, 'exa:' + body)) return workspaceError(404, 'route_not_found');
    const data = JSON.parse(body);
    const query = data?.query;
    const compare = data?.compare === true;
    const moderation = data?.moderation === true;
    if (typeof query !== 'string' || webSnippet(query, WEB_QUERY_LIMIT) !== query || query.length < 3 ||
        Object.keys(data).length !== 1 + Number(compare) + Number(moderation)) return workspaceError(400, 'invalid_body');
    if (!apiKey) return workspaceError(503, 'web_search_unavailable');

    const numResults = compare ? COMPARE_SOURCE_LIMIT : WEB_RESULT_LIMIT;
    const result = await fetch('https://api.exa.ai/search', {
      method: 'POST', redirect: 'manual', signal: AbortSignal.any([request.signal, AbortSignal.timeout(compare ? COMPARE_SEARCH_TIMEOUT : WEB_SEARCH_TIMEOUT)]),
      headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey },
      body: JSON.stringify({ query, type: 'auto', numResults, ...(moderation && { moderation }),
        contents: compare ? { highlights: { maxCharacters: COMPARE_EXCERPT_LIMIT } } : { highlights: true } }),
    });
    if ([402, 429].includes(result.status)) return workspaceError(429, 'web_search_limit');
    if (!result.ok) {
      console.warn(JSON.stringify({ event: 'exa_search_upstream_failed', status: result.status }));
      return workspaceError(503, 'web_search_unavailable');
    }
    const raw = await readBounded(result.body, 128 * 1024);
    const { results } = JSON.parse(raw ?? '{}');
    if (!Array.isArray(results)) return workspaceError(502, 'web_search_unavailable');
    const sources = new Map<string, WebSource>();
    for (const entry of results) {
      const url = safeSourceUrl(entry?.url);
      const excerpt = Array.isArray(entry?.highlights)
        ? webSnippet(entry.highlights.filter((line: unknown) => typeof line === 'string').join(' '), compare ? COMPARE_EXCERPT_LIMIT : WEB_HIGHLIGHT_LIMIT) : '';
      if (!url || !excerpt || sources.has(url)) continue;
      sources.set(url, { url, title: webSnippet(entry.title, 100) || new URL(url).hostname, excerpt });
      if (sources.size === numResults) break;
    }
    return Response.json({ sources: [...sources.values()] }, { headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
  } catch (error) {
    if (error instanceof SyntaxError) return workspaceError(400, 'invalid_body');
    console.warn(JSON.stringify({ event: 'exa_search_request_failed',
      timeout: error instanceof DOMException && error.name === 'TimeoutError' }));
    return workspaceError(503, 'web_search_unavailable');
  }
}
