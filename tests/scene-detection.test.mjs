import assert from 'node:assert/strict';
import { test } from 'node:test';
import { collectTransitions, locateTransition, sceneWidth, sceneHeight } from '../ui/build/scene-detection.mjs';

function frame(color, cursor = -1) {
    const pixels = new Uint8ClampedArray(sceneWidth * sceneHeight * 4);
    for (let offset = 0; offset < pixels.length; offset += 4) {
        pixels.set(offset / 4 === cursor ? [255, 255, 255, 255] : [...color, 255], offset);
    }
    return pixels;
}

function screenScroll(shift) {
    const pixels = new Uint8ClampedArray(sceneWidth * sceneHeight * 4);
    for (let y = 0; y < sceneHeight; y += 1) {
        const row = y + shift;
        const color = (row * (row + 12) * 31) % 255;
        pixels.fill(color, y * sceneWidth * 4, (y + 1) * sceneWidth * 4);
    }
    return pixels;
}

function transitions(frames) {
    const scan = collectTransitions();
    frames.forEach((pixels, index) => scan.add({ time: index / 5, pixels }));
    return scan.finish();
}

test('scene candidates identify a lasting screen change and skip cursor motion, flashes and vertical scrolling', () => {
    const normal = frame([48, 50, 64]);
    const changed = frame([205, 194, 166]);
    assert.deepEqual(transitions([normal, frame([48, 50, 64], 17), normal, changed, changed, changed]), [{ from: 0.2, to: 0.8 }]);
    assert.deepEqual(transitions([normal, normal, changed, normal, normal]), []);
    const before = screenScroll(0);
    const after = screenScroll(5);
    assert.deepEqual(transitions([before, before, before, after, after, after]), []);
});

test('refinement returns the presentation timestamp of the first frame after a hard cut', async () => {
    const before = frame([40, 50, 70]);
    const after = frame([145, 45, 80]);
    const time = await locateTransition([
        { time: 1.23, pixels: before }, { time: 1.241, pixels: before },
        { time: 1.28, pixels: after }, { time: 1.31, pixels: after },
    ]);
    assert.equal(time, 1.28);
});

test('a dark screen with a broad low-contrast layout change still produces a candidate', () => {
    const before = frame([24, 27, 35]);
    const after = before.slice();
    for (let y = 6; y < 31; y += 1) {
        for (let x = 7; x < 89; x += 1) {
            if (x % 18 < 4 || y % 9 < 2) continue;
            after.set([34, 39, 50], (y * sceneWidth + x) * 4);
        }
    }
    assert.equal(transitions([before, before, before, after, after, after]).length, 1);
});
