import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import mediaModule from '../src/main/resolve/preview-media.cjs';
import { sourceClock, formatFrameTime, formatSourceTime, rulerTicks } from '../ui/project-editor/source-time.mjs';
import { clickPulsesAtFrame } from '../ui/project-editor/click-preview.mjs';
import { previewTarget, reticlePosition, videoPoint } from '../ui/project-editor/event-layout.mjs';
import { filmGap, thumbnailSlots } from '../ui/project-editor/thumbnail-layout.mjs';
import { defaultShortcuts, shortcutAction, shortcutLabel } from '../ui/shortcuts.mjs';

test('preserves irregular frame positions and limits scrubbing to the first and last frame', () => {
    const starts = Float64Array.from([0.1, 0.21, 0.65, 1.15, 2.45, 2.8]);
    const clock = sourceClock({ fps: 30, frames: 180 }, { starts, end: 3 }, 3.2);
    assert.equal(clock.indexed, true);
    assert.equal(clock.count, 6);
    assert.equal(clock.position(0), 0);
    assert.equal(clock.frameAt(0.5), 1);
    assert.equal(clock.frameAt(0.55), 2);
    assert.equal(clock.frameAt(5), 5);
    assert.equal(clock.nearestFrame(clock.position(3) + 1), 4);
    assert.equal(clock.mediaFrame(clock.seekTime(2)), 2);
    assert.equal(clock.mediaFrame(clock.seekTime(5)), 5);
    const fallback = sourceClock({ fps: 2, frames: 6 }, null, 3);
    assert.equal(fallback.indexed, false);
    assert.equal(fallback.frameAt(1.75), 3);
    assert.equal(formatSourceTime(9.9999, 3), '00:00:10.000');
});

test('labels source frames within each second and shows unlabeled ticks at low density', () => {
    const clock = sourceClock({ fps: 24 }, { starts: [10, 10.3, 10.8, 11, 11.56, 13.61], end: 14 }, 14);
    assert.deepEqual([0, 1, 2, 3, 4, 5].map((frame) => formatFrameTime(clock, frame)), [
        '00:00.000', '00:00.001', '00:00.002', '00:01.000', '00:01.001', '00:03.000',
    ]);
    const long = sourceClock({ fps: 60 }, null, 3700);
    assert.equal(formatFrameTime(long, 3660 * 60 + 12), '61:00.012');
    const sparse = rulerTicks(60, 500);
    const dense = rulerTicks(60, 4000);
    assert.deepEqual(sparse.filter(({ second }) => second).map(({ time }) => time),
        dense.filter(({ second }) => second).map(({ time }) => time));
    assert.equal(sparse.filter(({ second }) => second).length, 61);
    assert.equal(sparse.find(({ time }) => time === 1).label, '');
    assert.equal(dense.find(({ time }) => time === 1).label, '00:01');
    assert.ok(dense.some(({ second }) => !second));
});

test('thumbnail layout keeps pixel spacing and retimes its source samples with zoom', () => {
    const clock = sourceClock({ fps: 24 }, { starts: [0, .35, 1.1, 1.45, 2.4], end: 3 }, 3);
    const fit = thumbnailSlots(clock, 304, 0, 304, 96);
    assert.deepEqual(fit.map(({ left, frame }) => [left, frame]), [[4, 0], [104, 1], [204, 3]]);
    const zoom = thumbnailSlots(clock, 608, 0, 304, 96);
    assert.deepEqual(zoom.map(({ left, frame }) => [left, frame]), [[4, 0], [104, 1], [204, 1], [304, 3], [404, 3]]);
    assert.equal(thumbnailSlots(clock, 608, 400, 208, 96)[0].left, 304);
    const tailSlots = thumbnailSlots(clock, 351, 200, 151, 96);
    const [previous, tail] = tailSlots.slice(-2);
    assert.deepEqual(tail, { left: 304, width: 43, frame: 4, time: clock.seekTime(4) });
    assert.equal(tail.left - (previous.left + previous.width), filmGap);
    assert.equal(351 - (tail.left + tail.width), filmGap);
    assert.equal(thumbnailSlots(clock, 307, 0, 307, 96).length, 3);
    const short = thumbnailSlots(clock, 35, 0, 35, 96);
    assert.deepEqual(short, [{ left: 4, width: 27, frame: 0, time: clock.seekTime(0) }]);
});

test('click effects follow source frames and distinguish single, double and long clicks', () => {
    const clock = sourceClock({ fps: 100 }, null, 2);
    const clicks = ['single', 'double', 'long'].map((variant) => ({ id: variant, variant, frame: 10, point: { x: 1, y: 1 } }));
    clicks[0].style = 'spark';
    const at = (frame) => clickPulsesAtFrame(clicks, clock, frame, 0, 'ring');
    assert.deepEqual(at(9), []);
    assert.deepEqual(at(10).map(({ id, progress }) => [id, progress]), [['single/0', 0], ['double/0', 0], ['long/0', 0]]);
    assert.deepEqual(at(35).map(({ id }) => id), ['single/0', 'double/0', 'double/0.19', 'long/0']);
    assert.deepEqual(at(90).map(({ id }) => id), ['long/0']);
    assert.ok(at(20)[0].layers.some(({ name }) => name === 'Diamond'));
    assert.ok(at(20)[1].layers.some(({ name }) => name === 'Ring'));
    assert.deepEqual(at(100), []);
});

