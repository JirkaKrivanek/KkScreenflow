const { AiError } = require('./ai-errors.cjs');
const { findModel, validVoice } = require('./model-catalog.cjs');
const { createOpenAiText } = require('./openai-text.cjs');
const { createOpenAiSpeech } = require('./openai-speech.cjs');
const { createGoogleProvider } = require('./google.cjs');
const { createElevenLabsProvider } = require('./elevenlabs.cjs');
const { protectBracketedInstructions } = require('./bracketed-instructions.cjs');
const { voiceoverTextLimit, synthesisTextLimit, synthesisInstructionsLimit } = require('../../voiceover-text.cjs');
const { instructionBodyLimit } = require('../../voice-instructions.cjs');

// Provider adapters implement editText, listVoices and/or synthesizeSpeech.
// Each adapter receives its own model selection and credentials from the service.
function createOpenAiProvider(dependencies = {}) {
    return {
        editText: createOpenAiText(dependencies),
        listVoices: ({ model }) => model.voices.map((id) => ({ id, label: id })),
        synthesizeSpeech: createOpenAiSpeech(dependencies),
    };
}

function defaultProviders() {
    return { openai: createOpenAiProvider(), google: createGoogleProvider(), elevenlabs: createElevenLabsProvider() };
}

function checkedString(value, maximum, optional = false) {
    if (value === undefined && optional) return '';
    if (typeof value !== 'string' || value.length > maximum || (!optional && !value.trim())) {
        throw new AiError('ai-invalid-input');
    }
    return value;
}

function createAiService(settings, providers = defaultProviders()) {
    function chooseModel(id, kind, operation) {
        const model = findModel(id, kind);
        const provider = model && providers[model.provider];
        if (typeof provider?.[operation] !== 'function') throw new AiError('ai-model-unavailable');
        return { model, provider };
    }

    async function editText(operation, request = {}, onModel) {
        const preferences = settings.read();
        const { model, provider } = chooseModel(request.modelId ?? preferences.textModelId, 'text', 'editText');
        const effort = request.effort ?? preferences.reasoningByModel[model.id];
        if (!model.efforts.includes(effort)) throw new AiError('ai-invalid-input');

        const text = checkedString(request.text, voiceoverTextLimit);
        const glossary = checkedString(request.glossary, instructionBodyLimit, true);
        const sourceLanguage = checkedString(request.sourceLanguage, 100, operation === 'translate') || 'auto';
        const targetLanguage = operation === 'translate' ? checkedString(request.targetLanguage, 100) : undefined;
        const protectedText = protectBracketedInstructions(text);
        if (protectedText?.onlyInstructions) return { text, modelId: model.id };

        const apiKey = settings.getKey(model.provider);
        onModel?.({ modelId: model.id, effort });
        const result = await provider.editText({
            modelId: model.id, effort, apiKey, operation, text: protectedText?.text ?? text, sourceLanguage, targetLanguage,
            ...(glossary ? { glossary } : {}),
        });
        if (!protectedText) return result;

        const restored = protectedText.restore(result.text);
        if (restored === null) throw new AiError('ai-bracketed-instructions-changed');
        return { ...result, text: restored };
    }

    return {
        correctText: (request, onModel) => editText('correct', request, onModel),
        translateText: (request, onModel) => editText('translate', request, onModel),

        async listVoices(request = {}) {
            const preferences = settings.read();
            const live = findModel(request.modelId, 'live');
            if (live) return live.voices.map((id) => ({ id, label: id }));
            const { model, provider } = chooseModel(request.modelId ?? preferences.speechModelId, 'speech', 'listVoices');
            const apiKey = model.voices || model.auth === 'oauth' ? undefined : settings.getKey(model.provider);
            return provider.listVoices({ model, apiKey });
        },

        previewSpeech(request, onModel) {
            const model = findModel(request.modelId, 'speech');
            const provider = model && providers[model.provider];
            if (!provider?.previewSpeech) return this.synthesizeSpeech(request, undefined, onModel);
            onModel?.({ modelId: model.id });
            return provider.previewSpeech(request);
        },

        async synthesizeSpeech(request = {}, signal, onModel) {
            const preferences = settings.read();
            const { model, provider } = chooseModel(request.modelId ?? preferences.speechModelId, 'speech', 'synthesizeSpeech');
            const text = checkedString(request.text, synthesisTextLimit);
            const language = checkedString(request.language, 100);
            const instructions = checkedString(request.instructions, synthesisInstructionsLimit, true);
            const voice = request.voice ?? preferences.speechVoicesByModel[model.id]?.id ?? model.defaultVoice;
            if (!voice) throw new AiError('ai-voice-required');
            if (!validVoice(model, voice)) throw new AiError('ai-invalid-input');
            if (signal?.aborted) throw new AiError('ai-cancelled');
            const apiKey = model.auth === 'oauth' ? undefined : settings.getKey(model.provider);
            onModel?.({ modelId: model.id });
            return provider.synthesizeSpeech({ modelId: model.id, apiKey, text, language, voice, instructions,
                ...(signal ? { signal } : {}) });
        },
    };
}

module.exports = { createAiService, createOpenAiProvider, defaultProviders };
