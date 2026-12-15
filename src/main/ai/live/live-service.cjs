const { AiError } = require('../ai-errors.cjs');
const { findModel, validVoice } = require('../model-catalog.cjs');
const { createOpenAiLiveProvider } = require('./openai-live.cjs');

function createLiveVoiceService(settings, providers = { openai: createOpenAiLiveProvider() }) {
    return {
        async open({ modelId, voice, instructions, signal } = {}) {
            const { liveModelId, liveVoice } = settings.read();
            const model = findModel(modelId ?? liveModelId, 'live');
            const provider = model && providers[model.provider];
            if (!provider || provider.modelId !== model.id) throw new AiError('ai-model-unavailable');
            const chosen = voice ?? (model.id === liveModelId ? liveVoice : model.defaultVoice);
            if (!validVoice(model, chosen)) throw new AiError('ai-invalid-input');
            return provider.open({ apiKey: settings.getKey(model.provider), voice: chosen, instructions, signal });
        },
    };
}

module.exports = { createLiveVoiceService };
