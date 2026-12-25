import type { Env, User } from '../types';
import { getSessionUser } from '../auth';
import { authMethods, methodEnabled } from '../authMethods';
import { requireDatabase } from '../reliability';

/** A private IPv4 address (10/8, 172.16/12, 192.168/16): an admin panel opened over the company VPN. */
function privateIPv4(host: string): boolean {
  const parts = host.split('.').map(Number);
  if (parts.length !== 4 || parts.some(n => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  const [a, b] = parts;
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

/** PORTAL_REDIRECT_URIS as a list of absolute https URLs, or http URLs on a private IPv4 address
 * (the Cloud admin panel reached over WireGuard, e.g. http://10.0.0.5:8725/v1/admin); anything else
 * is ignored. The panel still uses PKCE (S256), so a code seen on the wire cannot be redeemed. */
function portalRedirectUris(env: Env): string[] {
  return (env.PORTAL_REDIRECT_URIS || '')
    .split(',')
    .map(item => item.trim())
    .filter(item => {
      try {
        const parsed = new URL(item);
        const secure = parsed.protocol === 'https:' || (parsed.protocol === 'http:' && privateIPv4(parsed.hostname));
        return secure && parsed.href === item && !parsed.search && !parsed.hash;
      } catch {
        return false;
      }
    });
}

/** Where /auth/desktop may return an authorization code: VisionStudio's loopback listener or a listed admin panel. */
export function allowedRedirectUri(env: Env, redirectUri: string): boolean {
  return /^http:\/\/(127\.0\.0\.1|localhost):\d{4,5}\/visionxr\/login$/.test(redirectUri)
    || portalRedirectUris(env).includes(redirectUri);
}

/** The user as the website's pages see it. */
export function publicUser(user: User): Record<string, unknown> {
  return { id: user.id, email: user.email, displayName: user.displayName, avatarUrl: user.avatarUrl, createdAt: user.createdAt };
}

/** Answer of a successful sign-in: the user and the new session cookie. */
export function signedIn(user: User, cookieHeader: string): Response {
  return new Response(JSON.stringify({ success: true, user: publicUser(user) }), {
    status: 200,
    headers: { 'Content-Type': 'application/json', 'Set-Cookie': cookieHeader },
  });
}

/** Sign-in configuration, the current user and sign-out of the website session. */
export async function handleSessionApi(request: Request, env: Env, url: URL): Promise<Response | null> {
  if (url.pathname === '/api/auth/config' && request.method === 'GET') {
    return Response.json({
      methods: authMethods(env),
      // False while this edition cannot send email: codes then come from a platform administrator.
      emailDelivery: !!env.RESEND_API_KEY,
      googleClientId: methodEnabled(env, 'google') ? env.GOOGLE_CLIENT_ID || null : null,
      githubClientId: methodEnabled(env, 'github') ? env.GITHUB_CLIENT_ID || null : null,
      // Pages /auth/desktop may return an authorization code to (exact match).
      portalRedirectUris: portalRedirectUris(env),
    }, { headers: { 'Cache-Control': 'public, max-age=60' } });
  }

  if (url.pathname === '/api/auth/me' && request.method === 'GET') {
    const user = await getSessionUser(env, request.headers.get('Cookie'));
    return Response.json({ user: user ? { ...publicUser(user), role: user.role } : null },
                         { headers: { 'Cache-Control': 'no-store' } });
  }

  if (url.pathname === '/api/auth/logout' && request.method === 'POST') {
    // Cookies are stateless: bumping the session version voids this cookie even if a copy of it exists
    // (every browser of the account is signed out; desktop sign-ins are separate and stay).
    const user = await getSessionUser(env, request.headers.get('Cookie'));
    if (user) {
      // A database fault must not keep the visitor signed in on this computer: the cookie is cleared anyway.
      try { await requireDatabase(env).prepare('UPDATE users SET session_version = COALESCE(session_version, 0) + 1 WHERE id = ?').bind(user.id).run(); }
      catch { console.error('[Auth] Session version bump failed on logout'); }
    }
    return new Response(JSON.stringify({ success: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json', 'Set-Cookie': 'vg_session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0' },
    });
  }
  return null;
}
