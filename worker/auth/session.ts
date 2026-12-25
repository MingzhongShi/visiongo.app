import { Env, User } from '../types';
import { getUserById } from './users';
import { signHmacSha256, verifyHmacSha256 } from './signing';

export interface SessionPayload {
  userId: string;
  googleSub?: string;
  authSubject?: string;
  exp: number; // Unix timestamp in ms
  /** When the user signed in for this session (ms); absent in sessions created before it was recorded. */
  iat?: number;
  /** users.session_version when the session was created; absent means 0. */
  sv?: number;
}

/**
 * Creates a signed session cookie: base64url(UTF-8 JSON payload) + "." + HMAC-SHA256 of that part.
 * The payload is UTF-8 encoded, so an email such as 张三@qq.com as subject signs in like any other.
 */
export async function createSessionCookie(
  userId: string,
  authSubject: string,
  secretKey?: string,
  sessionVersion = 0
): Promise<{ cookieHeader: string; sessionPayload: SessionPayload }> {
  if (!secretKey) throw new Error('SESSION_SECRET is not configured');
  const exp = Date.now() + 30 * 24 * 60 * 60 * 1000; // 30 days
  const sessionPayload: SessionPayload = { userId, googleSub: authSubject, authSubject, exp, iat: Date.now(), sv: sessionVersion };
  const token = await signHmacSha256(JSON.stringify(sessionPayload), secretKey);
  const maxAgeSec = 30 * 24 * 60 * 60;
  const cookieHeader = `vg_session=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAgeSec}`;
  return { cookieHeader, sessionPayload };
}

/**
 * Verifies and parses a signed session cookie. Cookies issued before the UTF-8 encoding
 * (ASCII payloads) have the same format and stay valid.
 */
export async function verifySessionCookie(
  cookieHeader: string | null,
  secretKey?: string
): Promise<SessionPayload | null> {
  if (!cookieHeader || !secretKey) return null;
  const match = cookieHeader.match(/(?:^|;\s*)vg_session=([^;]+)/);
  if (!match) return null;
  const decoded = await verifyHmacSha256(match[1], secretKey);
  if (!decoded) return null;
  try {
    const payload = JSON.parse(decoded) as SessionPayload;
    if (typeof payload.exp !== 'number' || Date.now() > payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}

/**
 * The user of a valid session cookie whose session version is current; null otherwise
 * (no or forged cookie, expired, deleted user, or a password reset since sign-in).
 */
export async function getSessionUser(env: Env, cookieHeader: string | null): Promise<User | null> {
  return (await getSession(env, cookieHeader))?.user ?? null;
}

/** The signed-in user and when they signed in (0 when the session predates that record). */
export async function getSession(env: Env, cookieHeader: string | null): Promise<{ user: User; signedInAt: number } | null> {
  const session = await verifySessionCookie(cookieHeader, env.SESSION_SECRET);
  if (!session) return null;
  const user = await getUserById(env, session.userId);
  if (!user || (session.sv || 0) !== (user.sessionVersion || 0)) return null;
  return { user, signedInAt: session.iat || 0 };
}
