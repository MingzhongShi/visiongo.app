import { bilingual } from '../bilingual';

export const googleSignInButtonText = bilingual({
  en: {
    authenticationVerificationFailed: 'Google sign-in could not be verified. Please try again.',
    connecting: 'Signing in…',
    unavailable: 'Google sign-in is unavailable right now. Please use another sign-in method.',
  },
  zh: {
    authenticationVerificationFailed: '登录验证失败，请重试',
    connecting: '正在登录…',
    unavailable: 'Google 登录暂不可用，请使用其他登录方式。',
  },
});
