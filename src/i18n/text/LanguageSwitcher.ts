import { bilingual } from '../bilingual';

export const languageSwitcherText = bilingual({
  en: {
    shortName: 'EN',
    language: 'Language',
    switchLanguage: (current: string) => `Language: ${current}. Switch language`,
  },
  zh: {
    shortName: '中',
    language: '语言',
    switchLanguage: (current: string) => `语言：${current}，切换语言`,
  },
});
