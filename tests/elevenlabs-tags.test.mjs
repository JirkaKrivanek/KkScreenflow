import assert from 'node:assert/strict';
import { test } from 'node:test';
import { tagsAtCaret, toggleTag } from '../ui/project-editor/elevenlabs-tags.mjs';

test('a new voice instruction goes before a word without splitting or replacing it', () => {
    const text = 'Zkus to se mnou.';
    const caret = text.indexOf('mnou') + 2;
    assert.equal(tagsAtCaret(text, caret), null);
    const inserted = toggleTag(text, caret, null, 'deep voice');
    assert.equal(inserted.text, 'Zkus to se [deep voice] mnou.');

    const block = tagsAtCaret(inserted.text, inserted.caret);
    assert.deepEqual([...block.checked], ['deep voice']);
    const combined = toggleTag(inserted.text, inserted.caret, block, 'pause', inserted.padding);
    assert.equal(combined.text, 'Zkus to se [deep voice, pause] mnou.');
});

test('a comma-separated picker edit leaves custom instructions, nested punctuation, and other blocks intact', () => {
    const original = '[calmly motivating and slightly excited, hover [soft, warm]] Zkus to. [pause]';
    const caret = original.indexOf('motivating');
    const block = tagsAtCaret(original, caret);
    assert.equal(block.checked.has('excited'), false);
    assert.equal(block.checked.has('pause'), false);
    const added = toggleTag(original, caret, block, 'whispering');
    assert.equal(added.text, '[calmly motivating and slightly excited, hover [soft, warm], whispering] Zkus to. [pause]');
    const updated = tagsAtCaret(added.text, added.caret);
    assert.equal(updated.checked.has('whispering'), true);
    assert.equal(toggleTag(added.text, added.caret, updated, 'whispering').text, original);
});

test('removing the final instruction removes the block and only the spacing added by the picker', () => {
    for (const [original, caret] of [['', 0], ['Zkus to.', 0], ['Dvě  mezery', 4], ['Zkus to.', 8]]) {
        const inserted = toggleTag(original, caret, null, 'pause');
        const block = tagsAtCaret(inserted.text, inserted.caret);
        assert.equal(toggleTag(inserted.text, inserted.caret, block, 'pause', inserted.padding).text, original);
    }

    const original = 'Zkus [pause] to.';
    const caret = original.indexOf('pause');
    assert.equal(toggleTag(original, caret, tagsAtCaret(original, caret), 'pause').text, 'Zkus to.');
});

test('the picker recognizes complete instructions and chooses the right block at a shared boundary', () => {
    const text = 'Pozor [pause][ Deep Voice, excited ] začínáme.';
    const caret = text.indexOf('][') + 1;
    const block = tagsAtCaret(text, caret);
    assert.equal(block.checked.has('deep voice'), true);
    assert.equal(block.checked.has('pause'), false);
    assert.equal(toggleTag(text, caret, block, 'excited').text, 'Pozor [pause][Deep Voice] začínáme.');
});

test('editing a cue normalizes its spaces without changing the surroundings or custom wording', () => {
    const text = 'Pozor  [  deep\t  voice  ,\n  hover [ soft ,warm ] ,,  ]  začínáme. [  pause  ]';
    const caret = text.indexOf('deep');
    const block = tagsAtCaret(text, caret);
    assert.equal(block.checked.has('deep voice'), true);
    assert.equal(toggleTag(text, caret, block, 'deep voice').text,
        'Pozor  [hover [soft, warm]]  začínáme. [  pause  ]');
    assert.equal(toggleTag(text, caret, block, 'whispering').text,
        'Pozor  [deep voice, hover [soft, warm], whispering]  začínáme. [  pause  ]');
});
