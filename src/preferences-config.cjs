const languages = { cs: 'Čeština', en: 'English' };
const themes = ['dark', 'light'];

const isLanguage = (value) => typeof value === 'string' && Object.hasOwn(languages, value);
const isTheme = (value) => themes.includes(value);

module.exports = { languages, themes, isLanguage, isTheme };
