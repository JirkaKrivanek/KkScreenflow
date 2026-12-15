function readVoiceRef(value) {
    if (typeof value?.modelId !== 'string' || typeof value.voiceId !== 'string'
        || !/^[A-Za-z0-9._-]{1,128}$/u.test(value.modelId) || !/^[A-Za-z0-9._-]{1,128}$/u.test(value.voiceId)) return null;
    return { modelId: value.modelId, voiceId: value.voiceId };
}

function voiceKey(voice) {
    return voice ? `${voice.modelId}/${voice.voiceId}` : '';
}

function readPreferredVoices(values) {
    if (!Array.isArray(values)) return [];
    const voices = new Map();
    for (const value of values) {
        const voice = readVoiceRef(value);
        const key = voiceKey(voice);
        if (!voice || voices.has(key)) continue;
        const label = typeof value.label === 'string' ? value.label.trim().slice(0, 130) : '';
        const modelLabel = typeof value.modelLabel === 'string' ? value.modelLabel.trim().slice(0, 130) : '';
        voices.set(key, { ...voice, label: label || voice.voiceId, modelLabel: modelLabel || voice.modelId });
    }
    return [...voices.values()];
}

module.exports = { readVoiceRef, voiceKey, readPreferredVoices };
