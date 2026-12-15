const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { createAiSettings } = require('../src/main/ai/ai-settings.cjs');
const { createAiService } = require('../src/main/ai/ai-service.cjs');
const { createGoogleProvider } = require('../src/main/ai/google.cjs');
const { createElevenLabsProvider } = require('../src/main/ai/elevenlabs.cjs');
const { createVoicePreviewCache, previewTtlMs } = require('../src/main/ai/voice-preview-cache.cjs');
const { createVoicePreview } = require('../src/main/ai/voice-preview.cjs');
const { createLiveVoicePreview } = require('../src/main/ai/live/voice-preview.cjs');
const { pcmToWav, voiceWav } = require('../src/main/ai/wav-audio.cjs');

const googleText = 'gemini-4-hydrogen';
const googleSpeech = 'gemini-3.8-flash-tts';
const googleLite = 'gemini-3.8-flash-lite-tts';
const openaiSpeech = 'gpt-realtime-2.1-mini';
const elevenSpeech = 'eleven_v4';
const elevenStable = 'eleven_multilingual_v2';
const pcm = Buffer.from([1, 0, 2, 0]);
const wav = pcmToWav([pcm], pcm.length);

function preferences(initial = {}) {
    let record = initial;
    return createAiSettings({ read: () => record, write: (_key, value) => record = value }, {
        isEncryptionAvailable: () => true,
        encryptString: (key) => Buffer.from(key).reverse(),
        decryptString: (key) => key.reverse().toString(),
    });
}

test('migrates the old OpenAI voice and remembers separate voice and key choices', () => {
    const settings = preferences({ preferences: { speechVoice: 'cedar' } });
    const first = settings.read();
    assert.equal(first.speechVoicesByModel[openaiSpeech].id, 'cedar');
    first.speechModelId = googleSpeech;
    first.speechVoicesByModel[googleSpeech] = { id: 'Charon' };
    first.speechVoicesByModel[googleLite] = { id: 'Zephyr' };
    first.speechVoicesByModel[elevenSpeech] = { id: 'voice-1', label: 'Test voice' };
    settings.save({ preferences: first, keyChanges: { openai: 'first', google: 'second', elevenlabs: 'third' } });
    settings.save({ preferences: { ...settings.read(), speechModelId: googleLite } });
    const next = settings.read();
    assert.equal(next.speechVoicesByModel[googleSpeech].id, 'Charon');
    assert.equal(next.speechVoicesByModel[googleLite].id, 'Zephyr');
    assert.equal(next.speechVoicesByModel[elevenSpeech].label, 'Test voice');
    assert.deepEqual(next.hasKeyByProvider, { openai: true, google: true, elevenlabs: true });
    assert.deepEqual(['openai', 'google', 'elevenlabs'].map(settings.getKey), ['first', 'second', 'third']);
});

test('Google uses the saved provider key, reasoning, a clean final text result and both speech models', async () => {
    const settings = preferences();
    const state = settings.read();
    state.textModelId = googleText;
    state.reasoningByModel[googleText] = 'medium';
    state.speechVoicesByModel[googleLite] = { id: 'Charon' };
    settings.save({ preferences: state, keyChanges: { google: 'google-test' } });
    const requests = [];
    const provider = createGoogleProvider({ fetchResponse: async (url, options) => {
        assert.match(url, /^https:\/\/generativelanguage\.googleapis\.com\/v1beta\/interactions$/u);
        assert.equal(options.headers['x-goog-api-key'], 'google-test');
        const body = JSON.parse(options.body);
        requests.push(body);
        const block = body.model === googleText
            ? { type: 'text', text: 'Good morning.' }
            : { type: 'audio', data: wav.toString('base64') };
        return Response.json({ status: 'completed', steps: [
            { type: 'thought', content: [{ type: 'text', text: 'Internal' }] },
            { type: 'model_output', content: [block] },
        ] });
    } });
    const service = createAiService(settings, { google: provider });
    assert.ok((await service.listVoices({ modelId: googleSpeech })).some((voice) => voice.id === 'Kore' && voice.gender === 'female'));
    assert.equal((await service.translateText({ text: 'Dobré ráno', sourceLanguage: 'cs', targetLanguage: 'en' })).text, 'Good morning.');
    assert.equal(requests[0].generation_config.thinking_level, 'medium');
    assert.equal(requests[0].store, false);
    assert.deepEqual(JSON.parse(requests[0].input), { text: 'Dobré ráno', sourceLanguage: 'cs', targetLanguage: 'en' });
    for (const [modelId, voice] of [[googleSpeech, 'Kore'], [googleLite, 'Charon']]) {
        const result = await service.synthesizeSpeech({ modelId, text: 'Dobré ráno.', language: 'cs', instructions: 'Warm.' });
        assert.equal(result.voice, voice);
        assert.equal(result.durationSeconds, 2 / 24000);
        const request = requests.at(-1);
        assert.equal(request.generation_config.speech_config[0].voice, voice);
        assert.match(request.input[0].content[0].annotations[0].style, /Warm/u);
    }
});

