const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { randomUUID } = require('node:crypto');
const { projectFolderName } = require('../src/project-names.cjs');
const { createSettings } = require('../src/main/settings.cjs');
const { createProject, openProject } = require('../src/main/projects/projects.cjs');
const { readEditor, editProject } = require('../src/main/projects/edit-history.cjs');
const { normalizeDeviceFrame } = require('../src/device-frame.cjs');
const { cloneVersion, createEmptyVersion, deleteVersion, readVersion } = require('../src/main/projects/versions.cjs');
const { recentProjects, rememberProject, forgetProject } = require('../src/main/projects/recents.cjs');
const { createTimelineViewStore } = require('../src/main/projects/timeline-view.cjs');

async function temporaryDirectory(t) {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'screenflow-project-test-'));
    t.after(() => fs.rm(directory, { recursive: true, force: true }));
    return directory;
}

test('clip edits undo and redo with events and markers owned by the individual insertion', async (t) => {
    const root = await temporaryDirectory(t);
    const { directory, id } = await createProject(root, 'Clips', 'First version');
    const apply = (action, edit) => editProject(directory, id, 'v1', action, edit);
    const commit = (kind, edit) => apply('commit', { kind, ...edit });
    const source = { poolId: 'pool', id: 'media', name: 'Capture' };
    const first = { ...source, clipKey: 'original' };
    const second = { ...source, clipKey: randomUUID() };
    const click = { id: randomUUID(), type: 'click', variant: 'single', frame: 2, point: { x: 3, y: 4 } };
    const marker = { id: randomUUID(), frame: 2, note: 'First', highlighted: false };
    await commit('source', { expected: null, source });
    await commit('events', { changes: [{ id: click.id, expected: null, event: click }] });
    await commit('markers', { expected: [], markers: [marker] });
    await commit('clips', { expected: [first], clips: [first, second] });
    assert.equal((await apply('undo')).clipSequence, undefined);
    assert.deepEqual((await apply('redo')).clips.map(({ clipKey }) => clipKey), [first.clipKey, second.clipKey]);

    const moved = { ...click, clipKey: second.clipKey };
    await commit('events', { changes: [{ id: click.id, expected: click, event: moved }] });
    const secondMarker = { ...marker, id: randomUUID(), clipKey: second.clipKey };
    await commit('markers', { expected: [marker], markers: [marker, secondMarker] });
    const reordered = await commit('clips', { expected: [first, second], clips: [second, first] });
    assert.deepEqual(reordered.events, [moved]);
    assert.deepEqual((await apply('undo')).clips.map(({ clipKey }) => clipKey), [first.clipKey, second.clipKey]);
    await apply('redo');
    const removed = await commit('clips', { expected: [second, first], clips: [first] });
    assert.deepEqual(removed.events, []);
    assert.deepEqual(removed.markers, [marker]);
    const restored = await apply('undo');
    assert.deepEqual(restored.events, [moved]);
    assert.deepEqual(restored.markers, [marker, secondMarker]);
    assert.deepEqual(restored.clips.map(({ clipKey }) => clipKey), [second.clipKey, first.clipKey]);
    assert.deepEqual((await apply('redo')).events, []);
});

test('timeline views persist independently across projects and plugin sessions', async (t) => {
    const directory = await temporaryDirectory(t);
    const settings = createSettings(directory);
    const views = createTimelineViewStore(settings);
    const first = { scale: 8, left: .375, top: 62, source: { id: 'clip-a', poolId: 'pool', frame: 170, retimeOffset: 3 } };
    const second = { scale: 4, left: .25, top: 12, source: { id: 'clip-b', poolId: 'pool', frame: 81, retimeOffset: 0 } };
    assert.equal(views.read('first'), null);
    views.save('first', first);
    assert.deepEqual(views.read('first'), first);
    views.save('second', second);
    views.flush();

    const reopened = createTimelineViewStore(settings);
    assert.deepEqual(reopened.read('first'), first);
    assert.deepEqual(reopened.read('second'), second);
    assert.equal(reopened.read('third'), null);
});

