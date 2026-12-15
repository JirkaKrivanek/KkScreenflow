const { createHash } = require('node:crypto');
const { ProjectError } = require('./files.cjs');
const { isVoiceoverText } = require('../../voiceover-text.cjs');
const { instructionBodyLimit } = require('../../voice-instructions.cjs');

function fingerprint(values) {
    return createHash('sha256').update(JSON.stringify(values)).digest('hex');
}

function sourceFingerprint(language, text) {
    return fingerprint([language, text]);
}

function glossaryText(value) {
    return typeof value === 'string' && value.length <= instructionBodyLimit ? value : '';
}

function applyGlossaryEdit(record, { expected, glossary }) {
    const current = glossaryText(record.data.settings?.voiceGlossary);
    if (expected !== current) throw new ProjectError('project-glossary-conflict');
    if (typeof glossary !== 'string' || glossary.length > instructionBodyLimit) throw new ProjectError('invalid-project-glossary');
    record.data.settings = { ...record.data.settings, voiceGlossary: glossary };
    return { kind: 'glossary', expected: current, glossary };
}

function narrationChanges(edit, languages) {
    if (edit.primary !== languages[0] || !Array.isArray(edit.changes)) throw new ProjectError('project-narration-conflict');
    return edit.changes.map(({ expected, text, translations }) => {
        if (expected?.type !== 'voiceover' || !isVoiceoverText(text) || !Array.isArray(translations)
            || translations.length >= languages.length) throw new ProjectError('invalid-event');
        const next = { ...expected.translations };
        const seen = new Set();
        for (const entry of translations) {
            const { language, text: translated, sourceText } = entry ?? {};
            if (!languages.slice(1).includes(language) || seen.has(language)
                || !isVoiceoverText(translated) || (sourceText !== null && !isVoiceoverText(sourceText))) throw new ProjectError('invalid-event');
            seen.add(language);
            if (translated.trim()) next[language] = { text: translated, source: sourceText === null ? null : sourceFingerprint(edit.primary, sourceText) };
            else delete next[language];
        }
        return { id: expected.id, expected, event: { ...expected, text, translations: next } };
    });
}

function swapPrimary(events, previous, primary) {
    return events.filter(({ type }) => type === 'voiceover').flatMap((event) => {
        const translations = { ...event.translations };
        const promoted = translations[primary];
        if (!promoted && !event.text.trim()) return [];
        delete translations[primary];
        const text = promoted?.text ?? '';
        if (event.text.trim()) {
            const linked = promoted?.source === sourceFingerprint(previous, event.text);
            translations[previous] = { text: event.text, source: linked ? sourceFingerprint(primary, text) : null };
        }
        return [{ id: event.id, expected: event, event: { ...event, text, translations } }];
    });
}

module.exports = { fingerprint, sourceFingerprint, glossaryText, applyGlossaryEdit, narrationChanges, swapPrimary };
