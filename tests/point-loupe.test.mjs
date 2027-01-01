import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loupeLayout, paintLoupe } from '../ui/project-editor/point-loupe.mjs';

test('the loupe switches corners only when the target approaches it and fits narrow previews', () => {
    assert.deepEqual(loupeLayout(640, 360, 100, 100), { size: 200, left: 430, top: 10 });
    assert.equal(loupeLayout(640, 360, 415, 150).left, 10);
    assert.equal(loupeLayout(640, 360, 635, 300).left, 430);
    for (const [width, height] of [[320, 240], [500, 140], [640, 360]]) {
        for (const x of [0, width / 2, width - 1]) {
            const { size, left, top } = loupeLayout(width, height, x, 20);
            assert.ok(left >= 0 && left + size <= width && top + size <= height);
            assert.ok(x + 16 < left || x - 16 > left + size);
        }
    }
});

test('the loupe centers the target at 4x and clips the zoomed image to expose the checkerboard', () => {
    const video = { readyState: 2 };
    const bounds = { width: 640, height: 360 };
    const calls = [];
    const context = new Proxy({}, { get: (_, method) => (...args) => calls.push([method, ...args]) });
    const canvas = { width: 400, height: 400, getContext: () => context };
    paintLoupe(canvas, video, 200, bounds, 635, 5, { x: -300, y: -100, factor: 2 });
    assert.deepEqual(calls, [
        ['clearRect', 0, 0, 400, 400], ['save'],
        ['setTransform', 8, 0, 0, 8, 200 - 635 * 8, 200 - 5 * 8],
        ['beginPath'], ['rect', 0, 0, 640, 360], ['clip'],
        ['drawImage', video, -300, -100, 1280, 720], ['restore'],
    ]);
    calls.length = 0;
    paintLoupe(canvas, { readyState: 1 }, 200, bounds, 10, 10, null);
    assert.deepEqual(calls, [['clearRect', 0, 0, 400, 400]]);
});
