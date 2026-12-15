const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { test } = require('node:test');
const { cloneProject } = require('../src/main/projects/clone-project.cjs');
const { createProject, openProject } = require('../src/main/projects/projects.cjs');
const { cloneVersion, readVersion } = require('../src/main/projects/versions.cjs');
const { editProject, readEditor } = require('../src/main/projects/edit-history.cjs');

async function fixture(t) {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'screenflow-clone-'));
    t.after(() => fs.rm(root, { force: true, recursive: true }));
    const source = await createProject(root, 'Example', 'First');
    const clone = (options) => cloneProject(source.directory, root, { sourceId: source.id, ...options });
    const edit = (kind, change) => editProject(source.directory, source.id, 'v1', 'commit', { kind, ...change });
    const clip = { poolId: 'pool', id: 'clip', name: 'Capture.mov' };
    const event = { type: 'click', id: randomUUID(), frame: 3, point: { x: 2, y: 1 }, variant: 'single' };
    const instruction = { id: randomUUID(), name: 'Narration', body: '## Read softly' };
    const voice = { modelId: 'gemini-3.8-flash-tts', voiceId: 'Kore', label: 'Kore', modelLabel: 'Gemini Flash' };
    await edit('source', { expected: null, source: clip });
    await edit('events', { changes: [{ id: event.id, expected: null, event }] });
    await edit('instructions', { expected: [], instructions: [instruction] });
    await edit('voices', { expected: [], voices: [voice] });
    await edit('languages', { expected: ['en', 'cs'], languages: ['de'] });
    await fs.mkdir(path.join(source.directory, 'v1', 'assets'));
    await fs.writeFile(path.join(source.directory, 'v1', 'assets', 'sample.wav'), 'first sample');
    await fs.writeFile(path.join(source.directory, 'Notes.md'), 'project notes');
    const second = await cloneVersion(source.directory, 'v1', 'Second');
    await editProject(source.directory, source.id, second.id, 'commit', {
        kind: 'languages', expected: ['de'], languages: ['fr'],
    });
    return { root, source, clone, instruction, voice };
}

test('full cloning copies each working version and local assets into a project with independent history', async (t) => {
    const { source, clone } = await fixture(t);
    await fs.mkdir(path.join(source.directory, '.screenflow-staging-test'));
    const full = await clone({ name: 'Full project', mode: 'full' });
    assert.notEqual(full.id, source.id);
    assert.deepEqual(full.versions, (await openProject(source.directory)).versions);
    for (const { id } of full.versions) {
        assert.deepEqual((await readVersion(full.directory, id)).data, (await readVersion(source.directory, id)).data);
        assert.deepEqual((await readEditor(full.directory, full.id, id)).history, { canUndo: false, canRedo: false });
    }
    await assert.rejects(fs.access(path.join(full.directory, '.screenflow-staging-test')), { code: 'ENOENT' });
    assert.equal(await fs.readFile(path.join(full.directory, 'Notes.md'), 'utf8'), 'project notes');
    assert.equal(await fs.readFile(path.join(full.directory, 'v2', 'assets', 'sample.wav'), 'utf8'), 'first sample');
    await fs.writeFile(path.join(full.directory, 'v1', 'assets', 'sample.wav'), 'new sample');
    assert.equal(await fs.readFile(path.join(source.directory, 'v1', 'assets', 'sample.wav'), 'utf8'), 'first sample');
});

test('a project created from a selected template version starts clean and keeps that version’s settings', async (t) => {
    const { source, clone, instruction, voice } = await fixture(t);
    const clean = await clone({ name: 'From template', mode: 'template', versionId: 'v1', firstVersionName: 'Initial' });
    assert.notEqual(clean.id, source.id);
    assert.deepEqual(clean.versions.map(({ id, name }) => [id, name]), [['v1', 'Initial']]);
    const { data } = await readVersion(clean.directory, 'v1');
    assert.deepEqual(data, {
        inputs: {}, events: [], settings: { languages: ['de'], preferredVoices: [voice], voiceInstructions: [instruction] },
        texts: {}, translations: {}, assets: {},
    });
    await assert.rejects(fs.access(path.join(clean.directory, 'v1', 'assets')), { code: 'ENOENT' });
    await assert.rejects(fs.access(path.join(clean.directory, 'Notes.md')), { code: 'ENOENT' });
    assert.deepEqual((await readVersion(source.directory, 'v2')).data.settings.languages, ['fr']);
});

test('cloning rejects an existing or nested destination and leaves no project after a failed copy', async (t) => {
    const { root, source, clone } = await fixture(t);
    await assert.rejects(clone({ name: 'Example', mode: 'full' }), { code: 'directory-exists' });
    await assert.rejects(cloneProject(source.directory, source.directory, {
        sourceId: source.id, name: 'Nested', mode: 'full',
    }), { code: 'clone-inside-source' });
    const before = (await fs.readdir(root)).sort();
    await assert.rejects(clone({ name: 'Failed', mode: 'template', versionId: 'v5', firstVersionName: 'Initial' }),
        { code: 'invalid-version' });
    await assert.rejects(clone({ sourceId: randomUUID(), name: 'Stale', mode: 'full' }), { code: 'clone-source-changed' });
    assert.deepEqual((await fs.readdir(root)).sort(), before);
    const result = await Promise.allSettled([clone({ name: 'Same', mode: 'full' }), clone({ name: 'Same', mode: 'full' })]);
    assert.equal(result.filter(({ status }) => status === 'fulfilled').length, 1);
    assert.equal(result.find(({ status }) => status === 'rejected').reason.code, 'directory-exists');
});