test('folder names are portable and preserve meaningful Unicode', () => {
    assert.equal(projectFolderName('  Příručka: úvod / část 1. '), 'Příručka- úvod - část 1');
    assert.equal(projectFolderName('CON .txt'), '_CON .txt');
    assert.equal(projectFolderName('LPT²'), '_LPT²');
    assert.equal(projectFolderName('..'), '');
    assert.equal(projectFolderName('<>/?'), '');
    const long = projectFolderName('🎬'.repeat(100));
    assert.equal(Buffer.byteLength(long), 240);
    assert.equal([...long].length, 60);
});

test('creation preserves the display name, initializes v1 and leaves an existing directory alone', async (t) => {
    const parent = await temporaryDirectory(t);
    const project = await createProject(parent, 'Ukázka: návod', 'Výchozí verze');
    assert.equal(project.name, 'Ukázka: návod');
    assert.equal(path.basename(project.directory), 'Ukázka- návod');
    assert.equal((await openProject(project.directory)).id, project.id);
    assert.deepEqual(project.versions.map(({ id, name }) => [id, name]), [['v1', 'Výchozí verze']]);
    await assert.rejects(() => createProject(parent, 'Ukázka: návod', 'Druhá'), { code: 'directory-exists' });
    assert.equal((await readVersion(project.directory, 'v1')).name, 'Výchozí verze');
    await assert.rejects(() => openProject(parent), { code: 'invalid-project' });
});

test('renaming updates only the display name and rejects whitespace and stale edits', async (t) => {
    const parent = await temporaryDirectory(t);
    const original = await createProject(parent, 'Původní projekt', 'První verze');
    const versionFile = path.join(original.directory, 'v1', 'version.json');
    const version = await fs.readFile(versionFile, 'utf8');
    const rename = (name) => editProject(original.directory, original.id, 'v1', 'commit', { kind: 'name', expected: original.name, name });
    await assert.rejects(rename('  \t '), { code: 'invalid-project-name' });
    assert.equal((await rename(' Doplnění: část / A ')).name, 'Doplnění: část / A');
    await assert.rejects(rename('Zastaralý název'), { code: 'project-name-conflict' });
    assert.deepEqual(await openProject(original.directory), { ...original, name: 'Doplnění: část / A' });
    assert.equal(await fs.readFile(versionFile, 'utf8'), version);
});

test('device framing is disabled for legacy versions and keeps independent corners and zero-width lines through undo', async (t) => {
    const root = await temporaryDirectory(t);
    const { directory, id } = await createProject(root, 'Device frame', 'First version');
    const defaults = normalizeDeviceFrame();
    const initial = await readEditor(directory, id, 'v1');
    assert.equal(initial.frame.enabled, false);
    assert.equal(initial.frame.contentScale, 100);
    assert.deepEqual(initial.frame, defaults);

    const frame = {
        ...defaults, enabled: true, contentScale: 89.5, innerRadius: 0, outerRadius: 8,
        innerLineWidth: 1, outerLineWidth: 0, innerLineColor: '#b99269',
    };
    const commit = (expected, frame) => editProject(directory, id, 'v1', 'commit', { kind: 'device-frame', expected, frame });
    await assert.rejects(commit(defaults, { ...frame, contentScale: 101 }), { code: 'invalid-device-frame' });
    await assert.rejects(commit(defaults, { ...frame, outerRadius: -1 }), { code: 'invalid-device-frame' });
    await assert.rejects(commit(defaults, { ...frame, innerLineColor: 'red' }), { code: 'invalid-device-frame' });
    assert.deepEqual((await commit(defaults, frame)).frame, { ...frame, innerLineColor: '#B99269' });
    await assert.rejects(commit(defaults, frame), { code: 'device-frame-conflict' });
    assert.deepEqual((await editProject(directory, id, 'v1', 'undo')).frame, defaults);
    const redo = await editProject(directory, id, 'v1', 'redo');
    assert.deepEqual(redo.frame, { ...frame, innerLineColor: '#B99269' });
    assert.deepEqual((await readVersion(directory, 'v1')).data.settings.frame, redo.frame);
});

