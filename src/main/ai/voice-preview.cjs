const { AiError } = require('./ai-errors.cjs');
const { findModel, validVoice } = require('./model-catalog.cjs');

const samples = {
    cs: 'Dobrý den. Takhle zní můj hlas v češtině.',
    en: 'Hello. This is what my voice sounds like in English.',
};

function createVoicePreview(service, cache, livePreview) {
    return async function preview(request) {
        const { modelId, voice, language } = request ?? {};
        const model = findModel(modelId);
        const synthesize = model?.kind === 'speech' ? service.synthesizeSpeech : model?.kind === 'live' ? livePreview : null;
        if (!synthesize || !validVoice(model, voice) || !Object.hasOwn(samples, language)) throw new AiError('ai-invalid-input');
        return cache.get(modelId, voice, language, () => synthesize({ modelId, voice, language, text: samples[language] }));
    };
}

module.exports = { createVoicePreview };
