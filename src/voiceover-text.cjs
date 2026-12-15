const { projectLanguageCodes } = require('./project-languages.cjs');

const voiceoverTextLimit = 100_000;
const synthesisTextLimit = 10_000;
const synthesisInstructionsLimit = 40_000;
const languages = new Set(projectLanguageCodes);

function isVoiceoverText(value) {
    return typeof value === 'string' && value.length <= voiceoverTextLimit;
}

function readTranslations(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    return Object.fromEntries(Object.entries(value).flatMap(([code, entry]) => {
        if (!languages.has(code) || !isVoiceoverText(entry?.text) || !entry.text.trim()) return [];
        const source = typeof entry.source === 'string' && /^[a-f0-9]{64}$/u.test(entry.source) ? entry.source : null;
        return [[code, { text: entry.text, source }]];
    }));
}

function sameTranslations(left = {}, right = {}) {
    const entries = Object.entries(left);
    return entries.length === Object.keys(right).length && entries.every(([code, entry]) =>
        entry.text === right[code]?.text && entry.source === right[code].source);
}

module.exports = { voiceoverTextLimit, synthesisTextLimit, synthesisInstructionsLimit, isVoiceoverText, readTranslations, sameTranslations };
