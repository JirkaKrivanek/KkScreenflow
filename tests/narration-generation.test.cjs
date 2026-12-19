const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { randomUUID } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');
const { test } = require('node:test');
const { createProject } = require('../src/main/projects/projects.cjs');
const { cloneVersion } = require('../src/main/projects/versions.cjs');
const { editProject, readEditor } = require('../src/main/projects/edit-history.cjs');
const { createNarrationGeneration } = require('../src/main/projects/narration-generation.cjs');
const { openAudioStore } = require('../src/main/projects/narration-audio-store.cjs');
const { fingerprint } = require('../src/main/projects/narration-text.cjs');
const { pcmToWav, voiceWav } = require('../src/main/ai/wav-audio.cjs');
const { AiError } = require('../src/main/ai/ai-errors.cjs');

const voice = { modelId: 'gemini-3.8-flash-tts', voiceId: 'Kore', label: 'Kore', modelLabel: 'Gemini Flash' };
const template = { id: randomUUID(), name: 'Teaching', body: 'Speak clearly.' };
const clip = { poolId: 'pool', id: 'clip', name: 'Recording.mov' };

async function fixture(t) {
    const parent = await fs.mkdtemp(join(tmpdir(), 'screenflow-narration-'));
    t.after(() => fs.rm(parent, { recursive: true, force: true }));
    const project = await createProject(parent, 'Example', 'First');
    const location = { directory: project.directory, versionId: 'v1' };
    const edit = (action, data) => editProject(location.directory, project.id, location.versionId, action, data);
    const commit = (kind, change) => edit('commit', { kind, ...change });
    const read = () => readEditor(location.directory, project.id, location.versionId);
    const event = { type: 'voiceover', id: randomUUID(), text: 'Open the score.', frame: 12, instructionId: template.id,
        voice: { modelId: voice.modelId, voiceId: voice.voiceId } };
    await commit('source', { expected: null, source: clip });
    await commit('voices', { expected: [], voices: [voice] });
    await commit('glossary', { expected: '', glossary: 'Score means sheet music.' });
    await commit('events', { changes: [{ id: event.id, expected: null, event }] });
    const getEvent = async () => (await read()).events[0];
    const translate = async () => commit('narration-texts', {
        primary: 'en', changes: [{ expected: await getEvent(), text: 'Open the score.',
            translations: [{ language: 'cs', text: 'Otevři partituru.', sourceText: 'Open the score.' }] }],
    });
    const changeEvent = async (update) => {
        const expected = await getEvent();
        return commit('events', { changes: [{ id: event.id, expected, event: { ...expected, ...update } }] });
    };
    return { project, event, location, edit, commit, read, translate, changeEvent };
}

async function finished(generation, project, start) {
    for (let attempt = 0; attempt < 120; attempt++) {
        const progress = generation.progress(project.id, start.progress.runId);
        if (progress.state !== 'running') return progress;
        await delay(5);
    }
    assert.fail('The narration job did not finish.');
}

function wav(input) {
    const pcm = Buffer.alloc(2400, input.language === 'cs' ? 8 : 10);
    return voiceWav(pcmToWav([pcm], pcm.length), input.modelId, input.voice);
}