test('click preview combines each appearance override with the project settings', () => {
    const clock = sourceClock({ fps: 30 }, null, 2);
    const click = { id: 'preview', variant: 'single', frame: 2, point: { x: 10, y: 10 }, appearance: { alpha: 35 } };
    const [pulse] = clickPulsesAtFrame([click], clock, 5, 0, 'expand', { size: 150, color: '#FF8040', softEdge: .01 });
    assert.deepEqual(pulse.appearance, { size: 150, color: '#FF8040', alpha: 35, softEdge: .01 });
    assert.deepEqual(pulse.layers.at(-1).color, [255, 128, 64]);
});

test('serves byte ranges for an authorized clip and revokes its preview URL', async (t) => {
    const directory = await mkdtemp(path.join(tmpdir(), 'screenflow-media-'));
    t.after(() => rm(directory, { recursive: true, force: true }));
    const filename = path.join(directory, 'clip.mp4');
    await writeFile(filename, 'abcdefghij');
    const media = mediaModule.createPreviewMedia();
    const { token, url } = await media.open({ 'File Path': filename, FPS: '30', Frames: '15' });
    const get = (range) => media.serve(new Request(url, { headers: { range } }));
    const partial = get('bytes=3-5');
    assert.equal(partial.status, 206);
    assert.equal(partial.headers.get('content-range'), 'bytes 3-5/10');
    assert.equal(await partial.text(), 'def');
    assert.equal(await get('bytes=-3').text(), 'hij');
    assert.equal(get('bytes=10-').status, 416);
    assert.equal(media.serve(new Request(url, { method: 'HEAD' })).headers.get('content-length'), '10');
    media.close(token);
    assert.equal(get('bytes=0-').status, 404);
});

test('editor shortcut bindings are distinct and only frame movement repeats', () => {
    const bindings = Object.values(defaultShortcuts).map(({ key, primary = false, shift = false }) => `${key}:${primary}:${shift}`);
    assert.equal(new Set(bindings).size, bindings.length);
    const key = { ctrlKey: false, metaKey: false, shiftKey: false, repeat: true };
    assert.equal(shortcutAction({ ...key, key: 'ArrowRight' }, 'darwin'), 'nextFrame');
    assert.equal(shortcutAction({ ...key, key: 'ArrowLeft', shiftKey: true }, 'win32'), 'previousSecond');
    assert.equal(shortcutAction({ ...key, key: 'i' }, 'win32'), undefined);
    assert.equal(shortcutAction({ ...key, key: 'f', repeat: false }, 'darwin'), 'zoomFit');
    assert.equal(shortcutAction({ ...key, key: 'Delete' }, 'darwin'), undefined);
    assert.equal(shortcutAction({ ...key, key: 'Delete', repeat: false }, 'darwin'), 'removeEvent');
    assert.equal(shortcutAction({ ...key, key: 'Backspace', repeat: false }, 'win32'), 'removeEvent');
    const target = { closest: () => null, ownerDocument: { activeElement: { closest: () => ({}) } } };
    assert.equal(shortcutAction({ ...key, key: 'Backspace', repeat: false, target }, 'darwin'), undefined);
    assert.equal(shortcutAction({ ...key, key: 'f', repeat: false, target }, 'darwin'), undefined);
    assert.equal(shortcutAction({ ...key, key: ' ', repeat: false }, 'darwin'), 'togglePlayback');
    assert.equal(shortcutAction({ ...key, key: ' ', repeat: false, target }, 'win32'), undefined);
    assert.equal(shortcutAction({ ...key, key: ' ', shiftKey: true }, 'darwin'), undefined);
    assert.equal(shortcutLabel('togglePlayback', 'darwin'), 'Space');
});

test('hidden clicks produce no preview pulses even for double clicks and reduced motion', () => {
    const clock = sourceClock({ fps: 100 }, null, 2);
    const click = { id: 'hidden', variant: 'double', frame: 10, point: { x: 1, y: 1 }, showClick: false };
    for (const reduced of [true, false]) {
        assert.deepEqual(clickPulsesAtFrame([click], clock, 35, 0, 'ring', {}, reduced), []);
    }
});

test('a paused preview uses the selected target independently of event timing', () => {
    const point = { x: 1500, y: 800 };
    for (const event of [
        { type: 'zoom', frame: 100, durationFrames: 30, point },
        ...['single', 'double', 'long'].map(variant => ({ type: 'click', variant, frame: 250, point })),
    ]) {
        assert.equal(previewTarget(event, false, false), point);
        assert.equal(previewTarget(event, true, false), null);
        assert.equal(previewTarget(event, false, true), null);
    }
    assert.equal(previewTarget(null, false, false), null);
    assert.equal(previewTarget({ type: 'voiceover', frame: 100 }, false, false), null);
});

test('the reticle maps back to the event raster and points toward cropped targets', () => {
    const bounds = { width: 640, height: 360, left: 0, top: 0 };
    const raster = { width: 1920, height: 1080 };
    const point = { x: 1500, y: 800 };
    const { x, y, angle } = reticlePosition(point, bounds, raster, null);
    assert.equal(angle, null);
    assert.deepEqual(videoPoint(bounds, raster, x, y), point);
    const crop = { factor: 2, x: 0, y: 0 };
    const edge = reticlePosition(point, bounds, raster, crop);
    assert.equal(edge.x, 620);
    assert.equal(edge.y, 340);
    assert.ok(edge.angle > 0 && edge.angle < Math.PI / 2);
    assert.deepEqual(point, { x: 1500, y: 800 });
});

test('positioning on an exact pixel boundary does not round down to the previous row', () => {
    const bounds = { width: 640, height: 360, left: 0, top: 0 };
    assert.deepEqual(videoPoint(bounds, bounds, 320, 230), { x: 320, y: 230 });
});
