const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { pathToFileURL } = require('node:url');
const { createSettings } = require('../src/main/settings.cjs');
const { createAiSettings } = require('../src/main/ai/ai-settings.cjs');
const { createAiService, createOpenAiProvider } = require('../src/main/ai/ai-service.cjs');
const { createLiveVoiceService } = require('../src/main/ai/live/live-service.cjs');
const { registerAi } = require('../src/main/ai/ipc.cjs');

const astra = 'gpt-6.3-astra';
const sol = 'gpt-6.2-sol';
const luna = 'gpt-6-luna';
const realtime = 'gpt-realtime-2.1-mini';
const live = 'gpt-live-1.1';

function fixture(t) {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'screenflow-ai-test-'));
    t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
    const storage = createSettings(directory);
    // Test double for native encryption. Keep the created token distinct from the original key.
    const secrets = new Map();
    const safeStorage = {
        isEncryptionAvailable: () => true,
        encryptString(key) {
            const token = `ciphertext-${secrets.size}`;
            secrets.set(token, key);
            return Buffer.from(token);
        },
        decryptString: (token) => secrets.get(token.toString()),
    };
    const settings = createAiSettings(storage, safeStorage);
    return { directory, storage, safeStorage, settings };
}

test('model preferences and the shared encrypted provider key survive reopening without exposing key material', (t) => {
    const { directory, storage, safeStorage, settings } = fixture(t);
    const preferences = settings.read();
    assert.equal(preferences.textModelId, sol);
    preferences.textModelId = luna;
    preferences.reasoningByModel[luna] = 'none';
    preferences.reasoningByModel[sol] = 'high';
    preferences.reasoningByModel[astra] = 'none';
    preferences.speechVoicesByModel[realtime] = { id: 'cedar', label: 'cedar' };
    preferences.liveVoice = 'willow';
    preferences.audio.outputVolume = 0.35;

    settings.save({ preferences, keyChanges: { openai: 'fixture-openai' } });
    const onDisk = fs.readFileSync(path.join(directory, 'ai-and-audio.json'), 'utf8');
    assert.doesNotMatch(onDisk, /fixture-openai/u);

    const reopened = createAiSettings(storage, safeStorage);
    const state = reopened.read();
    assert.equal(state.textModelId, luna);
    assert.equal(state.reasoningByModel[luna], 'none');
    assert.equal(state.reasoningByModel[sol], 'high');
    assert.equal(state.reasoningByModel[astra], 'low');
    assert.equal(state.speechVoicesByModel[realtime].id, 'cedar');
    assert.equal(state.liveVoice, 'willow');
    assert.equal(state.audio.outputVolume, 0.35);
    assert.deepEqual(state.hasKeyByProvider, { openai: true, google: false, elevenlabs: false });
    assert.doesNotMatch(JSON.stringify(state), /fixture-|providerKeys/u);
    assert.equal(reopened.getKey('openai'), 'fixture-openai');
    reopened.save({ preferences: { ...state, textModelId: astra } });
    assert.equal(reopened.getKey('openai'), 'fixture-openai');
    reopened.save({ preferences: state, keyChanges: { openai: null } });
    assert.equal(reopened.read().hasKeyByProvider.openai, false);
    assert.throws(() => reopened.getKey('openai'), { code: 'ai-key-missing' });
});

test('adopts the old selected model key and removes the fallback when the shared key is deleted', (t) => {
    const { storage, safeStorage, settings } = fixture(t);
    const encrypt = (key) => safeStorage.encryptString(key).toString('base64');
    storage.write('ai-and-audio', {
        preferences: { textModelId: luna },
        encryptedKeys: { [luna]: encrypt('fixture-selected'), [realtime]: encrypt('fixture-speech') },
    });
    assert.equal(settings.read().hasKeyByProvider.openai, true);
    assert.equal(settings.getKey('openai'), 'fixture-selected');
    const selected = settings.read();
    settings.save({ preferences: selected, keyChanges: { openai: null } });
    assert.equal(storage.read('ai-and-audio').encryptedKeys, undefined);
    assert.equal(settings.read().hasKeyByProvider.openai, false);

    storage.write('ai-and-audio', { preferences: {}, encryptedKeys: { [realtime]: encrypt('fixture-speech') } });
    assert.equal(settings.getKey('openai'), 'fixture-speech');
});

test('credential storage refuses an unavailable or plaintext backend without partially saving the settings', (t) => {
    const { safeStorage, settings, storage } = fixture(t);
    const preferences = settings.read();
    safeStorage.isEncryptionAvailable = () => false;
    assert.throws(() => settings.save({ preferences, keyChanges: { openai: 'fixture' } }), { code: 'ai-key-store-unavailable' });
    assert.equal(storage.read('ai-and-audio'), undefined);
    safeStorage.isEncryptionAvailable = () => true;
    safeStorage.getSelectedStorageBackend = () => 'basic_text';
    assert.throws(() => settings.save({ preferences, keyChanges: { openai: 'fixture' } }), { code: 'ai-key-store-unavailable' });
    assert.equal(storage.read('ai-and-audio'), undefined);
    settings.save({ preferences, keyChanges: {} });
    assert.equal(settings.read().hasKeyByProvider.openai, false);
});