test('ElevenLabs lists compatible account voices and synthesizes with both models', async () => {
    const requests = [];
    const adapter = createElevenLabsProvider({ fetchResponse: async (url, options) => {
        const endpoint = new URL(url);
        requests.push({ endpoint, options });
        assert.equal(endpoint.origin, 'https://api.elevenlabs.io');
        assert.equal(options.headers['xi-api-key'], 'eleven-test');
        if (endpoint.pathname !== '/v2/voices') return new Response(pcm);
        return endpoint.searchParams.has('next_page_token')
            ? Response.json({ voices: [{ voice_id: 'two', name: 'Two' },
                { voice_id: 'trained', name: 'Trained', category: 'professional',
                    fine_tuning: { state: { [elevenSpeech]: 'queued', [elevenStable]: 'fine_tuned' } } }], has_more: false })
            : Response.json({ voices: [{ voice_id: 'one', name: 'One', labels: { gender: 'Female' } }],
                has_more: true, next_page_token: 'page-two' });
    } });
    const settings = preferences();
    const state = settings.read();
    state.speechVoicesByModel[elevenSpeech] = { id: 'one', label: 'One' };
    settings.save({ preferences: state, keyChanges: { elevenlabs: 'eleven-test' } });
    const service = createAiService(settings, { elevenlabs: adapter });
    assert.deepEqual(await service.listVoices({ modelId: elevenSpeech }), [
        { id: 'one', label: 'One', gender: 'female' }, { id: 'two', label: 'Two', gender: 'other' },
    ]);
    assert.equal(requests[1].endpoint.searchParams.get('next_page_token'), 'page-two');
    assert.deepEqual((await service.synthesizeSpeech({
        modelId: elevenSpeech, text: 'Dobrý den.', language: 'cs-CZ',
        instructions: '# Teaching notes\nRead the Czech script exactly.\n[curious]\n[curious]\n[shouts](https://example.com)',
    })).bytes, Uint8Array.from(wav));
    assert.equal(requests[2].endpoint.pathname, '/v1/text-to-speech/one');
    assert.equal(requests[2].endpoint.searchParams.get('output_format'), 'pcm_24000');
    assert.deepEqual(JSON.parse(requests[2].options.body), {
        model_id: elevenSpeech, language_code: 'cs', text: '[curious] Dobrý den.',
    });
    await service.synthesizeSpeech({ modelId: elevenStable, voice: 'two', text: 'Dobrý den.', language: 'cs', instructions: '[curious]' });
    assert.equal(requests[3].endpoint.pathname, '/v1/text-to-speech/two');
    assert.deepEqual(JSON.parse(requests[3].options.body), { model_id: elevenStable, text: 'Dobrý den.' });
    await service.synthesizeSpeech({ modelId: elevenSpeech, voice: 'one', text: '早上好。', language: 'zh',
        instructions: 'Read only the script. '.repeat(60) });
    assert.deepEqual(JSON.parse(requests[4].options.body), { model_id: elevenSpeech, language_code: 'zh', text: '早上好。' });
    await assert.rejects(service.synthesizeSpeech({ modelId: elevenStable, text: 'Hello', language: 'en' }), { code: 'ai-voice-required' });
    assert.ok((await service.listVoices({ modelId: elevenStable })).some(({ id }) => id === 'trained'));
});