test('cloning includes assets, concurrent writes get distinct IDs, and trashing never reuses IDs', async (t) => {
    const parent = await temporaryDirectory(t);
    const { directory } = await createProject(parent, 'Project', 'Initial version');
    await fs.mkdir(path.join(directory, 'v1', 'assets'));
    await fs.writeFile(path.join(directory, 'v1', 'assets', 'sample.txt'), 'original');
    const clone = await cloneVersion(directory, 'v1', 'Review');
    assert.equal(clone.id, 'v2');
    assert.equal(clone.clonedFrom, 'v1');
    assert.equal(await fs.readFile(path.join(directory, 'v2', 'assets', 'sample.txt'), 'utf8'), 'original');
    const others = await Promise.all(['One', 'Two'].map((name) => createEmptyVersion(directory, name)));
    assert.deepEqual(others.map(({ id }) => id).sort(), ['v3', 'v4']);
    const trash = path.join(parent, 'trash');
    await fs.mkdir(trash);
    await assert.rejects(() => deleteVersion(directory, '..', () => assert.fail('Unexpected deletion')), { code: 'invalid-version' });
    await deleteVersion(directory, 'v4', (source) => fs.rename(source, path.join(trash, 'v4')));
    assert.equal((await createEmptyVersion(directory, 'Next')).id, 'v5');
    assert.equal((await openProject(directory)).versions.length, 4);
});

test('incomplete staging is invisible and a damaged manifest is rejected on reopen', async (t) => {
    const root = await temporaryDirectory(t);
    const { directory } = await createProject(root, 'Project', 'Initial');
    await fs.mkdir(path.join(directory, '.screenflow-staging-test'));
    assert.equal((await openProject(directory)).versions.length, 1);
    await fs.writeFile(path.join(directory, 'v1', 'version.json'), '{broken');
    await assert.rejects(() => openProject(directory), { code: 'invalid-version' });
    await assert.rejects(() => openProject(path.join(root, 'gone')), { code: 'missing-directory' });
});

test('recent projects persist, update their order and keep a single entry per project', async (t) => {
    const root = await temporaryDirectory(t);
    const settings = createSettings(path.join(root, 'preferences'));
    const first = await createProject(root, 'First', 'Initial');
    const second = await createProject(root, 'Second', 'Initial');
    rememberProject(settings, first);
    rememberProject(settings, second);
    rememberProject(settings, first);
    const reopened = createSettings(path.join(root, 'preferences'));
    assert.deepEqual(recentProjects(reopened).map(({ id }) => id), [first.id, second.id]);
    assert.equal(forgetProject(reopened, first.directory, second.id).length, 2);
    assert.deepEqual(forgetProject(reopened, first.directory, first.id).map(({ id }) => id), [second.id]);
    assert.equal((await openProject(first.directory)).id, first.id);
    assert.deepEqual(rememberProject(reopened, first).map(({ id }) => id), [first.id, second.id]);
});

