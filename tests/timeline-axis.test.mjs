import test from 'node:test';
import assert from 'node:assert/strict';
import { timelineAxis, trimPointerTime, trimScrollSpace, committedScale } from '../ui/project-editor/timeline-axis.mjs';
import { outputClock, sourceClock, rulerTicks } from '../ui/project-editor/source-time.mjs';
import { sequenceSources, sequencePlayback, sequenceRetimePicture } from '../ui/project-editor/sequence-time.mjs';
import { eventLanes, markerBox, nextEventAtPlayhead } from '../ui/project-editor/event-layout.mjs';
import { trimRetime } from '../ui/project-editor/retime-placement.mjs';
import { expandCut } from '../ui/project-editor/cut-clock.mjs';
import { timelineStops } from '../ui/project-editor/timeline-navigation.mjs';
import { draftVoiceoverEndAnchor, draftVoiceoverSpan, pickSnap, sourceSnapPoints } from '../ui/project-editor/timeline-snapping.mjs';

const source = sourceClock({ fps: 10, frames: 100 }, null, 10);
const freeze = { id: 'hold', type: 'retime', mode: 'freeze', frame: 20, durationMs: 1000 };
const hold = (durationMs) => ({ ...freeze, durationMs });
const playback = (...events) => outputClock(source, events, 10, undefined, true);
const clock = playback(freeze);
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-7, `${actual} != ${expected}`);
const clicks = [10, 80, 90].map((frame) => ({ type: 'click', id: String(frame), frame }));

function clickPositions({ shown, pixels }) {
    const { markers, lanes } = eventLanes(clicks, shown, pixels);
    assert.equal(lanes, 1);
    return markers.map(({ position, span }) => {
        const box = markerBox(position, span, pixels, 'click');
        return box.left + box.width / 2;
    });
}

test('two clicks beyond the old end stay separated during a freeze trim and return on cancel', () => {
    const preview = timelineAxis(clock, playback(hold(4000)), 1100, 1);
    assert.equal(preview.shown.duration, 14);
    assert.equal(preview.pixels, 1400);
    assert.deepEqual(clickPositions(preview), [100, 1200, 1300]);
    assert.deepEqual(clickPositions(timelineAxis(clock, null, 1100, 1)), [100, 900, 1000]);
    assert.equal(clock.duration, 11);
});

test('the ruler, zoom, voiceover and marker use the same extended output grid', () => {
    const { shown, pixels } = timelineAxis(clock, playback(hold(4000)), 550, 2);
    const zoom = { type: 'zoom', id: 'z', frame: 80, durationFrames: 5 };
    const voice = { type: 'voiceover', id: 'v', frame: 90 };
    const durations = new Map([['v', 1.5]]);
    const { markers } = eventLanes([zoom, voice], shown, pixels, durations);
    close(markers[0].span, 50);
    close(markers[1].span, 100);
    close(markers[1].position * pixels, 1300);
    assert.equal(shown.position(90), 13);
    assert.equal(shown.frameAt(13), 90);
    assert.equal(rulerTicks(shown.duration, pixels, 12, 15).at(-1).time, 14);
    assert.equal(sourceSnapPoints(shown, [{ id: 'm', frame: 90 }], [], durations)[0].time, 13);
});

test('pointer motion uses the initial grid across repeated extension, reversal and horizontal scrolling', () => {
    const trim = { x: 250, left: 50, time: 3, pixelsPerSecond: 100 };
    for (const [x, left, ms] of [[550, 50, 4000], [550, 950, 13000], [550, 950, 13000], [200, 50, 500], [250, 50, 1000]]) {
        const time = trimPointerTime(trim, x, left);
        const edit = trimRetime(clock, playback(), [freeze], freeze, 'end', time, false);
        assert.equal(edit.durationMs, ms);
        const draft = playback(hold(ms));
        const axis = timelineAxis(clock, draft, 550, 2, trim);
        close(axis.pixels, (10 + ms / 1000) * 100);
        close(axis.shown.eventEnd(freeze) * axis.pixelsPerSecond - left, x);
    }
    assert.equal(trimPointerTime(trim, -400, 0), 0);
});

