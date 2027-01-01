import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import projects from '../src/main/projects/projects.cjs';
import versions from '../src/main/projects/versions.cjs';
import history from '../src/main/projects/edit-history.cjs';
import projectVoices from '../src/project-voices.cjs';
import { availableProjectVoices, pickerModelId, prioritizeVoice, voiceoverHasVoice } from '../ui/project-editor/voice-availability.mjs';

const { readVoiceRef, voiceKey } = projectVoices;
const google = { modelId: 'gemini-3.8-flash-tts', voiceId: 'Kore', label: 'Kore', modelLabel: 'Gemini Flash' };
const eleven = { modelId: 'eleven_v4', voiceId: 'voice-id', label: 'Narrator', modelLabel: 'Eleven v4' };

test('preferred voices clone with versions and assignments undo and redo in one bulk operation', async (t) => {
    const parent = await mkdtemp(path.join(tmpdir(), 'screenflow-project-voices-'));
    t.after(() => rm(parent, { recursive: true, force: true }));
    const project = await projects.createProject(parent, 'Example', 'First');
    const edit = (operation, payload, version = 'v1') => history.editProject(project.directory, project.id, version, operation, payload);
    const read = (version = 'v1') => history.readEditor(project.directory, project.id, version);
    const clip = { poolId: 'pool', id: 'clip', name: 'Capture.mov' };
    await edit('commit', { kind: 'source', expected: null, source: clip });
    await edit('commit', { kind: 'voices', expected: [], voices: [eleven, google] });
    await assert.rejects(edit('commit', { kind: 'voices', expected: [], voices: [google] }), { code: 'project-voices-conflict' });
    await assert.rejects(edit('commit', { kind: 'voices', expected: [eleven, google], voices: [eleven, eleven] }),
        { code: 'invalid-project-voices' });
    const first = { id: randomUUID(), type: 'voiceover', frame: 3, text: 'First' };
    const second = { id: randomUUID(), type: 'voiceover', frame: 6, text: 'Second', voice: readVoiceRef(eleven) };
    await edit('commit', { kind: 'events', changes: [first, second].map((event) => ({ id: event.id, expected: null, event })) });
    const bulk = await edit('commit', {
        kind: 'events',
        changes: [first, second].map((event) => ({ id: event.id, expected: event, event: { ...event, voice: readVoiceRef(google) } })),
    });
    assert.ok(bulk.events.every((event) => event.voice.voiceId === google.voiceId));
    assert.deepEqual((await edit('undo')).events, [first, second]);
    assert.deepEqual((await edit('redo')).events, bulk.events);
    await versions.cloneVersion(project.directory, 'v1', 'Copy');
    assert.deepEqual((await read('v2')).preferredVoices, [eleven, google]);
    assert.deepEqual((await read('v2')).events, bulk.events);

    await edit('commit', { kind: 'voices', expected: [eleven, google], voices: [eleven] }, 'v2');
    assert.deepEqual((await read('v2')).events, bulk.events);
    assert.deepEqual((await read()).preferredVoices, [eleven, google]);
    assert.deepEqual((await edit('undo', undefined, 'v2')).preferredVoices, [eleven, google]);
    assert.deepEqual((await edit('redo', undefined, 'v2')).preferredVoices, [eleven]);
});

test('default selection skips missing keys, removed models and catalog entries, preserving list order', () => {
    const unknown = { ...google, modelId: 'retired-model' };
    const invalid = { ...google, voiceId: 'retired-voice' };
    const voices = [unknown, eleven, invalid, google];
    const available = availableProjectVoices(voices, { google: true, elevenlabs: false }, {});
    assert.deepEqual(available, [google]);
    assert.deepEqual(availableProjectVoices([eleven, google], { google: true, elevenlabs: true }, { eleven_v4: new Set() }), [google]);
    const keys = new Set(available.map(voiceKey));
    assert.equal(voiceoverHasVoice({ type: 'voiceover', voice: eleven }, keys), false);
    assert.equal(voiceoverHasVoice({ type: 'voiceover', voice: google }, keys), true);
    assert.equal(voiceoverHasVoice({ type: 'voiceover' }, keys), false);
});

const arthur = { ...eleven, label: 'Arthur' };
const higgsfield = { modelId: 'elevenlabs_v4', voiceId: 'preset_30fc8796-ceb6-4a66-b3a7-4a145ef7f346',
    label: 'Arthur', modelLabel: 'Higgsfield · Eleven v4' };

test('picker prefers the remembered project model, then the available default, then app settings', () => {
    const models = [google, arthur, higgsfield].map(({ modelId }) => ({ id: modelId }));
    assert.equal(pickerModelId(models, higgsfield.modelId, google, arthur.modelId), higgsfield.modelId);
    assert.equal(pickerModelId(models.slice(0, 2), higgsfield.modelId, google, arthur.modelId), google.modelId);
    assert.equal(pickerModelId(models, undefined, undefined, arthur.modelId), arthur.modelId);
    assert.equal(pickerModelId([], higgsfield.modelId, google, arthur.modelId), undefined);
});

test('both Arthurs persist and changing the default leaves existing assignments intact', async (t) => {
    const parent = await mkdtemp(path.join(tmpdir(), 'screenflow-arthur-'));
    t.after(() => rm(parent, { recursive: true, force: true }));
    const project = await projects.createProject(parent, 'Example', 'First');
    const edit = (operation, payload) => history.editProject(project.directory, project.id, 'v1', operation, payload);
    const voices = [arthur, higgsfield];
    assert.equal(new Set(voices.map(voiceKey)).size, 2);
    assert.notEqual(voiceKey(arthur), voiceKey({ ...arthur, modelId: higgsfield.modelId }));
    await edit('commit', { kind: 'source', expected: null, source: { poolId: 'pool', id: 'clip', name: 'Capture.mov' } });
    await edit('commit', { kind: 'voices', expected: [], voices });
    const event = { id: randomUUID(), type: 'voiceover', frame: 3, text: 'First', voice: readVoiceRef(arthur) };
    await edit('commit', { kind: 'events', changes: [{ id: event.id, expected: null, event }] });
    await edit('commit', { kind: 'voices', expected: voices, voices: prioritizeVoice(voices, higgsfield) });
    const saved = await history.readEditor(project.directory, project.id, 'v1');
    assert.deepEqual(saved.preferredVoices, [higgsfield, arthur]);
    assert.deepEqual(saved.events, [event]);
    const available = (connected) => availableProjectVoices(saved.preferredVoices, { elevenlabs: true, higgsfield: connected }, {});
    assert.deepEqual(available(true)[0], higgsfield);
    assert.deepEqual(available(false)[0], arthur);
    assert.deepEqual((await edit('undo')).preferredVoices, voices);
    assert.deepEqual((await edit('redo')).preferredVoices, [higgsfield, arthur]);
});