test('click styles persist with inherited defaults and event overrides through undo and redo', async (t) => {
    const root = await temporaryDirectory(t);
    const { directory, id } = await createProject(root, 'Click styles', 'First version');
    const read = () => readEditor(directory, id, 'v1');
    const apply = (action, edit) => editProject(directory, id, 'v1', action, edit);
    const commit = (kind, edit) => apply('commit', { kind, ...edit });
    assert.equal((await read()).clickStyle, 'expand');
    await assert.rejects(commit('click-style', { expected: 'expand', clickStyle: 'stamp' }), { code: 'invalid-click-style' });
    await commit('click-style', { expected: 'expand', clickStyle: 'ring' });
    await assert.rejects(commit('click-style', { expected: 'expand', clickStyle: 'pulse' }), { code: 'click-style-conflict' });
    assert.equal((await apply('undo')).clickStyle, 'expand');
    assert.equal((await apply('redo')).clickStyle, 'ring');

    await commit('source', { expected: null, source: { poolId: 'pool', id: 'clip', name: 'Capture' } });
    const event = { type: 'click', id: '12345678-0000-0000-0000-000000000001', variant: 'long', frame: 2, point: { x: 3, y: 4 } };
    const update = (expected, next) => commit('events', { changes: [{ id: event.id, expected, event: next }] });
    await update(null, event);
    const override = { ...event, style: 'spark' };
    await update(event, override);
    assert.deepEqual((await read()).events, [override]);
    await assert.rejects(update(event, { ...event, style: 'pulse' }), { code: 'event-edit-conflict' });
    assert.deepEqual((await apply('undo')).events, [event]);
    assert.deepEqual((await apply('redo')).events, [override]);
    await update(override, event);
    const stored = await readVersion(directory, 'v1');
    assert.deepEqual(stored.data.events, [event]);
    assert.equal(stored.data.settings.clickStyle, 'ring');
});

test('click appearance defaults and bulk reset preserve unrelated events and support undo', async (t) => {
    const root = await temporaryDirectory(t);
    const { directory, id } = await createProject(root, 'Click appearance', 'First version');
    const apply = (action, edit) => editProject(directory, id, 'v1', action, edit);
    const commit = (kind, edit) => apply('commit', { kind, ...edit });
    const baseline = { size: 100, color: '#C0C0C0', alpha: 80, softEdge: .01 };
    assert.deepEqual((await readEditor(directory, id, 'v1')).clickAppearance, baseline);
    for (const invalid of [{ size: 9 }, { size: 201 }, { softEdge: .201 }, { alpha: -1 }, { color: 'other' }]) {
        await assert.rejects(commit('click-appearance', { expected: baseline, clickAppearance: { ...baseline, ...invalid } }),
            { code: 'invalid-click-appearance' });
    }
    const updated = { size: 150, color: '#FE8020', alpha: 25, softEdge: .2 };
    assert.deepEqual((await commit('click-appearance', { expected: baseline, clickAppearance: updated })).clickAppearance, updated);
    await assert.rejects(commit('click-appearance', { expected: baseline, clickAppearance: updated }), { code: 'click-appearance-conflict' });
    assert.deepEqual((await apply('undo')).clickAppearance, baseline);
    assert.deepEqual((await apply('redo')).clickAppearance, updated);

    await commit('source', { expected: null, source: { poolId: 'pool', id: 'clip', name: 'Capture' } });
    const click = { type: 'click', variant: 'double', frame: 5, retimeOffset: 3, point: { x: 3, y: 4 } };
    const first = { ...click, id: '23456789-0000-0000-0000-000000000001', style: 'ring', appearance: { size: 120 } };
    const second = { ...click, id: '23456789-0000-0000-0000-000000000002', appearance: { color: '#00AA33', alpha: 0 } };
    const freeze = { id: '23456789-0000-0000-0000-000000000003', type: 'retime', mode: 'freeze', frame: 5, durationMs: 300, durationFrames: 1, speed: 100 };
    await commit('events', { changes: [first, second, freeze].map((event) => ({ id: event.id, expected: null, event })) });
    const reset = [first, second].map(({ id }) => ({ ...click, id }));
    const cleared = await commit('events', { changes: reset.map((event, index) => ({ id: event.id, expected: [first, second][index], event })) });
    assert.deepEqual(cleared.events, [...reset, freeze]);
    assert.deepEqual((await apply('undo')).events, [first, second, freeze]);
    assert.deepEqual((await apply('redo')).events, [...reset, freeze]);
    const stored = await readVersion(directory, 'v1');
    assert.deepEqual(stored.data.events, [...reset, freeze]);
});

