const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { test } = require('node:test');
const { initialWindowBounds, rememberWindowState } = require('../src/main/window-position.cjs');

const primary = { workArea: { x: 0, y: 30, width: 1440, height: 900 } };
const left = { workArea: { x: -1280, y: 0, width: 1280, height: 800 } };

test('a resized window near the right edge reopens at its saved position and size', () => {
    const saved = { x: 910, y: 320, width: 500, height: 520 };
    assert.deepEqual(initialWindowBounds(saved, [primary], primary), saved);
});

test('older position-only settings still restore the saved position with the default size', () => {
    const saved = { x: 910, y: 320 };
    assert.deepEqual(initialWindowBounds(saved, [primary], primary), { ...saved, width: 1060, height: 720 });
});

test('a disconnected monitor falls back to the primary monitor', () => {
    const saved = { x: -1150, y: 100, width: 500, height: 520 };
    assert.deepEqual(initialWindowBounds(saved, [primary, left], primary), saved);
    assert.deepEqual(initialWindowBounds(saved, [primary], primary), { ...saved, x: 470, y: 220 });
});

function trackWindow(platform) {
    const window = new EventEmitter();
    const normal = { x: 100, y: 100, width: 1060, height: 720 };
    const observed = { bounds: normal, maximized: false, fullscreen: false, transitioning: false };
    window.getBounds = () => observed.bounds;
    window.getNormalBounds = () => normal;
    window.isFullScreen = () => observed.fullscreen;
    window.isMaximized = () => observed.maximized;
    window.isMinimized = () => false;
    window.isResizable = () => !observed.transitioning && !observed.fullscreen;
    window.isDestroyed = () => false;
    const writes = [];
    const settings = { read: () => normal, write: (key, value) => writes.push({ key, value }) };
    rememberWindowState(window, settings, platform);
    return { window, observed, writes, normal };
}

test('closing immediately after a move or resize saves the final bounds once', () => {
    const { window, observed, writes } = trackWindow('darwin');
    observed.bounds = { x: 910, y: 320, width: 500, height: 520 };
    window.emit('resize');
    window.emit('move');
    window.emit('close');
    window.emit('blur');
    window.emit('closed');

    assert.deepEqual(writes, [{ key: 'window-position', value: observed.bounds }]);
});

test('macOS Fill or Zoom keeps the larger desktop frame instead of the normal frame', () => {
    const { window, observed, writes } = trackWindow('darwin');
    observed.bounds = { ...primary.workArea };
    observed.maximized = true;
    window.emit('resize');
    window.emit('close');

    assert.deepEqual(initialWindowBounds(writes[0].value, [primary], primary), primary.workArea);
});

test('fullscreen preserves the most recent windowed frame, including a fast move before the transition', () => {
    const { window, observed, writes } = trackWindow('darwin');
    const windowed = { x: 135, y: 100, width: 640, height: 540 };
    observed.bounds = windowed;
    window.emit('move');
    observed.bounds = { ...primary.workArea };
    observed.transitioning = true;
    window.emit('blur');
    observed.transitioning = false;
    observed.fullscreen = true;
    window.emit('enter-full-screen');
    window.emit('close');
    observed.fullscreen = false;
    window.emit('leave-full-screen');

    assert.deepEqual(writes.map(({ value }) => value), [windowed, { ...windowed, fullscreen: true }]);
});

test('exiting fullscreen while the window stays open clears the fullscreen preference', () => {
    const { window, observed, writes, normal } = trackWindow('darwin');
    observed.fullscreen = true;
    window.emit('enter-full-screen');
    observed.fullscreen = false;
    window.emit('leave-full-screen');
    window.emit('close');

    assert.deepEqual(writes.map(({ value }) => value), [{ ...normal, fullscreen: true }, normal]);
});

test('Windows native maximization remembers the mode and its underlying normal bounds', () => {
    const { window, observed, writes, normal } = trackWindow('win32');
    observed.bounds = { ...primary.workArea };
    observed.maximized = true;
    window.emit('maximize');
    window.emit('close');

    assert.deepEqual(writes[0].value, { ...normal, maximized: true });
});