test('proofreading and translation use their selected model and effort with the same provider key', async (t) => {
    const { settings } = fixture(t);
    const preferences = settings.read();
    preferences.reasoningByModel[sol] = 'high';
    settings.save({ preferences, keyChanges: { openai: 'fixture-shared' } });
    const requests = [];
    const ai = createAiService(settings, { openai: createOpenAiProvider({
        fetchResponse: async (url, options) => {
            requests.push({ url, options, body: JSON.parse(options.body) });
            return {
                ok: true,
                json: async () => ({ status: 'completed', output: [
                    { type: 'reasoning' },
                    { type: 'message', content: [{ type: 'output_text', text: 'Result' }] },
                ] }),
            };
        },
    }) });

    const progress = [];
    const report = (selection) => {
        assert.equal(progress.length, requests.length);
        progress.push(selection);
    };
    assert.deepEqual(await ai.correctText({ text: 'Výsledek', sourceLanguage: 'cs' }, report), { text: 'Result', modelId: sol });
    assert.deepEqual(await ai.translateText({ modelId: luna, text: 'Výsledek', sourceLanguage: 'cs', targetLanguage: 'en' }, report),
        { text: 'Result', modelId: luna });
    assert.deepEqual(progress, [{ modelId: sol, effort: 'high' }, { modelId: luna, effort: 'none' }]);
    assert.equal(requests[0].url, 'https://api.openai.com/v1/responses');
    assert.equal(requests[0].options.headers.Authorization, 'Bearer fixture-shared');
    assert.equal(requests[0].body.store, false);
    assert.equal(requests[0].body.reasoning.effort, 'high');
    assert.equal(requests[1].options.headers.Authorization, 'Bearer fixture-shared');
    assert.equal(requests[1].body.reasoning.effort, 'none');
    assert.deepEqual(JSON.parse(requests[1].body.input), { text: 'Výsledek', sourceLanguage: 'cs', targetLanguage: 'en' });
    await assert.rejects(ai.correctText({ text: 'Text', sourceLanguage: 'cs', effort: 'none' }), { code: 'ai-invalid-input' });
    settings.save({ preferences, keyChanges: { openai: null } });
    await assert.rejects(ai.correctText({ text: 'Text', sourceLanguage: 'cs', modelId: astra }), { code: 'ai-key-missing' });
    assert.equal(requests.length, 2);
});

test('AI service can substitute another implementation with the same provider contract', async (t) => {
    const { settings } = fixture(t);
    const preferences = settings.read();
    settings.save({ preferences, keyChanges: { openai: 'fixture-shared' } });
    const ai = createAiService(settings, { openai: {
        editText: ({ operation }) => ({ text: operation }),
        listVoices: () => [{ id: 'alternate' }],
    } });
    assert.deepEqual(await ai.correctText({ text: 'Text', sourceLanguage: 'cs' }), { text: 'correct' });
    assert.deepEqual(await ai.listVoices(), [{ id: 'alternate' }]);
    await assert.rejects(ai.synthesizeSpeech({ text: 'Text', language: 'cs' }), { code: 'ai-model-unavailable' });
});

test('proofreading and translation restore bracketed instructions verbatim', async (t) => {
    const { settings } = fixture(t);
    settings.save({ preferences: settings.read(), keyChanges: { openai: 'fixture-shared' } });
    const ai = createAiService(settings, { openai: {
        editText({ operation, text, modelId }) {
            assert.equal(text, '[SCREENFLOW_TAG_1]\nDobre [SCREENFLOW_TAG_2] rano. [SCREENFLOW_TAG_3][SCREENFLOW_TAG_4]');
            const speech = operation === 'correct' ? 'Dobré [SCREENFLOW_TAG_2] ráno.' : 'Good [SCREENFLOW_TAG_2] morning.';
            return { text: `[SCREENFLOW_TAG_1]\n${speech} [SCREENFLOW_TAG_3][SCREENFLOW_TAG_4]`, modelId };
        },
    } });
    const request = { text: '[ deep [quiet] ]\nDobre [pauza\n ] rano. [dech][dech]', sourceLanguage: 'cs' };
    assert.deepEqual(await ai.correctText(request),
        { text: '[ deep [quiet] ]\nDobré [pauza\n ] ráno. [dech][dech]', modelId: sol });
    assert.deepEqual(await ai.translateText({ ...request, targetLanguage: 'en' }),
        { text: '[ deep [quiet] ]\nGood [pauza\n ] morning. [dech][dech]', modelId: sol });
});

