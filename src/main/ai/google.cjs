const { AiError } = require('./ai-errors.cjs');
const { providerRequest } = require('./http.cjs');
const { textInstructions } = require('./text-instructions.cjs');
const { geminiMaleVoices, geminiFemaleVoices } = require('./model-catalog.cjs');
const { voiceWav } = require('./wav-audio.cjs');

const endpoint = 'https://generativelanguage.googleapis.com/v1beta/interactions';

function createGoogleProvider({ fetchResponse = globalThis.fetch, timeoutMs = 120_000 } = {}) {
    async function interact(apiKey, body, signal) {
        const data = await providerRequest(fetchResponse, endpoint, {
            method: 'POST',
            headers: { 'x-goog-api-key': apiKey, 'Content-Type': 'application/json', 'Api-Revision': '2026-05-20' },
            body: JSON.stringify({ ...body, store: false }),
        }, timeoutMs, (response) => response.json(), signal);
        if (data.status !== 'completed') throw new AiError('ai-provider-failed');
        return (data.steps ?? []).filter(({ type }) => type === 'model_output').flatMap(({ content }) => content ?? []);
    }

    return {
        async editText({ modelId, effort, apiKey, operation, text, sourceLanguage, targetLanguage, glossary }) {
            const output = await interact(apiKey, {
                model: modelId,
                system_instruction: textInstructions(operation, glossary),
                input: JSON.stringify({ text, sourceLanguage, targetLanguage }),
                generation_config: { thinking_level: effort },
            });
            const result = output.filter((part) => part.type === 'text' && typeof part.text === 'string').map((part) => part.text).join('');
            if (!result.trim()) throw new AiError('ai-empty-output');
            return { text: result, modelId };
        },

        listVoices: () => [
            ...geminiMaleVoices.map((id) => ({ id, label: id, gender: 'male' })),
            ...geminiFemaleVoices.map((id) => ({ id, label: id, gender: 'female' })),
        ],

        async synthesizeSpeech({ modelId, apiKey, text, language, voice, instructions, signal }) {
            const style = [`Read verbatim in language ${language}.`, instructions].filter(Boolean).join(' ');
            const output = await interact(apiKey, {
                model: modelId,
                input: [{ type: 'user_input', content: [{ type: 'text', text,
                    annotations: [{ type: 'speech_metadata', style }] }] }],
                response_format: { type: 'audio' },
                generation_config: { speech_config: [{ voice }] },
            }, signal);
            const audio = output.findLast((part) => part.type === 'audio' && typeof part.data === 'string');
            if (!audio) throw new AiError('ai-empty-output');
            return voiceWav(Buffer.from(audio.data, 'base64'), modelId, voice);
        },
    };
}

module.exports = { createGoogleProvider };