test('ElevenLabs distinguishes missing voice permissions from missing synthesis permissions and invalid keys', async () => {
    const adapter = createElevenLabsProvider({ fetchResponse: async (_url, { headers }) => Response.json({
        detail: { code: 'unauthorized', type: 'authentication_error',
            status: headers['xi-api-key'] === 'expired' ? 'invalid_api_key' : 'missing_permissions' },
    }, { status: 401 }) });
    await assert.rejects(adapter.listVoices({ model: { id: elevenSpeech }, apiKey: 'restricted' }),
        { code: 'ai-elevenlabs-voices-permission' });
    await assert.rejects(adapter.synthesizeSpeech({ modelId: elevenSpeech, apiKey: 'restricted',
        voice: 'one', language: 'cs', text: 'Dobrý den.' }), { code: 'ai-elevenlabs-speech-permission' });
    await assert.rejects(adapter.listVoices({ model: { id: elevenSpeech }, apiKey: 'expired' }), { code: 'ai-authentication' });
});

test('live preview reports the temporary prompt model only when the spoken prompt needs synthesis', async () => {
    const preview = createLiveVoicePreview({ synthesizeSpeech: async () => voiceWav(wav, openaiSpeech, 'marin') },
        { open: async () => { throw new Error('test session stopped'); } });
    const modelId = 'gpt-live-1.1';
    const progress = [];
    const run = () => preview({ modelId, language: 'cs', voice: 'marin', text: 'Ahoj' }, (step) => progress.push(step));
    await assert.rejects(run(), /test session stopped/);
    await assert.rejects(run(), /test session stopped/);
    assert.deepEqual(progress, [{ modelId: openaiSpeech }, { modelId }, { modelId }]);
});

test('preview files survive restart, isolate each model, voice and locale, and expire after a day', async (t) => {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'screenflow-voice-preview-'));
    t.after(() => fs.rm(directory, { recursive: true, force: true }));
    const requests = [];
    const service = { async synthesizeSpeech(request, _signal, report) {
        report({ modelId: request.modelId });
        requests.push(request);
        return voiceWav(wav, request.modelId, request.voice);
    } };
    const cache = createVoicePreviewCache(directory);
    const preview = createVoicePreview(service, cache);
    const input = { modelId: googleSpeech, voice: 'Kore', language: 'cs' };
    const progress = [];
    await Promise.all([preview(input, (step) => progress.push(step)), preview(input, (step) => progress.push(step))]);
    assert.deepEqual(progress, [{ modelId: googleSpeech }, { modelId: googleSpeech }]);
    assert.equal(requests.length, 1);
    assert.match(requests[0].text, /češtině/u);
    const next = createVoicePreview(service, createVoicePreviewCache(directory));
    await next(input, () => assert.fail('cached audio must not report a running model'));
    assert.equal(requests.length, 1);
    await next({ ...input, modelId: googleLite });
    await next({ ...input, voice: 'Charon' });
    await next({ ...input, language: 'en' });
    assert.equal((await fs.readdir(directory)).length, 4);
    assert.match(requests[3].text, /English/u);
    await assert.rejects(preview({ ...input, language: '../cs' }), { code: 'ai-invalid-input' });
    const expired = new Date(Date.now() - previewTtlMs - 500);
    await Promise.all((await fs.readdir(directory)).map((file) => fs.utimes(path.join(directory, file), expired, expired)));
    await next(input);
    assert.equal(requests.length, 5);
    await cache.prune();
    assert.equal((await fs.readdir(directory)).length, 1);
});
