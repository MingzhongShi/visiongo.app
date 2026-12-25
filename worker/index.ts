/**
 * VISIONGO website Worker: one entry for both editions (Cloudflare Workers, and Node via deploy/server.mjs).
 *
 * A request passes the browser-write guard and canonical redirects, then the API handlers in
 * order (each answers its own paths and returns null for the rest); unmatched /api/* is a JSON
 * 404 and everything else is served by routes/site.ts.
 */
import type { Env } from './types';
import { json } from './reliability';
import { withErrorCode } from './errorCodes';
import { receiveInquiry, dispatchInquiries, forwardInquiries, handleAdminInquiriesApi } from './contacts';
import { handleReleaseAdmin, handleReleaseManifest } from './releases';
import { handleAccountApi, handleAdminUsersApi } from './accountAdmin';
import { handleDesktopSessionApi } from './desktopSessions';
import { handleOrganizationApi } from './organizations';
import { handleHealthApi } from './routes/health';
import { handleDownloadApi } from './routes/downloads';
import { handleSessionApi } from './routes/session';
import { handleEmailAuthApi } from './routes/emailAuth';
import { handleOAuthApi } from './routes/oauth';
import { handleDesktopAuthApi } from './routes/desktop';
import { canonicalRedirect, guardBrowserWrite, serveSite } from './routes/site';

type Handler = (request: Request, env: Env, url: URL, ctx: ExecutionContext) => Promise<Response | null>;

const API: Handler[] = [
  handleHealthApi,
  // Release manifests (SDK releases 1) before the GitHub release listing that shares /api/releases.
  handleReleaseManifest,
  handleReleaseAdmin,
  handleDownloadApi,
  async (request, env, url, ctx) => url.pathname === '/api/contact' && request.method === 'POST' ? receiveInquiry(request, env, ctx) : null,
  handleSessionApi,
  handleEmailAuthApi,
  handleOAuthApi,
  handleDesktopAuthApi,
  handleAccountApi,
  handleAdminUsersApi,
  handleAdminInquiriesApi,
  handleDesktopSessionApi,
  handleOrganizationApi,
];

async function handleRequest(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const url = new URL(request.url);
  const early = await guardBrowserWrite(request, env, url) ?? canonicalRedirect(request, env, url);
  if (early) return early;
  for (const handler of API) {
    const response = await handler(request, env, url, ctx);
    if (response) return response;
  }
  // Unhandled /api/* never falls through to an HTML page.
  if (url.pathname.startsWith('/api/')) return json({ error: 'API route not found', path: url.pathname }, 404);
  return serveSite(request, env, url);
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Expired one-use records, old desktop refresh tokens, then queued contact inquiries. Each job runs on
 * its own, so one failing (e.g. the mail service) does not stop the others.
 */
async function cleanUp(env: Env): Promise<void> {
  const db = env.DB!;
  const now = Date.now();
  const dayAgo = new Date(now - DAY_MS).toISOString();
  const jobs: [string, () => Promise<unknown>][] = [
    ['expired records', () => db.batch([
      db.prepare('DELETE FROM github_oauth_states WHERE expires_at <= ?').bind(now),
      db.prepare('DELETE FROM request_limits WHERE expires_at <= ?').bind(now),
      db.prepare('DELETE FROM email_verification_codes WHERE expires_at <= ?').bind(now),
      db.prepare('DELETE FROM desktop_auth_code_redemptions WHERE expires_at <= ?').bind(now),
    ])],
    // Refresh tokens expired a day ago. Used tokens stay until they expire, so a stolen copy presented
    // later still ends the whole sign-in (reuse detection). The first token of a sign-in stays while the
    // sign-in is alive, as it records when that computer signed in.
    ['desktop refresh tokens', () => db.prepare(`DELETE FROM desktop_refresh_tokens WHERE expires_at < ?
        AND (created_at > (SELECT MIN(f.created_at) FROM desktop_refresh_tokens f WHERE f.family_id = desktop_refresh_tokens.family_id)
             OR NOT EXISTS (SELECT 1 FROM desktop_refresh_tokens l WHERE l.family_id = desktop_refresh_tokens.family_id AND l.expires_at >= ?))`)
      .bind(dayAgo, dayAgo).run()],
    ['inquiry notifications', () => dispatchInquiries(env)],
    ['inquiry Cloud forward', () => forwardInquiries(env)],
  ];
  for (const [name, job] of jobs) {
    try { await job(); } catch { console.error(`[Cleanup] ${name} failed`); }
  }
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    try { return await withErrorCode(await handleRequest(request, env, ctx)); }
    catch { console.error('[Worker] Request failed'); return withErrorCode(json({ error: 'Service temporarily unavailable. Please retry.' }, 503)); }
  },
  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    if (!env.DB) return;
    ctx.waitUntil(cleanUp(env));
  },
};
