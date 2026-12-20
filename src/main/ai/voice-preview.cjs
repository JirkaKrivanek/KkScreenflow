const { AiError } = require('./ai-errors.cjs');
const { findModel, validVoice } = require('./model-catalog.cjs');

const samples = {
    cs: 'Dobrý den. Takhle zní můj hlas v češtině.',
    en: 'Hello. This is what my voice sounds like in English.',
};

function createVoicePreview(service, cache, livePreview) {
    return async function preview(request, onModel) {
        const { modelId, voice, language } = request ?? {};
        const model = findModel(modelId);
        const speech = model?.kind === 'speech';
        if (!(speech || (model?.kind === 'live' && livePreview)) || !validVoice(model, voice) || !Object.hasOwn(samples, language)) {
            throw new AiError('ai-invalid-input');
        }
        const input = { modelId, voice, language, text: samples[language] };
        if (model.catalogPreview) return service.previewSpeech(input, onModel);
        return cache.get(modelId, voice, language, (report) => speech
            ? (service.previewSpeech ? service.previewSpeech(input, report) : service.synthesizeSpeech(input, undefined, report))
            : livePreview(input, report), onModel);
    };
}

module.exports = { createVoicePreview };