test('a pending save cannot apply the duration ratio twice and zoom stays within the saved view limits', () => {
    const draft = playback(hold(4000));
    const trim = { pixelsPerSecond: 100 };
    const before = timelineAxis(clock, draft, 550, 2, trim);
    const during = timelineAxis(draft, draft, 550, 2, trim);
    assert.equal(during.pixels, before.pixels);
    const scale = committedScale(during.pixels, 550);
    close(timelineAxis(draft, null, 550, scale).pixels, before.pixels);
    assert.equal(committedScale(500, 550), 1);
    assert.equal(committedScale(50000, 550), 32);
});

test('near the last frame there is scroll room even before rounding produces a new frame or second', () => {
    const trim = { extend: true, pixelsPerSecond: 1000, x: 990, time: 10.9, left: 9900 };
    for (const shift of [false, true]) {
        const space = trimScrollSpace(trim, 11000, 1100, 9900, shift, 10);
        const next = trimPointerTime(trim, trim.x, trim.left + space);
        assert.ok(next > trim.time + (shift ? 1 : .1));
    }
    assert.equal(trimScrollSpace({ ...trim, extend: false }, 7000, 1100, 8000, false, 10), 2100);
});

test('snap threshold remains eight pixels while the preview is much longer or shorter', () => {
    for (const duration of [100, 1000, 30000]) {
        const axis = timelineAxis(clock, playback(hold(duration)), 550, 2);
        const snap = (dx) => pickSnap([{ time: 5 }], [{ edge: 'end', time: 5 + dx / 100 }],
            axis.pixelsPerSecond, null, freeze.id, () => true);
        assert.ok(snap(7));
        assert.equal(snap(9), null);
    }
});

test('speed trims lengthen and shorten the output while keeping unaffected click spacing', () => {
    for (const speed of [50, 100, 200]) {
        const item = { id: 's', type: 'retime', mode: 'slowdown', frame: 20, durationFrames: 10, speed };
        const before = playback(item);
        const edit = trimRetime(before, playback(), [item], item, 'end', 2 + 400 / speed, false);
        assert.equal(edit.durationFrames, 40);
        const axis = timelineAxis(before, playback({ ...item, ...edit }), before.duration * 100, 1);
        const delta = 400 / speed - 4;
        close(axis.pixels, (10 + delta) * 100);
        const positions = clickPositions(axis);
        close(positions[0], 100);
        close(positions[1], (8 + delta) * 100);
        close(positions[2] - positions[1], 100);
    }
});

test('stacked freezes preserve offsets and a following expanded cut remains aligned', () => {
    const other = { ...freeze, id: 'second', holdOrder: 1 };
    const cut = { type: 'retime', mode: 'cut', id: 'cut', frame: 50, durationFrames: 10 };
    const expanded = (ms) => expandCut(playback(hold(ms), other, cut), source, cut);
    const axis = timelineAxis(expanded(1000), expanded(4000), 1200, 1);
    assert.equal(axis.pixels, 1500);
    assert.equal(axis.shown.position(20, 5), 2.5);
    assert.equal(axis.shown.eventPosition(other), 6);
    assert.equal(axis.shown.eventPosition(cut), 10);
    assert.equal(axis.shown.eventEnd(cut), 11);
    assert.deepEqual(clickPositions(axis), [100, 1300, 1400]);
});

test('a freeze in the first clip shifts the second clip and its events at mixed frame rates', () => {
    const clips = ['a', 'b'].map((id) => ({ id, clipKey: id }));
    const sequence = sequenceSources(clips, new Map([
        ['a', { media: { frames: 50, fps: 10 } }], ['b', { media: { frames: 100, fps: 20 } }],
    ]));
    const shown = (ms) => sequencePlayback(sequence, sequenceRetimePicture(sequence, [hold(ms)]));
    const axis = timelineAxis(shown(1000), shown(4000), 1100, 1);
    assert.equal(axis.pixels, 1400);
    assert.equal(axis.shown.position(50), 9);
    assert.equal(axis.shown.position(130), 13);
    assert.equal(axis.shown.frameAt(13), 130);
});

