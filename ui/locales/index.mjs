import cs from './cs.mjs';
import en from './en.mjs';
import config from '../../src/preferences-config.cjs';

export const locales = { cs, en };
export const languageOptions = Object.entries(config.languages).map(([code, label]) => ({ code, label }));
