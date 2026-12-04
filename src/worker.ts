import { relayGemma, type GemmaBinding } from '../functions/_gemma';
import { GEMMA_RELAY_PATH } from './gemma-relay-contract';
import { onRequest, type AuthEnvironment } from '../functions/_middleware';

interface WorkerEnvironment extends AuthEnvironment {
  AI?: GemmaBinding;
  ASSETS: {
    fetch(request: Request): Promise<Response>;
  };
}

const PUBLIC_HOST = 'intelligence.habibiland.org';

export default {
  fetch(request: Request, env: WorkerEnvironment): Promise<Response> {
    const url = new URL(request.url);
    if (url.hostname !== PUBLIC_HOST) {
      url.hostname = PUBLIC_HOST;
      url.protocol = 'https:';
      return Promise.resolve(Response.redirect(url.toString(), 308));
    }

    if (url.protocol !== 'https:') {
      url.protocol = 'https:';
      return Promise.resolve(Response.redirect(url.toString(), 308));
    }

    if (url.pathname === GEMMA_RELAY_PATH) return relayGemma(request, env.HI_BACKEND_KEY, env.AI);

    return onRequest({
      request,
      env,
      next: async () => {
        const asset = await env.ASSETS.fetch(request);
        if (!asset.headers.get('Content-Type')?.startsWith('text/html')) return asset;
        const headers = new Headers(asset.headers);
        headers.set('Cache-Control', 'private, no-store');
        headers.set('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' https://cdn.discordapp.com; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
        headers.set('Referrer-Policy', 'same-origin');
        headers.set('X-Content-Type-Options', 'nosniff');
        return new Response(asset.body, { status: asset.status, headers });
      },
    });
  },
};
