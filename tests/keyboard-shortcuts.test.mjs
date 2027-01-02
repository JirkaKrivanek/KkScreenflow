import assert from 'node:assert/strict';
import { test } from 'node:test';
import shortcuts from '../src/keyboard-shortcuts.cjs';
import settingsModule from '../src/main/ai/ai-settings.cjs';
import { shortcutAction, shortcutAria, shortcutLabel } from '../ui/shortcuts.mjs';

const { bindingsFor, findConflict, replaceBinding, matchBinding, readOverrides } = shortcuts;

test('default navigation keeps the platform modifier on event arrows and uses plain letters for reveal and zoom', () => {
    assert.equal(shortcutAction({ key: 'ArrowLeft', metaKey: true }, 'darwin'), 'previousEvent');
    assert.equal(shortcutAction({ key: 'ArrowRight', ctrlKey: true }, 'darwin'), undefined);
    assert.equal(shortcutAction({ key: 'ArrowRight', ctrlKey: true }, 'win32'), 'nextEvent');
    for (const [key, action] of [['E', 'revealEvent'], ['i', 'zoomIn'], ['o', 'zoomOut'], ['f', 'zoomFit']]) {
        assert.equal(shortcutAction({ key }, 'darwin'), action);
        assert.equal(shortcutAction({ key }, 'win32'), action);
        assert.equal(shortcutAction({ key, metaKey: true }, 'darwin'), undefined);
        assert.equal(shortcutAction({ key, ctrlKey: true }, 'win32'), undefined);
    }
    assert.equal(shortcutAction({ key: 'e', target: { closest: () => ({}) } }, 'darwin'), undefined);
    assert.equal(shortcutLabel('revealEvent', 'darwin'), 'E');
    assert.equal(shortcutAria('removeEvent', 'win32'), 'Delete Backspace');
    assert.deepEqual(readOverrides({}), {});
});

test('reassigning a conflicting shortcut removes only that binding and does not affect a different context', () => {
    const backspace = { key: 'backspace' };
    assert.deepEqual(findConflict({}, backspace, 'undo'), ['removeEvent']);
    const reassigned = replaceBinding({}, 'undo', 0, backspace);
    assert.deepEqual(bindingsFor('removeEvent', reassigned), [{ key: 'delete' }]);
    assert.equal(shortcutAction({ key: 'Backspace' }, 'darwin', reassigned), 'undo');
    assert.equal(shortcutAction({ key: 'z', metaKey: true }, 'darwin', reassigned), undefined);
    assert.deepEqual(readOverrides(reassigned), reassigned);
    const arrow = { key: 'arrowup' };
    assert.deepEqual(findConflict({}, arrow, 'numberDown'), ['numberUp']);
    const number = replaceBinding({}, 'numberDown', 0, arrow);
    assert.deepEqual(bindingsFor('numberUp', number), []);
    assert.equal(matchBinding({ key: 'ArrowUp' }, 'darwin', number, 'number'), 'numberDown');
    assert.equal(matchBinding({ key: 'ArrowUp' }, 'darwin', number, 'mediaTree'), 'mediaPrevious');
    assert.equal(matchBinding({ key: 'ArrowUp' }, 'darwin', number), 'previousStop');
    assert.equal(readOverrides({ previousEvent: [{ key: 'z' }] }), null);
});

test('shortcut overrides persist with other settings and old clients leave them in place', () => {
    const stored = new Map();
    const storage = { read: key => stored.get(key), write: (key, value) => stored.set(key, value) };
    const open = () => settingsModule.createAiSettings(storage);
    const first = open();
    const editorShortcuts = replaceBinding({}, 'revealEvent', 0, { key: 'i', primary: true });
    first.save({ preferences: { ...first.read(), editorShortcuts } });
    const second = open();
    assert.deepEqual(second.read().editorShortcuts, editorShortcuts);
    assert.equal(shortcutAction({ key: 'i', metaKey: true }, 'darwin', second.read().editorShortcuts), 'revealEvent');
    assert.deepEqual(second.save({ preferences: {} }).editorShortcuts, editorShortcuts);
    assert.throws(() => second.save({ preferences: { editorShortcuts: { undo: [{ key: 'o' }] } } }),
        { code: 'invalid-editor-shortcuts' });
});

test('marker, snapping, and plain-letter defaults yield to older user assignments during upgrade', () => {
    assert.equal(shortcutAction({ key: 'm' }, 'darwin'), 'toggleMarker');
    assert.equal(shortcutAction({ key: 'S', shiftKey: true }, 'win32'), 'toggleSnap');
    assert.equal(shortcutAction({ key: 'S', shiftKey: true }, 'darwin'), 'toggleSnap');
    assert.equal(shortcutAction({ key: 's', metaKey: true }, 'darwin'), undefined);
    assert.equal(shortcutAction({ key: 's' }, 'darwin'), 'holdSnap');
    const previous = { previousEvent: [{ key: 'z' }], nextEvent: [{ key: 'm' }], redo: [{ key: 's', shift: true }] };
    const upgraded = readOverrides(previous, { preservePrevious: true });
    assert.deepEqual(upgraded, { ...previous, undo: [], toggleMarker: [], toggleSnap: [] });
    assert.deepEqual(readOverrides(upgraded), upgraded);
});

test('timeline arrows repeat, respect edit focus and preserve older custom assignments', () => {
    for (const [key, action] of [['ArrowUp', 'previousStop'], ['ArrowDown', 'nextStop']]) {
        assert.equal(shortcutAction({ key, repeat: true }, 'darwin'), action);
        assert.equal(shortcutAction({ key, target: { closest: () => ({}) } }, 'win32'), undefined);
        const overrides = readOverrides({ zoomFit: [{ key }] }, { preservePrevious: true });
        assert.deepEqual(overrides[action], []);
        assert.equal(shortcutAction({ key }, 'win32', overrides), 'zoomFit');
    }
});

test('R cycles once per press and respects existing assignments', () => {
    const input = { key: 'r' };
    assert.equal(shortcutAction(input, 'darwin'), 'selectAtPlayhead');
    assert.equal(shortcutAction({ ...input, repeat: true }, 'win32'), undefined);
    const saved = readOverrides({ zoomFit: [{ key: 'r' }] }, { preservePrevious: true });
    assert.equal(shortcutAction(input, 'win32', saved), 'zoomFit');
    assert.deepEqual(saved.selectAtPlayhead, []);
});