test('moving and deleting an event group each write one history entry and conflicts reject the entire batch', async (t) => {
    const root = await temporaryDirectory(t);
    const { directory, id } = await createProject(root, 'Grouped events', 'First version');
    const apply = (action, edit) => editProject(directory, id, 'v1', action, edit);
    await apply('commit', { kind: 'source', expected: null, source: { poolId: 'pool', id: 'clip', name: 'Capture' } });
    const originals = [10, 20].map((frame, i) => ({
        type: 'click', id: `12345678-0000-0000-0000-00000000000${i + 1}`, variant: 'single', frame, point: { x: 3, y: 4 },
    }));
    await apply('commit', { kind: 'events', changes: originals.map((event) => ({ id: event.id, expected: null, event })) });
    const moved = originals.map((event) => ({ ...event, frame: event.frame + 25 }));
    const changes = moved.map((event, i) => ({ id: event.id, expected: originals[i], event }));
    await assert.rejects(apply('commit', { kind: 'events', changes: [
        changes[0], { ...changes[1], expected: { ...originals[1], frame: originals[1].frame - 1 } },
    ] }), { code: 'event-edit-conflict' });
    assert.deepEqual((await readEditor(directory, id, 'v1')).events, originals);
    assert.deepEqual((await apply('commit', { kind: 'events', changes })).events, moved);
    assert.deepEqual((await apply('undo')).events, originals);
    assert.deepEqual((await apply('redo')).events, moved);

    const untouched = { ...originals[0], id: '12345678-0000-0000-0000-000000000003', frame: 60 };
    await apply('commit', { kind: 'events', changes: [{ id: untouched.id, expected: null, event: untouched }] });
    const deletions = moved.map((expected) => ({ id: expected.id, expected, event: null }));
    assert.deepEqual((await apply('commit', { kind: 'events', changes: deletions })).events, [untouched]);
    assert.deepEqual(new Set((await apply('undo')).events), new Set([...moved, untouched]));
    assert.deepEqual((await apply('redo')).events, [untouched]);
});

test('cursor settings persist, reject invalid and stale edits and support undo and redo', async (t) => {
    const { directory, id } = await createProject(await temporaryDirectory(t), 'Cursor', 'First version');
    const apply = (action, edit) => editProject(directory, id, 'v1', action, edit);
    const expected = { enabled: false, shape: 'circle', timeout: 2, moveDelay: 1, hideBetweenClicks: true };
    const cursor = { enabled: true, shape: 'arrow', timeout: 600, moveDelay: 0, hideBetweenClicks: true };
    const save = (value) => apply('commit', { kind: 'cursor', expected, cursor: value });
    for (const invalid of [{ enabled: 1 }, { timeout: 3 }, { shape: 'pointer' },
        { moveDelay: -1 }, { moveDelay: 6 }, { moveDelay: 1.5 }, { moveDelay: '2' }, { moveDelay: null },
        { hideBetweenClicks: 0 }, { hideBetweenClicks: 'false' }, { hideBetweenClicks: null }]) {
        await assert.rejects(save({ ...cursor, ...invalid }), { code: 'invalid-cursor' });
    }
    await save(cursor);
    assert.deepEqual((await readEditor(directory, id, 'v1')).cursor, cursor);
    await assert.rejects(save(cursor), { code: 'cursor-conflict' });
    assert.deepEqual((await apply('undo')).cursor, expected);
    assert.deepEqual((await apply('redo')).cursor, cursor);
    const delayed = { ...cursor, moveDelay: 5 };
    await apply('commit', { kind: 'cursor', expected: cursor, cursor: delayed });
    await assert.rejects(apply('commit', { kind: 'cursor', expected: cursor, cursor: delayed }), { code: 'cursor-conflict' });
    assert.deepEqual((await readEditor(directory, id, 'v1')).cursor, delayed);
    assert.deepEqual((await apply('undo')).cursor, cursor);
    assert.deepEqual((await apply('redo')).cursor, delayed);

    const alwaysVisible = { ...delayed, hideBetweenClicks: false };
    await apply('commit', { kind: 'cursor', expected: delayed, cursor: alwaysVisible });
    await assert.rejects(apply('commit', { kind: 'cursor', expected: delayed, cursor: alwaysVisible }), { code: 'cursor-conflict' });
    assert.deepEqual((await readEditor(directory, id, 'v1')).cursor, alwaysVisible);
    assert.deepEqual((await apply('undo')).cursor, delayed);
    assert.deepEqual((await apply('redo')).cursor, alwaysVisible);
});

