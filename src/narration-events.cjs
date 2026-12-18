const { isEventId } = require('./click-event.cjs');
const { readVoiceRef, voiceKey } = require('./project-voices.cjs');
const { isInstructionId, instructionBodyLimit } = require('./voice-instructions.cjs');
const { voiceoverTextLimit, isVoiceoverText, readTranslations, sameTranslations } = require('./voiceover-text.cjs');

function readNarrationEvent(event) {
    const { id, type, frame, text } = event;
    if (!isEventId(id) || !Number.isSafeInteger(frame) || frame < 0) return null;
    const base = { id, type, frame };
    switch (type) {
        case 'voiceover': {
            if (!isVoiceoverText(text)) return null;
            const voice = readVoiceRef(event.voice);
            const translations = readTranslations(event.translations);
            const { instructionId, customInstructions } = event;
            if (instructionId !== undefined && !isInstructionId(instructionId)) return null;
            if (customInstructions !== undefined
                && (typeof customInstructions !== 'string' || customInstructions.length > instructionBodyLimit)) return null;
            return {
                ...base, text,
                ...(voice ? { voice } : {}),
                ...(instructionId ? { instructionId } : {}),
                ...(customInstructions ? { customInstructions } : {}),
                ...(Object.keys(translations).length ? { translations } : {}),
            };
        }
        default:
            return null;
    }
}

function sameNarrationEvent(left, right) {
    return left.id === right.id && left.frame === right.frame && left.text === right.text
        && voiceKey(left.voice) === voiceKey(right.voice)
        && left.instructionId === right.instructionId && (left.customInstructions ?? '') === (right.customInstructions ?? '')
        && sameTranslations(left.translations, right.translations);
}

module.exports = { readNarrationEvent, sameNarrationEvent, voiceoverTextLimit };
