import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import aiSettings from '../src/main/ai/ai-settings.cjs';
import settings from '../src/main/settings.cjs';
import projects from '../src/main/projects/projects.cjs';
import versions from '../src/main/projects/versions.cjs';
import history from '../src/main/projects/edit-history.cjs';
import { voiceoverWarnings } from '../ui/project-editor/voice-availability.mjs';

test('Common is persisted once per startup with an empty library and publishing creates an independent copy', async (t) => {
    const directory = await mkdtemp(path.join(tmpdir(), 'screenflow-instructions-'));
    t.after(() => rm(directory, { recursive: true, force: true }));
    const store = settings.createSettings(directory);
    const open = () => aiSettings.createAiSettings(store);
    const ai = open();
    assert.deepEqual(ai.read().voiceInstructions, []);
    ai.seedVoiceInstructions();
    const [common] = ai.read().voiceInstructions;
    assert.equal(common.name, 'Common');
    assert.match(common.body, /original language/u);
    const reopened = open();
    reopened.seedVoiceInstructions();
    assert.deepEqual(reopened.read().voiceInstructions, [common]);

    const projectEntry = { id: randomUUID(), name: 'Course style', body: '## Say this gently' };
    const published = reopened.publishVoiceInstruction(projectEntry).voiceInstructions;
    assert.equal(published.length, 2);
    const copied = published[1];
    assert.notEqual(copied.id, projectEntry.id);
    assert.deepEqual(copied, { ...projectEntry, id: copied.id });
    const { voiceInstructions, ...otherPreferences } = reopened.read();
    assert.deepEqual(reopened.save({ preferences: otherPreferences }).voiceInstructions, voiceInstructions);
    assert.throws(() => reopened.save({
        preferences: { ...otherPreferences, voiceInstructions: [] }, expectedVoiceInstructions: [common],
    }), { code: 'ai-voice-instructions-conflict' });
    reopened.save({ preferences: { ...otherPreferences, voiceInstructions: [] }, expectedVoiceInstructions: voiceInstructions });
    assert.deepEqual(reopened.read().voiceInstructions, []);
    const nextStartup = open();
    nextStartup.seedVoiceInstructions();
    assert.notEqual(nextStartup.read().voiceInstructions[0].id, common.id);
    assert.equal(nextStartup.read().voiceInstructions[0].name, 'Common');
});

test('instruction references and Markdown edits survive clone, deletion, durable undo and redo', async (t) => {
    const directory = await mkdtemp(path.join(tmpdir(), 'screenflow-project-instructions-'));
    t.after(() => rm(directory, { recursive: true, force: true }));
    const { id, directory: project } = await projects.createProject(directory, 'Example', 'First');
    const edit = (action, data, version = 'v1') => history.editProject(project, id, version, action, data);
    const reload = (version = 'v1') => history.readEditor(project, id, version);
    const source = { poolId: 'pool', id: 'clip', name: 'Capture.mov' };
    const instruction = { id: randomUUID(), name: 'Notes', body: '## Voice\nSpeak slowly.\n' };
    const event = { id: randomUUID(), type: 'voiceover', frame: 3, text: 'Script' };
    const assigned = { ...event, instructionId: instruction.id, customInstructions: '  **Pause**\n\n' };
    const saveEvent = (expected, next) => edit('commit', { kind: 'events', changes: [{ id: event.id, expected, event: next }] });
    await edit('commit', { kind: 'source', expected: null, source });
    await edit('commit', { kind: 'instructions', expected: [], instructions: [instruction] });
    await saveEvent(null, event);
    await saveEvent(event, assigned);
    assert.deepEqual((await reload()).events, [assigned]);
    assert.deepEqual((await edit('undo')).events, [event]);
    assert.deepEqual((await edit('redo')).events, [assigned]);

    await versions.cloneVersion(project, 'v1', 'Copy');
    await edit('commit', { kind: 'instructions', expected: [instruction], instructions: [] }, 'v2');
    const removed = await reload('v2');
    assert.equal(removed.voiceInstructions, undefined);
    assert.deepEqual(removed.events, [assigned]);
    assert.deepEqual((await reload()).voiceInstructions, [instruction]);
    assert.deepEqual((await edit('undo', undefined, 'v2')).voiceInstructions, [instruction]);
    assert.equal((await edit('redo', undefined, 'v2')).voiceInstructions, undefined);

    const warning = (value, ids) => voiceoverWarnings(value, new Set(['test']), new Set(ids),
        { voiceNotAssigned: 'voice' }, { missing: 'missing preset', unassigned: 'no preset' });
    assert.equal(warning(event, []), 'voice · no preset');
    assert.equal(warning(assigned, []), 'voice · missing preset');
    assert.equal(warning(assigned, [instruction.id]), 'voice');
});
