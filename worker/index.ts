/**
 * The Worker's entry point. Cloudflare reads every export of this file as a
 * handler, so the logic, its types and its constants live in wallpaper.ts.
 */
import { Context, Env, handle, say } from './wallpaper';
import { todayIn } from '../src/wallpaper/options';
import { sweep } from './records';

// The first date worked out in a time zone loads the zone tables, and that
// one step takes about as long as a whole request is allowed on Cloudflare's
// free plan (some 10 ms, measured in its runtime). Done here it is part of
// starting up, which is allowed a second, and the first wallpaper asked for
// is drawn as quickly as any other.
todayIn('UTC', new Date(0));

const worker = {
  async fetch(request: Request, env: Env, context: Context): Promise<Response> {
    try {
      return await handle(request, env, context);
    } catch {
      // Nothing about the request is logged: its address is a secret.
      return say(500, 'Something went wrong.');
    }
  },

  /** Once a day, by the cron trigger in wrangler.jsonc: remove wallpapers nobody uses any more. */
  async scheduled(_event: unknown, env: Env): Promise<void> {
    await sweep(env.DB, new Date());
  },
};

export default worker;
