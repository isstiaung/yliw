/**
 * The Worker's entry point. Cloudflare reads every export of this file as a
 * handler, so the logic, its types and its constants live in wallpaper.ts.
 */
import { Context, Env, handle, say } from './wallpaper';

const worker = {
  async fetch(request: Request, env: Env, context: Context): Promise<Response> {
    try {
      return await handle(request, env, context);
    } catch {
      // Nothing about the request is logged: its address is a secret.
      return say(500, 'Something went wrong.');
    }
  },
};

export default worker;
