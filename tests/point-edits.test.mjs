import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPointEdits } from '../ui/project-editor/point-edits.mjs';
import { createProject, openProject } from '../src/main/projects/projects.cjs';
import { readEditor, editProject } from '../src/main/projects/edit-history.cjs';

const ready = () => true;
const center = { x: 1376, y: 1032 };
const target = { x: 439, y: 481 };

test('switching events and queuing another drag keeps each latest position until confirmed', async () => {
    const events = { a: { id: 'a', point: center }, b: { id: 'b', point: center } };
    const changes = [];
    const edits = createPointEdits({
        find: id => events[id], failed: assert.fail,
        commit(prev, next) {
            assert.equal(prev, events[next.id]);
            changes.push([next.id, prev.point, next.point]);
            events[next.id] = next;
            return true;
        },
    });
    let release;
    const first = edits.save('a', target, () => new Promise(resolve => release = resolve));
    assert.deepEqual(edits.display(events.a).point, target);
    assert.equal(edits.display(events.b), events.b);
    const second = edits.save('b', { x: 200 }, () => first);
    const third = edits.save('a', { y: 900 }, () => second);
    assert.equal(edits.busy, true);
    assert.deepEqual(events.a.point, center);
    release(true);
    await first;
    assert.deepEqual(edits.display(events.a).point, { x: 439, y: 900 });
    assert.deepEqual(edits.display(events.b).point, { x: 200, y: 1032 });
    assert.equal(await third, true);
    assert.deepEqual(changes, [['a', center, target], ['b', center, { x: 200, y: 1032 }], ['a', target, { x: 439, y: 900 }]]);
    assert.equal(edits.busy, false);
});

test('failed or unconfirmed writes restore the saved target and allow another edit', async () => {
    let event = { id: 'a', point: center };
    let failures = 0;
    let attempts = 0;
    const edits = createPointEdits({
        find: () => event, failed: () => failures++,
        commit(prev, next) {
            attempts++;
            if (attempts === 1) throw new Error('write failed');
            if (attempts === 2) return false;
            if (attempts === 4) event = next;
            return true;
        },
    });
    for (let i = 0; i < 3; i++) {
        assert.equal(await edits.save('a', target, ready), false);
        assert.equal(edits.display(event).point, center);
        assert.equal(edits.busy, false);
    }
    assert.equal(failures, 2);
    assert.equal(await edits.save('a', target, ready), true);
    assert.deepEqual(event.point, target);
    assert.equal(await edits.save('a', target, ready), true);
    assert.equal(attempts, 4);
});

test('all click variants and zoom persist in a clip sequence after reopening, undo and redo', async t => {
    const root = await mkdtemp(join(tmpdir(), 'point-edits-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    const { directory, id } = await createProject(root, 'Targets', 'v1');
    const edit = (action, data) => editProject(directory, id, 'v1', action, data);
    const clip = { poolId: 'pool', id: 'source', name: 'Capture', clipKey: randomUUID() };
    let state = await edit('commit', { kind: 'clips', expected: [], clips: [clip] });
    const commit = async (expected, event) => {
        state = await edit('commit', { kind: 'events', changes: [{ id: event.id, expected, event }] });
        return true;
    };
    const find = id => state.events.find(event => event.id === id);
    const edits = createPointEdits({ find, commit, failed: assert.fail });
    for (const [index, variant] of ['single', 'double', 'long', 'zoom'].entries()) {
        const event = { id: randomUUID(), frame: 58 + index * 40, point: center, clipKey: clip.clipKey,
            ...(variant === 'zoom' ? { type: 'zoom', easing: 'ease-in-out', scale: 200, durationFrames: 30 }
                : { type: 'click', variant }) };
        await commit(null, event);
        assert.equal(await edits.save(event.id, target, ready), true);
        const opened = await openProject(directory);
        state = await readEditor(directory, opened.id, 'v1');
        assert.deepEqual(find(event.id).point, target);
        state = await edit('undo');
        assert.deepEqual(find(event.id).point, center);
        state = await edit('redo');
        assert.deepEqual(find(event.id).point, target);
    }
});