test('text editing discards missing, changed, duplicated, reordered, and added bracketed instructions', async (t) => {
    const { settings } = fixture(t);
    settings.save({ preferences: settings.read(), keyChanges: { openai: 'fixture-shared' } });
    const outputs = [
        'Result [SCREENFLOW_TAG_2]',
        '[SCREENFLOW_TAG_1] Result [screenflow_tag_2]',
        '[SCREENFLOW_TAG_1] Result [SCREENFLOW_TAG_1]',
        '[SCREENFLOW_TAG_2] Result [SCREENFLOW_TAG_1]',
        '[SCREENFLOW_TAG_1] Result [SCREENFLOW_TAG_2] [added]',
    ];
    const ai = createAiService(settings, { openai: { editText: () => ({ text: outputs.shift() }) } });
    const request = { text: '[deep voice] Výsledek [pause]', sourceLanguage: 'cs', targetLanguage: 'en' };
    while (outputs.length) {
        await assert.rejects(ai.translateText(request), { code: 'ai-bracketed-instructions-changed' });
    }

    const text = ' [deep voice]\n [] [pause] ';
    assert.deepEqual(await ai.translateText({ ...request, text }), { text, modelId: sol });
});

test('voice catalog needs no key and synthesis converts Realtime PCM chunks to a WAV with duration', async (t) => {
    const { settings } = fixture(t);
    const socket = new EventEmitter();
    const sent = [];
    let closed = false;
    socket.send = (value) => sent.push(JSON.parse(value));
    socket.close = () => { closed = true; };
    const ai = createAiService(settings, { openai: createOpenAiProvider({
        createSocket(url, options) {
            assert.equal(url, `wss://api.openai.com/v1/realtime?model=${realtime}`);
            assert.equal(options.headers.Authorization, 'Bearer fixture-speech');
            return socket;
        },
    }) });
    assert.ok((await ai.listVoices()).some(({ id }) => id === 'marin'));
    settings.save({ preferences: settings.read(), keyChanges: { openai: 'fixture-speech' } });
    const result = ai.synthesizeSpeech({ text: 'Ahoj.', language: 'cs', instructions: 'Warm, energetic, and slow.' });
    const receive = (type, fields) => socket.emit('message', JSON.stringify({ type, ...fields }));
    receive('session.created');
    assert.equal(sent[0].type, 'session.update');
    assert.equal(sent[0].session.audio.output.format.rate, 24000);
    assert.match(sent[0].session.instructions, /Warm, energetic, and slow/u);
    receive('session.updated');
    assert.equal(sent[1].item.content[0].text, 'Ahoj.');
    assert.equal(sent[2].type, 'response.create');
    receive('response.output_audio.delta', { delta: Buffer.from([1, 0, 2, 0]).toString('base64') });
    receive('response.done', { response: { status: 'completed' } });
    const audio = await result;
    assert.equal(audio.contentType, 'audio/wav');
    assert.equal(audio.durationSeconds, 2 / 24000);
    assert.equal(closed, true);
    const wav = Buffer.from(audio.bytes);
    assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
    assert.equal(wav.readUInt32LE(24), 24000);
    assert.equal(wav.readUInt32LE(40), 4);
    assert.deepEqual([...wav.subarray(44)], [1, 0, 2, 0]);
});

test('the configured live voice service uses the same provider key and the chosen live voice', async (t) => {
    const { settings } = fixture(t);
    settings.save({ preferences: { ...settings.read(), liveVoice: 'cedar' }, keyChanges: { openai: 'fixture-shared' } });
    const voice = createLiveVoiceService(settings, { openai: { modelId: live, open: (options) => options } });
    const signal = new AbortController().signal;
    assert.deepEqual(await voice.open({ instructions: 'Be brief.', signal }), {
        apiKey: 'fixture-shared', voice: 'cedar', instructions: 'Be brief.', signal,
    });
});
test('the AI bridge rejects other documents and returns only safe error codes for provider failures', async (t) => {
    const { storage, safeStorage } = fixture(t);
    const handlers = new Map();
    const entrypoint = path.join(os.tmpdir(), 'Kk Screenflow', 'index.html');
    const mainFrame = { senderFrame: { url: `${pathToFileURL(entrypoint).href}?language=cs` } };
    registerAi({ handle: (...arguments_) => handlers.set(...arguments_) }, storage, safeStorage,
        (event) => event.isTop, entrypoint);
    const read = handlers.get('kk:ai:settings-read');
    assert.deepEqual(await read(mainFrame), { error: 'ai-invalid-input' });
    assert.deepEqual(await read({ isTop: true, senderFrame: { url: 'https://example.test/' } }), { error: 'ai-invalid-input' });
    assert.equal((await read({ ...mainFrame, isTop: true })).value.textModelId, sol);
    assert.deepEqual(await handlers.get('kk:ai:correct')({ ...mainFrame, isTop: true }, { text: 'Text', sourceLanguage: 'cs' }),
        { error: 'ai-key-missing' });
});
