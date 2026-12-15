const { isEventId } = require('./click-event.cjs');
const { readVoiceRef, voiceKey } = require('./project-voices.cjs');
const { isInstructionId, instructionBodyLimit } = require('./voice-instructions.cjs');
const { voiceoverTextLimit, isVoiceoverText, readTranslations, sameTranslations } = require('./voiceover-text.cjs');

const freezeLimits = { min: 1, max: 3_600_000, initial: 1_000 };
const slowdownSpeed = { min: 1, max: 99, initial: 50 };

function readNarrationEvent(event) {
    const { id, type, frame, text, durationMs, durationFrames, speed } = event;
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
        case 'freeze':
            return inRange(durationMs, freezeLimits) ? { ...base, durationMs } : null;
        case 'slowdown':
            return inRange(speed, slowdownSpeed) && Number.isSafeInteger(durationFrames) && durationFrames >= 1
                && Number.isSafeInteger(frame + durationFrames) ? { ...base, durationFrames, speed } : null;
        default:
            return null;
    }
}

function inRange(value, { min, max }) {
    return Number.isSafeInteger(value) && value >= min && value <= max;
}

function sameNarrationEvent(left, right) {
    return left.id === right.id && left.frame === right.frame && left.text === right.text
        && left.durationMs === right.durationMs && left.durationFrames === right.durationFrames && left.speed === right.speed
        && voiceKey(left.voice) === voiceKey(right.voice)
        && left.instructionId === right.instructionId && (left.customInstructions ?? '') === (right.customInstructions ?? '')
        && sameTranslations(left.translations, right.translations);
}

module.exports = { readNarrationEvent, sameNarrationEvent, voiceoverTextLimit, freezeLimits, slowdownSpeed };