test('click diamonds stay centered even where the track clips them', () => {
    for (const position of [0, .005, .5, .995, 1]) {
        const box = markerBox(position, 0, 100, 'click');
        assert.equal(box.width, 26);
        close(box.left + box.width / 2, position * 100);
    }
});

test('selection cycles through point and duration events at the playhead', () => {
    const click = clicks[0];
    const zoom = { type: 'zoom', id: 'zoom', frame: 5, durationFrames: 10 };
    const voice = { type: 'voiceover', id: 'voice', frame: 9 };
    const durations = new Map([[voice.id, 1]]);
    const next = (frame, selected) => nextEventAtPlayhead([voice, zoom, click], playback(), frame, 0, durations, selected);
    assert.equal(next(10), click);
    assert.equal(next(10, click), zoom);
    assert.equal(next(10, zoom), voice);
    assert.equal(next(10, voice), click);
    assert.equal(next(11), zoom);
    assert.equal(next(15), voice);
    assert.equal(next(19), undefined);
});

test('selection distinguishes offsets within a freeze and cycles past an expanded cut', () => {
    const click = { type: 'click', id: 'click', frame: 20, retimeOffset: 3 };
    assert.equal(nextEventAtPlayhead([freeze, click], clock, 20, 2), freeze);
    assert.equal(nextEventAtPlayhead([freeze, click], clock, 20, 3), click);
    const cut = { type: 'retime', mode: 'cut', id: 'cut', frame: 50, durationFrames: 10 };
    const after = { ...click, frame: 60, retimeOffset: 0 };
    const collapsed = playback(cut);
    assert.equal(nextEventAtPlayhead([after, cut], collapsed, 60, 0, null, after), cut);
    assert.equal(nextEventAtPlayhead([after, cut], expandCut(collapsed, source, cut), 60, 0, null, cut), after);
});

test('draft voiceovers start at the cue and expose both visible edges at each scale', () => {
    const axis = playback();
    const voice = { id: 'draft', type: 'voiceover', frame: 50, text: '' };
    const durations = new Map();
    for (const rate of [100, 210, 420]) {
        const width = axis.duration * rate;
        const [{ position, span }] = eventLanes([voice], axis, width, durations).markers;
        const box = markerBox(position, span, width, voice.type);
        assert.deepEqual(box, { left: 5 * rate, width: 42 });
        const points = sourceSnapPoints(axis, [], [voice], durations, rate);
        assert.equal(points.length, 2);
        close(points[0].time * rate, box.left);
        close(points[1].time * rate, box.left + box.width);
        assert.deepEqual(timelineStops(axis, points), timelineStops(axis, points.slice(0, 1)));
        const seconds = draftVoiceoverSpan(voice, durations, rate);
        const anchor = draftVoiceoverEndAnchor(axis, 5, seconds);
        close(axis.position(anchor.frame), rate === 100 ? 4.6 : 5 - seconds);
        assert.equal(draftVoiceoverEndAnchor(axis, seconds / 2, seconds), null);
    }
    durations.set(voice.id, 1);
    assert.equal(draftVoiceoverSpan(voice, durations, 100), 0);
    assert.deepEqual(sourceSnapPoints(axis, [], [voice], durations, 100).map(p => p.time), [5, 6]);
});

test('the last draft is clipped at the timeline end without shifting its cue', () => {
    const axis = playback();
    const voice = { id: 'last', type: 'voiceover', frame: 99, text: 'Script' };
    const points = sourceSnapPoints(axis, [], [voice], new Map(), 100);
    assert.deepEqual(points.map(p => p.time), [9.9, 10]);
    assert.deepEqual(markerBox(.99, 0, 1000, voice.type), { left: 990, width: 10 });
});