test('project generation validates translations, replaces only changed recordings and preserves the previous WAV on failure', async (t) => {
    const { project, event, location, translate, changeEvent, commit } = await fixture(t);
    const requests = [];
    let fail = false;
    const generation = createNarrationGeneration({
        read: () => ({ voiceInstructions: [template], hasKeyByProvider: { google: true } }),
        service: { synthesizeSpeech: async (input) => {
            requests.push(input);
            if (fail) throw new AiError('ai-provider-failed');
            return wav(input);
        } },
    });

    assert.equal((await generation.start(location, project.id, 'all')).issues[0].code, 'voiceover-text-missing');
    assert.equal(requests.length, 0);
    await translate();
    const first = await generation.start(location, project.id, 'changed');
    assert.equal((await finished(generation, project, first)).succeeded, 2);
    assert.deepEqual(requests.map(({ language, text }) => [language, text]), [['en', 'Open the score.'], ['cs', 'Otevři partituru.']]);
    assert.match(requests[0].instructions, /Score means sheet music./u);
    assert.match(requests[0].instructions, /Speak clearly./u);
    const audio = (language) => generation.audio(location, event.id, language);
    const original = await audio('en');

    await changeEvent({ frame: 20 });
    assert.equal((await generation.plan(location)).changed, 0);
    await changeEvent({ text: 'Close the score.' });
    assert.equal((await generation.start(location, project.id, 'all')).issues[0].code, 'voiceover-translation-stale');
    assert.equal(requests.length, 2);
    await translate();
    assert.equal((await generation.plan(location)).changed, 0);
    await commit('glossary', { expected: 'Score means sheet music.', glossary: 'Score means a full score.' });
    assert.equal((await generation.plan(location)).changed, 2);

    fail = true;
    const bad = await generation.start(location, project.id, 'single', { id: event.id, language: 'en' });
    assert.equal((await finished(generation, project, bad)).errors[0].code, 'ai-provider-failed');
    assert.deepEqual(await audio('en'), original);
    fail = false;
    await finished(generation, project, await generation.start(location, project.id, 'all'));
    assert.equal((await generation.plan(location)).changed, 0);
    const files = await fs.readdir(join(location.directory, 'v1', 'voiceover-audio'));
    assert.equal(files.filter((file) => file.endsWith('.wav')).length, 2);
    const clone = await cloneVersion(location.directory, 'v1', 'New version');
    assert.equal((await generation.plan({ ...location, versionId: clone.id })).changed, 0);
});

test('batch progress identifies the actual model for each voiceover and clears it on completion', async (t) => {
    const { project, location, commit, event, translate } = await fixture(t);
    await translate();
    const other = { ...voice, modelId: 'gemini-3.8-flash-lite-tts', modelLabel: 'Gemini Flash-Lite' };
    await commit('voices', { expected: [voice], voices: [voice, other] });
    const second = { ...event, id: randomUUID(), frame: 24, voice: { ...event.voice, modelId: other.modelId } };
    await commit('events', { changes: [{ id: second.id, expected: null, event: second }] });
    await commit('narration-texts', { primary: 'en', changes: [{ expected: second, text: second.text,
        translations: [{ language: 'cs', text: 'Otevři partituru.', sourceText: second.text }] }] });
    const seen = [];
    const generation = createNarrationGeneration({
        read: () => ({ voiceInstructions: [template], hasKeyByProvider: { google: true } }),
        service: { synthesizeSpeech: async (input) => {
            await delay(0);
            seen.push(start.progress.current.modelId);
            return wav(input);
        } },
    });
    const start = await generation.start(location, project.id, 'all');
    const result = await finished(generation, project, start);
    assert.equal(result.succeeded, 4);
    assert.deepEqual(seen, [voice.modelId, voice.modelId, other.modelId, other.modelId]);
    assert.equal(result.current, null);
});

test('abort keeps completed voiceovers and resumes only the unfinished part of the batch', async (t) => {
    const { project, location, translate } = await fixture(t);
    await translate();
    let wait = true;
    let entered;
    const reachedSecond = new Promise((resolve) => entered = resolve);
    const generation = createNarrationGeneration({
        read: () => ({ voiceInstructions: [template], hasKeyByProvider: { google: true } }),
        service: { synthesizeSpeech: async (input, signal) => {
            if (wait && input.language === 'cs') {
                entered();
                await delay(5_000, undefined, { signal });
            }
            return wav(input);
        } },
    });
    const first = await generation.start(location, project.id, 'changed');
    await reachedSecond;
    generation.cancel(project.id, first.progress.runId);
    const stopped = await finished(generation, project, first);
    assert.equal(stopped.state, 'cancelled');
    assert.equal(stopped.succeeded, 1);
    assert.equal((await generation.plan(location)).changed, 1);
    wait = false;
    const next = await generation.start(location, project.id, 'changed');
    assert.equal((await finished(generation, project, next)).succeeded, 1);
    assert.equal((await generation.plan(location)).changed, 0);
});

