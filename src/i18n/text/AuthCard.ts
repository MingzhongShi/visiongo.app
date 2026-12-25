import { bilingual } from '../bilingual';

export const authCardText = bilingual({
  en: {
    fastOauthLogin: 'Google or GitHub',
    emailSignIn: 'Email sign-in / sign-up',
    or: 'or',
    noOauthAccount: 'No Google or GitHub account? Sign up with email',
    endToEnd: 'HTTPS encrypted in transit · Passwords stored salted and hashed',
    signInMethods: 'Sign-in method',
  },
  zh: {
    fastOauthLogin: '第三方快捷登录',
    emailSignIn: '工作邮箱注册 / 登录',
    or: '或',
    noOauthAccount: '没有第三方账号？使用邮箱验证码注册',
    endToEnd: 'HTTPS 加密传输 · 密码加盐哈希存储',
    signInMethods: '登录方式',
  },
});