test('older projects and their saved cursor undo history use the default delay and hiding', async (t) => {
    const { directory, id } = await createProject(await temporaryDirectory(t), 'Legacy cursor', 'First version');
    const cursor = { enabled: true, shape: 'arrow', timeout: 5 };
    const expected = { enabled: false, shape: 'circle', timeout: 2 };
    const versionFile = path.join(directory, 'v1', 'version.json');
    const version = JSON.parse(await fs.readFile(versionFile, 'utf8'));
    version.data.settings.cursor = cursor;
    await fs.writeFile(versionFile, JSON.stringify(version));
    const manifestFile = path.join(directory, 'project.json');
    const project = JSON.parse(await fs.readFile(manifestFile, 'utf8'));
    project.editHistory = { v1: { entries: [{ kind: 'cursor', expected, cursor }], cursor: 1 } };
    await fs.writeFile(manifestFile, JSON.stringify(project));

    const defaults = { moveDelay: 1, hideBetweenClicks: true };
    assert.deepEqual((await readEditor(directory, id, 'v1')).cursor, { ...cursor, ...defaults });
    assert.deepEqual((await editProject(directory, id, 'v1', 'undo')).cursor, { ...expected, ...defaults });
    assert.deepEqual((await editProject(directory, id, 'v1', 'redo')).cursor, { ...cursor, ...defaults });
});

test('show click defaults to yes, persists no and restores the default on undo or explicit yes', async (t) => {
    const { directory, id } = await createProject(await temporaryDirectory(t), 'Click visibility', 'First version');
    const apply = (action, edit) => editProject(directory, id, 'v1', action, edit);
    await apply('commit', { kind: 'source', expected: null, source: { poolId: 'pool', id: 'clip', name: 'Capture' } });
    const event = { type: 'click', id: '12345678-0000-0000-0000-000000000001', variant: 'double',
        style: 'spark', frame: 2, point: { x: 3, y: 4 } };
    const update = (expected, next) => apply('commit', { kind: 'events', changes: [{ id: event.id, expected, event: next }] });
    await update(null, event);
    const hidden = { ...event, showClick: false };
    await assert.rejects(update(event, { ...event, showClick: 'no' }), { code: 'invalid-event' });
    await update(event, hidden);
    assert.deepEqual((await readEditor(directory, id, 'v1')).events, [hidden]);
    await assert.rejects(update(event, hidden), { code: 'event-edit-conflict' });
    assert.deepEqual((await apply('undo')).events, [event]);
    assert.deepEqual((await apply('redo')).events, [hidden]);
    const moved = { ...hidden, frame: 21 };
    await update(hidden, moved);
    assert.deepEqual((await readVersion(directory, 'v1')).data.events, [moved]);
    await update(moved, { ...moved, showClick: true });
    assert.deepEqual((await readVersion(directory, 'v1')).data.events, [{ ...event, frame: 21 }]);
    assert.deepEqual((await apply('undo')).events, [moved]);
});
