const { AiError } = require('./ai-errors.cjs');
const { providerRequest } = require('./http.cjs');
const { maxAudioBytes, pcmToWav, voiceWav } = require('./wav-audio.cjs');

const origin = 'https://api.elevenlabs.io';
const deliveryTags = new Set([
    '[curious]', '[excited]', '[sarcastic]', '[mischievously]', '[whispers]', '[shouts]',
    '[laughs]', '[sighs]', '[exhales]', '[clears throat]', '[crying]',
]);

function elevenSpeechBody({ modelId, language, text, instructions = '' }) {
    if (modelId !== 'eleven_v4') return { model_id: modelId, text };

    // The speech endpoint reads its text aloud. Only recognized, standalone audio tags belong there.
    const tags = [...new Set(instructions.split(/\r?\n/u).map((line) => line.trim().toLowerCase())
        .filter((line) => deliveryTags.has(line)))].slice(0, 3);
    return { model_id: modelId, text: [...tags, text].join(' '), language_code: language.split(/[-_]/u)[0].toLowerCase() };
}

function createElevenLabsProvider({ fetchResponse = globalThis.fetch, timeoutMs = 120_000 } = {}) {
    async function request(url, apiKey, body, readResponse, signal) {
        try {
            return await providerRequest(fetchResponse, url.href, {
                method: body ? 'POST' : 'GET',
                headers: { 'xi-api-key': apiKey, ...(body ? { 'Content-Type': 'application/json' } : {}) },
                body: body && JSON.stringify(body),
            }, timeoutMs, readResponse, signal);
        } catch (error) {
            if (error.code === 'ai-missing-permission') {
                throw new AiError(body ? 'ai-elevenlabs-speech-permission' : 'ai-elevenlabs-voices-permission');
            }
            throw error;
        }
    }

    return {
        async listVoices({ model, apiKey }) {
            const url = new URL('/v2/voices', origin);
            url.searchParams.set('page_size', '100');
            url.searchParams.set('include_total_count', 'false');
            const voices = new Map();
            const pages = new Set();
            while (true) {
                const data = await request(url, apiKey, null, (response) => response.json());
                if (!Array.isArray(data.voices)) throw new AiError('ai-provider-failed');
                for (const { voice_id: id, name, labels, category, fine_tuning: tuning } of data.voices) {
                    if (typeof id !== 'string' || typeof name !== 'string') continue;
                    const state = tuning?.state?.[model.id];
                    if (category === 'professional' && state && state !== 'fine_tuned') continue;
                    const gender = labels?.gender?.toLowerCase?.();
                    voices.set(id, { id, label: name, gender: gender === 'male' || gender === 'female' ? gender : 'other' });
                }
                if (!data.has_more) return [...voices.values()];
                const next = data.next_page_token;
                if (typeof next !== 'string' || !next || pages.has(next)) throw new AiError('ai-provider-failed');
                pages.add(next);
                url.searchParams.set('next_page_token', next);
            }
        },

        async synthesizeSpeech({ modelId, voice, language, text, instructions = '', apiKey, signal }) {
            const url = new URL(`/v1/text-to-speech/${encodeURIComponent(voice)}`, origin);
            url.searchParams.set('output_format', 'pcm_24000');
            const body = elevenSpeechBody({ modelId, language, text, instructions });
            const pcm = await request(url, apiKey, body, async (response) => {
                if (Number(response.headers.get('content-length')) > maxAudioBytes) throw new AiError('ai-output-too-large');
                return Buffer.from(await response.arrayBuffer());
            }, signal);
            return voiceWav(pcmToWav([pcm], pcm.length), modelId, voice);
        },
    };
}

module.exports = { createElevenLabsProvider, elevenSpeechBody };
