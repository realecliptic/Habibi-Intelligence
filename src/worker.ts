import type { DiscordEnvironment } from '../functions/_discord';
import { onRequest } from '../functions/_middleware';

interface WorkerEnvironment extends DiscordEnvironment {
  PASSCODE?: string;
  SESSION_SECRET?: string;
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

    return onRequest({
      request,
      env,
      next: () => env.ASSETS.fetch(request),
    });
  },
};