test('a saved manual translation must be accepted before its WAV is regenerated', async (t) => {
    const { project, event, location, translate, commit, read } = await fixture(t);
    const generation = createNarrationGeneration({
        read: () => ({ voiceInstructions: [template], hasKeyByProvider: { google: true } }),
        service: { synthesizeSpeech: async (input) => wav(input) },
    });
    await translate();
    await finished(generation, project, await generation.start(location, project.id, 'all'));
    const save = async (sourceText) => {
        const [expected] = (await read()).events;
        return commit('narration-texts', { primary: 'en', changes: [{ expected, text: expected.text,
            translations: [{ language: 'cs', text: 'Otevřete partituru.', sourceText }] }] });
    };
    const { events: [draft] } = await save(null);
    assert.deepEqual(draft.translations.cs, { text: 'Otevřete partituru.', source: null });
    const target = { id: event.id, language: 'cs' };
    assert.equal((await generation.start(location, project.id, 'single', target)).issues[0].code, 'voiceover-translation-stale');
    await save(draft.text);
    assert.equal((await generation.plan(location)).changed, 1);
    assert.equal((await finished(generation, project, await generation.start(location, project.id, 'changed'))).succeeded, 1);
});

test('legacy Eleven v4 recordings become stale and glossary prose alone does not trigger paid regeneration', async (t) => {
    const { project, event, location, translate, changeEvent, commit } = await fixture(t);
    const eleven = { modelId: 'eleven_v4', voiceId: 'eleven-voice', label: 'Voice', modelLabel: 'Eleven v4' };
    await commit('voices', { expected: [voice], voices: [eleven] });
    await changeEvent({ voice: { modelId: eleven.modelId, voiceId: eleven.voiceId } });
    await translate();
    const store = await openAudioStore(location.directory, location.versionId);
    const languages = [['en', 'Open the score.'], ['cs', 'Otevři partituru.']];
    for (const [language, text] of languages) {
        const input = { text, language, modelId: eleven.modelId, voice: eleven.voiceId,
            instructions: `Score means sheet music.\n\n${template.body}` };
        const signal = new AbortController().signal;
        await store.replace({ id: event.id, language, signature: fingerprint(input) }, wav(input), signal);
    }
    const generation = createNarrationGeneration({
        read: () => ({ voiceInstructions: [template], hasKeyByProvider: { elevenlabs: true } }),
        service: { synthesizeSpeech: async (input) => wav(input) },
    });
    assert.equal((await generation.plan(location)).changed, 2);
    assert.ok(Object.values(await generation.recordings(location)).every(({ current }) => !current));
    const single = await generation.start(location, project.id, 'single', { id: event.id, language: 'cs' });
    assert.equal((await finished(generation, project, single)).succeeded, 1);
    assert.equal((await generation.plan(location)).changed, 1);
    assert.equal((await generation.recordings(location))[`${event.id}/cs`].current, true);
    await commit('glossary', { expected: 'Score means sheet music.', glossary: 'Use standard music terminology.' });
    assert.equal((await generation.plan(location)).changed, 1);
    await changeEvent({ customInstructions: '[curious]' });
    assert.equal((await generation.plan(location)).changed, 2);
});

test('changing the primary language promotes a known translation and undo restores the exact original texts', async (t) => {
    const { translate, edit, commit, read } = await fixture(t);
    await translate();
    const before = (await read()).events[0];
    const switched = await commit('languages', { expected: ['en', 'cs'], languages: ['cs', 'en'] });
    assert.equal(switched.events[0].text, 'Otevři partituru.');
    assert.equal(switched.events[0].translations.en.text, 'Open the score.');
    assert.equal(switched.events[0].translations.en.source, switched.sourceHashes[before.id]);
    assert.deepEqual((await edit('undo')).events[0], before);
    assert.deepEqual((await edit('redo')).events[0], switched.events[0]);
});

test('generates and stores a full WAV that extends across a cut', async (t) => {
    const { project, event, location, commit } = await fixture(t);
    const cut = { id: randomUUID(), type: 'retime', mode: 'cut', frame: event.frame + 1,
        durationFrames: 30, durationMs: 1000, speed: 100 };
    await commit('events', { changes: [{ id: cut.id, expected: null, event: cut }] });
    const samples = Buffer.alloc(48000 * 10);
    const bytes = pcmToWav([samples], samples.length);
    const generation = createNarrationGeneration({
        read: () => ({ voiceInstructions: [template], hasKeyByProvider: { google: true } }),
        service: { synthesizeSpeech: async () => ({ bytes }) },
    });
    const start = await generation.start(location, project.id, 'single', { id: event.id, language: 'en' });
    const { succeeded, errors } = await finished(generation, project, start);
    assert.equal(succeeded, 1);
    assert.deepEqual(errors, []);
    assert.equal((await openAudioStore(location.directory, location.versionId)).items[`${event.id}/en`].duration, 10);
});
