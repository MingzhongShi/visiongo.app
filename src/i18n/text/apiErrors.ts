import { bilingual } from '../bilingual';
import type { SupportedLocale } from '../../types/i18n';

/** Texts every account and sign-in screen shares. */
export const commonText = bilingual({
  en: {
    loading: 'Loading…',
    network: 'Network connection failed. Please try again later.',
    cloudUnavailable: 'The cloud service is temporarily unavailable. Please try again later.',
    retry: 'Retry',
  },
  zh: {
    loading: '正在加载…',
    network: '网络连接失败，请稍后重试',
    cloudUnavailable: '云服务暂时不可用，请稍后重试',
    retry: '重试',
  },
});

// Error answers carry a stable `code` (worker/errorCodes.ts adds a generic one per HTTP status; routes name
// a more specific one, listed in the worker's auth error codes). Specific codes are translated here. The two
// tables may differ: a code missing from one language falls through to the server's own text when that is
// in the UI language (WEAK_PASSWORD: the Chinese server text names the rule that failed).
const specific = bilingual<Record<string, string>>({
  en: {
    FIELDS_REQUIRED: 'Please fill in all required fields.',
    EMAIL_INVALID: 'Please enter a valid email address.',
    WEAK_PASSWORD: 'The password does not meet the rules: 8–128 characters with both letters and digits.',
    EMAIL_TAKEN: 'This email already has an account. Please sign in.',
    CODE_INVALID: 'The verification code is wrong.',
    CODE_EXPIRED: 'The verification code has expired. Please request a new one.',
    CODE_LOCKED: 'Too many wrong tries: this code no longer works. Please request a new one.',
    INVALID_CREDENTIALS: 'Wrong email or password.',
    RATE_LIMITED: 'Too many attempts. Please try again later.',
    CODE_COOLDOWN: 'A code was sent less than a minute ago. Please wait a moment before requesting another.',
    email_not_configured: 'This site cannot send email yet. Ask an administrator for a verification code and enter it below.',
    EMAIL_SEND_FAILED: 'Could not send the verification code. Please try again later.',
    CURRENT_PASSWORD_WRONG: 'The current password is not correct.',
    REAUTH_REQUIRED: 'For your security, sign out and sign in again first.',
    login_required: 'For your security, sign out and sign in again first.',
    AUTH_METHOD_DISABLED: 'This sign-in method is not available on this site.',
    GOOGLE_CREDENTIAL_INVALID: 'Google sign-in could not be verified. Please try again.',
    ORIGIN_INVALID: 'The request was refused. Reload the page and try again.',
    SERVER_ERROR: 'The server ran into a problem. Please try again later.',
    cloud_unavailable: 'The cloud service is temporarily unavailable. Please try again later.',
  },
  zh: {
    FIELDS_REQUIRED: '请填写所有必填项',
    EMAIL_INVALID: '请输入有效的邮箱地址',
    EMAIL_TAKEN: '该邮箱已有账号，请直接登录',
    CODE_INVALID: '验证码不正确',
    CODE_EXPIRED: '验证码已过期，请重新获取',
    CODE_LOCKED: '验证码错误次数过多，已失效，请重新获取',
    INVALID_CREDENTIALS: '邮箱或密码错误',
    RATE_LIMITED: '尝试次数过多，请稍后重试',
    CODE_COOLDOWN: '验证码刚刚发送过，请一分钟后再获取',
    email_not_configured: '本站暂未开通邮件发送，请向管理员索取验证码，收到后直接填入下方',
    EMAIL_SEND_FAILED: '验证码发送失败，请稍后重试',
    CURRENT_PASSWORD_WRONG: '当前密码不正确',
    REAUTH_REQUIRED: '为安全起见，请退出后重新登录再操作',
    login_required: '为安全起见，请退出后重新登录再操作',
    AUTH_METHOD_DISABLED: '本站未开通这种登录方式',
    GOOGLE_CREDENTIAL_INVALID: '登录验证失败，请重试',
    ORIGIN_INVALID: '请求被拒绝，请刷新页面后重试',
    SERVER_ERROR: '服务器出错，请稍后重试',
    cloud_unavailable: '云服务暂时不可用，请稍后重试',
  },
});

// Generic codes (one per HTTP status) only say what kind of failure it was; for 400/404/409 the caller's
// own fallback ("登录失败") says more, so only these are translated.
const generic = bilingual<Record<string, string>>({
  en: {
    UNAUTHORIZED: 'Your sign-in has expired. Please sign in again.',
    FORBIDDEN: 'You do not have permission to do this.',
    TOO_MANY_REQUESTS: 'Too many attempts. Please try again later.',
    INTERNAL_ERROR: 'The server ran into a problem. Please try again later.',
    UPSTREAM_FAILED: 'The cloud service is temporarily unavailable. Please try again later.',
    UNAVAILABLE: 'The service is temporarily unavailable. Please try again later.',
    TIMEOUT: 'The request timed out. Please try again later.',
  },
  zh: {
    UNAUTHORIZED: '登录已过期，请重新登录',
    FORBIDDEN: '你没有权限执行这个操作',
    TOO_MANY_REQUESTS: '尝试次数过多，请稍后重试',
    INTERNAL_ERROR: '服务器出错，请稍后重试',
    UPSTREAM_FAILED: '云服务暂时不可用，请稍后重试',
    UNAVAILABLE: '服务暂时不可用，请稍后重试',
    TIMEOUT: '请求超时，请稍后重试',
  },
});

const GENERIC_OF_STATUS: Record<number, string> = {
  401: 'UNAUTHORIZED', 403: 'FORBIDDEN', 429: 'TOO_MANY_REQUESTS', 500: 'INTERNAL_ERROR',
  502: 'UPSTREAM_FAILED', 503: 'UNAVAILABLE', 504: 'TIMEOUT',
};

const HAN = /[㐀-鿿]/;

/**
 * The text to show for a failed API answer, in the UI language: a translated specific code, else the
 * server's own `error` when it is written in the UI language, else a generic text for the status, else
 * `fallback`. Pass null (or status 0, see settle) for a request that never got an answer.
 */
export function apiErrorText(lang: SupportedLocale | boolean, result: { status?: number; data?: any } | null, fallback: string): string {
  const zh = lang === true || lang === 'zh';
  if (!result || result.status === 0) return commonText(zh).network;
  const data = result.data && typeof result.data === 'object' ? result.data : {};
  const codes = [data.code, data.error].filter((value): value is string => typeof value === 'string');
  const table = specific(zh);
  for (const code of codes) {
    const key = Object.keys(table).find(name => name.toLowerCase() === code.toLowerCase());
    if (key) return table[key];
  }
  const server = typeof data.error_description === 'string' && data.error_description ? data.error_description
    : typeof data.error === 'string' ? data.error : '';
  // A server sentence (not a bare code such as "Unauthorized") in the UI's language is the most precise.
  if (server && HAN.test(server) === zh && (zh || /\s/.test(server))) return server;
  const genericCode = typeof data.code === 'string' && generic(zh)[data.code] ? data.code
    : GENERIC_OF_STATUS[result.status ?? 0];
  return (genericCode && generic(zh)[genericCode]) || fallback;
}

/** Runs an API call; a network failure comes back as status 0 instead of a rejection. */
export async function settle<T>(request: Promise<{ ok: boolean; status: number; data: T }>): Promise<{ ok: boolean; status: number; data: T; offline?: boolean }> {
  try { return await request; } catch { return { ok: false, status: 0, data: {} as T, offline: true }; }
}
