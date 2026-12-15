const assert = require('node:assert/strict');
const { test } = require('node:test');
const { setTimeout: sleep } = require('node:timers/promises');
const { createAiSettings } = require('../src/main/ai/ai-settings.cjs');
const { createAiService } = require('../src/main/ai/ai-service.cjs');
const { createLiveVoiceService } = require('../src/main/ai/live/live-service.cjs');
const { createLiveVoicePreview } = require('../src/main/ai/live/voice-preview.cjs');

const googleKey = process.env.SCREENFLOW_GOOGLE_TEST_KEY;
const openaiKey = process.env.SCREENFLOW_OPENAI_TEST_KEY;

test('live voice preview captures the selected Live voice without using a microphone', { skip: !openaiKey }, async () => {
    const settings = testSettings('openai', openaiKey);
    const preview = createLiveVoicePreview(createAiService(settings), createLiveVoiceService(settings));
    const result = await preview({
        modelId: 'gpt-live-1.1', voice: 'cedar', language: 'cs', text: 'Dobrý den. Takhle zní můj hlas v češtině.',
    });
    assert.equal(result.voice, 'cedar');
    assert.ok(result.durationSeconds > .4 && result.durationSeconds < 15);
});

function testSettings(provider, key) {
    let record;
    const saved = createAiSettings({ read: () => record, write: (_name, update) => { record = update; } }, {
        isEncryptionAvailable: () => true,
        encryptString: (value) => Buffer.from(value),
        decryptString: (value) => value.toString(),
    });
    saved.save({ preferences: saved.read(), keyChanges: { [provider]: key } });
    return saved;
}

test('live Gemini API corrects and translates Czech and produces WAV with both TTS models', { skip: !googleKey }, async () => {
    const service = createAiService(testSettings('google', googleKey));
    const modelId = 'gemini-4-hydrogen';
    const sourceLanguage = 'cs';
    const corrected = await service.correctText({ modelId, text: 'Dobre rano.', sourceLanguage });
    assert.ok(/dobré ráno/iu.test(corrected.text), 'Unexpected proofreading result');
    const translated = await service.translateText({ modelId, text: 'Dobré ráno.', sourceLanguage, targetLanguage: 'en' });
    assert.ok(/good morning/iu.test(translated.text), 'Unexpected translation result');
    for (const speech of ['gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts']) {
        const audio = await service.synthesizeSpeech({ modelId: speech, voice: 'Kore', text: 'Dobré ráno.', language: 'cs' });
        assert.ok(audio.durationSeconds > 0 && audio.contentType === 'audio/wav');
    }
});

test('live OpenAI APIs return text, synthesize WAV and exchange live audio and transcripts', { skip: !openaiKey }, async () => {
    const settings = testSettings('openai', openaiKey);
    const service = createAiService(settings);
    const corrected = await service.correctText({ text: 'Dobre rano.', sourceLanguage: 'cs' });
    assert.ok(/dobré ráno/iu.test(corrected.text), 'Unexpected proofreading result');
    const audio = await service.synthesizeSpeech({ text: 'Please say hello.', language: 'en', voice: 'marin' });
    assert.ok(audio.durationSeconds > 0 && audio.contentType === 'audio/wav');
    const samples = audio.bytes.subarray(44);
    const signal = AbortSignal.timeout(25_000);
    const session = await createLiveVoiceService(settings).open({ instructions: 'Give a very brief reply in English.', signal });
    const speakers = new Set();
    let received = 0;
    const listening = Promise.all([
        (async () => { for await (const chunk of session.audio) received += chunk.length; })(),
        (async () => { for await (const part of session.transcript) if (part.text.trim()) speakers.add(part.speaker); })(),
    ]);
    void listening.catch(() => {});
    try {
        for (let at = 0; at < samples.length; at += 4800) {
            await session.sendAudio(samples.subarray(at, at + 4800));
            await sleep(100, undefined, { signal });
        }
        for (let gap = 0; gap < 10; gap++) {
            await session.sendAudio(new Uint8Array(4800));
            await sleep(100, undefined, { signal });
        }
        while (!received || speakers.size < 2) await sleep(150, undefined, { signal });
        await session.close();
        await listening;
        assert.ok(speakers.has('user') && speakers.has('assistant'));
    } finally {
        session.cancel();
    }
});
