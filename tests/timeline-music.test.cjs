const assert = require('node:assert/strict');
const { test } = require('node:test');
const { normalizeProjectMusic, readProjectMusic } = require('../src/project-music.cjs');
const { duckingKeyframes, volumeAutomationXml } = require('../src/main/resolve/timeline-volume.cjs');

const defaults = normalizeProjectMusic({ ducking: true });

test('overlapping language voiceovers keep a single ducked interval in output frames', () => {
    const tracks = [{ lanes: [[{ start: 26, end: 61 }]] }, { lanes: [[{ start: 48, end: 74 }]] }];
    assert.deepEqual(duckingKeyframes(defaults, tracks, 30, 120), [
        [0, -18], [14, -18], [23, -30], [80, -30], [101, -18], [119, -18],
    ]);
});

test('envelopes preserve partial ramps at the clip start and never extend past a short song', () => {
    const music = normalizeProjectMusic({ ...defaults, attack: 0.6 });
    const tracks = [{ lanes: [[{ start: 0, end: 35 }, { start: 90, end: 120 }]] }];
    assert.deepEqual(duckingKeyframes(music, tracks, 30, 24), [[0, -26], [6, -30], [23, -30]]);
    assert.deepEqual(duckingKeyframes(defaults, [{ lanes: [[{ start: 80, end: 100 }]] }], 30, 24), []);
    assert.deepEqual(duckingKeyframes({ ...music, ducking: false }, tracks, 30, 24), []);
});

test('music starting over the intro shifts the ducking envelope to the voiceover in the main video', () => {
    const tracks = [{ lanes: [[{ start: 10, end: 40 }]] }];
    assert.deepEqual(duckingKeyframes(defaults, tracks, 30, 180, 40), [
        [0, -18], [38, -18], [47, -30], [86, -30], [107, -18], [179, -18],
    ]);
});

test('music settings require a positive trim fade and preserve signed offsets', () => {
    assert.equal(defaults.fadeOut, 1.5);
    assert.equal(readProjectMusic({ ...defaults, fadeOut: 0 }), null);
    assert.equal(readProjectMusic({ ...defaults, duckedVolume: -5 }), null);
    assert.equal(normalizeProjectMusic({ ...defaults, startOffset: -1.26 }).startOffset, -1.3);
});

test('old music settings default to playing once, and repeat is a boolean', () => {
    const { repeat, ...legacy } = defaults;
    assert.equal(repeat, false);
    assert.equal(readProjectMusic(legacy).repeat, false);
    assert.equal(readProjectMusic({ ...legacy, repeat: true }).repeat, true);
    assert.equal(readProjectMusic({ ...legacy, repeat: 'true' }), null);
});

test('music interchange uses NTSC frame durations and preserves keyframes as volume changes', () => {
    const xml = volumeAutomationXml({
        source: '/tmp/tone & sound.wav', name: 'Test Music', fps: 29.97, length: 60,
        keyframes: [[0, -18], [3, -30]],
    });
    assert.match(xml, /frameDuration="1001\/30000s"/);
    assert.match(xml, /tone%20&amp;%20sound\.wav/);
    assert.match(xml, /time="3003\/30000s" value="-30.00000dB"/);
});
