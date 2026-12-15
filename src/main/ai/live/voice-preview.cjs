const { setTimeout: sleep } = require('node:timers/promises');
const { AiError } = require('../ai-errors.cjs');
const { pcmToWav, voiceWav, sampleRate } = require('../wav-audio.cjs');

const prompt = {
    cs: 'Prosím, krátce mě pozdrav česky.',
    en: 'Please say a short hello in English.',
};
const chunkBytes = sampleRate * 2 / 10;
const promptModelId = 'gpt-realtime-2.1-mini';

function createLiveVoicePreview(speech, live) {
    const prompts = new Map();
    function promptAudio(language, onModel) {
        const cached = prompts.get(language);
        if (cached instanceof Uint8Array) return cached;
        onModel?.({ modelId: promptModelId });
        if (!prompts.has(language)) {
            const request = speech.synthesizeSpeech({
                modelId: promptModelId, voice: 'marin', text: prompt[language], language,
            }).then(({ bytes }) => {
                const samples = bytes.subarray(44);
                prompts.set(language, samples);
                return samples;
            }).catch((error) => {
                prompts.delete(language);
                throw error;
            });
            prompts.set(language, request);
        }
        return prompts.get(language);
    }

    return async function preview({ modelId, voice, language, text }, onModel) {
        const samples = await promptAudio(language, onModel);
        const signal = AbortSignal.timeout(20_000);
        onModel?.({ modelId });
        const session = await live.open({ modelId, voice, signal,
            instructions: `For this voice sample, reply with only this brief line in the requested language: ${JSON.stringify(text)}`,
        });
        const chunks = [];
        let bytes = 0;
        let lastAudio = 0;
        let failure;
        const output = (async () => {
            for await (const chunk of session.audio) {
                chunks.push(chunk);
                bytes += chunk.byteLength;
                lastAudio = Date.now();
            }
        })().catch((error) => { failure = error; });
        try {
            // The preview only needs audio. Discard the independent transcript stream.
            await session.transcript.cancel();
            for (let offset = 0; offset < samples.length; offset += chunkBytes) {
                await session.sendAudio(samples.subarray(offset, offset + chunkBytes));
                await sleep(100, undefined, { signal });
            }
            const silence = new Uint8Array(chunkBytes);
            for (let packet = 0; packet < 10; packet++) {
                await session.sendAudio(silence);
                await sleep(100, undefined, { signal });
            }
            while (!failure && bytes < sampleRate * 2 * 10 && (!bytes || Date.now() - lastAudio < 950)) {
                await sleep(100, undefined, { signal });
            }
            if (failure) throw failure;
            await session.close();
            await output;
            if (failure) throw failure;
            return voiceWav(pcmToWav(chunks, bytes), modelId, voice);
        } catch (error) {
            if (signal.aborted) throw new AiError('ai-timeout');
            throw error;
        } finally {
            session.cancel();
        }
    };
}

module.exports = { createLiveVoicePreview };
