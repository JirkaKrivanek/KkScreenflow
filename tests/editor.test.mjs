import { timelineStops, neighboringStop } from '../ui/project-editor/timeline-navigation.mjs';
import { expandCut } from '../ui/project-editor/cut-clock.mjs';
import { createTimingValidation } from '../src/main/projects/timing-validation.cjs';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import editor from '../src/main/projects/editor.cjs';
import projects from '../src/main/projects/projects.cjs';
import pickerState from '../src/main/resolve/picker-state.cjs';
import projectEvents from '../src/project-event.cjs';
import retimeEvents from '../src/retime-event.cjs';
import { createRetimePlacement, placeRetime, trimRetime } from '../ui/project-editor/retime-placement.mjs';
import projectMarkers from '../src/project-markers.cjs';
import zoomEvents from '../src/zoom-event.cjs';
import deviceFrames from '../src/device-frame.cjs';
import projectMusic from '../src/project-music.cjs';
import projectDucking from '../src/project-ducking.cjs';
import projectOutput from '../src/project-output.cjs';
import { draggedPlayheadAnchor, editOutputZoom, framesForDuration, outputClock, outputGrid, sourceClock, trimSourceRange } from '../ui/project-editor/source-time.mjs';
import { placeZoom, trimZoom, zoomInsertionAt, zoomMoveGaps, zoomPlacementAxis } from '../ui/project-editor/zoom-placement.mjs';
import { zoomAtFrame, zoomTransform } from '../ui/project-editor/zoom-preview.mjs';
import { draggedValue } from '../ui/project-editor/numeric-drag.mjs';
import durableHistory from '../src/main/projects/edit-history.cjs';
import { retainedBins, visibleRows, scrollAnchors } from '../ui/project-editor/media-tree.mjs';
import { shortcutAction, shortcutLabel } from '../ui/shortcuts.mjs';
import { eventDurationLabel, eventJumpAnchor, eventLanes, eventTracks, fitPicture, longestVoiceovers, markerBox, rasterSize, videoPoint } from '../ui/project-editor/event-layout.mjs';
import { voiceoverCues } from '../ui/project-editor/preview-audio.mjs';
import { nearestBoundary, pickSnap, sourceSnapPoints, snapPointsWithPlayhead, voiceoverJoinAnchor } from '../ui/project-editor/timeline-snapping.mjs';
import { sequenceSources, sequenceTiming, sequencePlayback, storeSequenceItem } from '../ui/project-editor/sequence-time.mjs';

test('sequence preview and edit coordinates agree on clip boundaries across frame rates', () => {
    const a = { id: 'a', clipKey: 'original', resolution: '640x360' };
    const b = { id: 'b', clipKey: randomUUID(), resolution: '800x600' };
    const media = new Map([
        ['a', { media: { frames: 30, fps: 30 } }],
        ['b', { media: { frames: 48, fps: 24 } }],
    ]);
    const click = { id: randomUUID(), type: 'click', variant: 'single', frame: 28, point: { x: 319, y: 179 } };
    const marker = { id: randomUUID(), frame: 4, clipKey: b.clipKey, note: '', highlighted: false };
    const sources = sequenceSources([a, b], media);
    const { picture, events, markers } = sequenceTiming(sources, [click], [marker]);
    const clock = sequencePlayback(sources, picture);
    assert.equal(clock.duration, 3);
    assert.deepEqual(clock.anchorAt(1), { frame: 30, retimeOffset: 0 });
    assert.equal(sources.seekTime(30), sources.clips[1].clock.seekTime(0));
    assert.equal(markers[0].frame, 34);
    const moved = storeSequenceItem({ ...events[0], frame: clock.anchorAt(1).frame }, picture, clock.fps, click, events[0]);
    assert.deepEqual(moved, { ...click, clipKey: b.clipKey, frame: 0, point: { x: 399, y: 299 } });
    assert.equal(storeSequenceItem({ ...events[0], type: 'zoom', durationFrames: 3 }, picture, clock.fps), null);
    const reordered = sequenceTiming(sequenceSources([b, a], media), [click, moved], [marker]);
    assert.equal(reordered.events[0].frame, 0);
    assert.equal(reordered.events[1].frame, 76);
    assert.equal(reordered.markers[0].frame, 4);
});

test('allows an approved source change, keeps existing events, and rejects stale edits', async (t) => {
    const parent = await mkdtemp(path.join(tmpdir(), 'screenflow-editor-'));
    t.after(() => rm(parent, { recursive: true, force: true }));
    const { directory } = await projects.createProject(parent, 'Example', 'First version');
    const manifest = path.join(directory, 'v1', 'version.json');
    const data = JSON.parse(await readFile(manifest, 'utf8'));
    data.data.events.push({ type: 'click', frame: 15 });
    await writeFile(manifest, JSON.stringify(data));

    const source = { poolId: 'pool', id: 'clip', name: 'Capture.mov' };
    const sourceAudio = projectDucking.normalizeDucking();
    assert.equal(sourceAudio.normalVolume, 0);
    assert.equal(sourceAudio.duckedVolume, projectMusic.normalizeProjectMusic().duckedVolume);
    assert.deepEqual(await editor.loadEditor(directory, 'v1'), {
        source: null, hasEvents: true, events: [], markers: [], languages: ['en', 'cs'], clickStyle: 'expand',
        cursor: { enabled: false, shape: 'circle', timeout: 2, moveDelay: 1, hideBetweenClicks: true },
        clickAppearance: { size: 100, color: '#C0C0C0', alpha: 80, softEdge: .01 },
        frame: deviceFrames.normalizeDeviceFrame(),
        music: projectMusic.normalizeProjectMusic(),
        sourceAudio,
        output: projectOutput.normalizeProjectOutput(),
    });
    await assert.rejects(editor.saveSourceClip(directory, 'v1', { expected: null, source }), { code: 'source-has-events' });
    await editor.saveSourceClip(directory, 'v1', { expected: null, source, allowExistingEvents: true });
    assert.equal((await editor.loadEditor(directory, 'v1')).source.id, 'clip');
    await assert.rejects(editor.saveSourceClip(directory, 'v1', { expected: null, source: null, allowExistingEvents: true }), { code: 'source-edit-conflict' });
    await editor.saveSourceClip(directory, 'v1', { expected: source, source: null, allowExistingEvents: true });
    assert.equal((await editor.loadEditor(directory, 'v1')).source, null);
    assert.deepEqual(JSON.parse(await readFile(manifest, 'utf8')).data.events, data.data.events);
});

test('stores clicks in the selected version and rejects overwriting a changed event', async (t) => {
    const parent = await mkdtemp(path.join(tmpdir(), 'screenflow-clicks-'));
    t.after(() => rm(parent, { recursive: true, force: true }));
    const { directory } = await projects.createProject(parent, 'Example', 'First version');
    const source = { poolId: 'pool', id: 'clip', name: 'Capture.mov' };
    const single = {
        id: '12345678-4321-4321-4321-123456789012',
        type: 'click', variant: 'single', frame: 9, point: { x: 42, y: 58 },
    };
    const next = { ...single, variant: 'double', point: { x: 3, y: 5 } };
    const save = (expected, event) => editor.saveEvent(directory, 'v1', { id: single.id, expected, event });
    await assert.rejects(save(null, single), { code: 'missing-event-source' });
    await editor.saveSourceClip(directory, 'v1', { expected: null, source });
    assert.deepEqual((await save(null, single)).events, [single]);
    assert.deepEqual((await save(single, next)).events, [next]);
    await assert.rejects(save(single, null), { code: 'event-edit-conflict' });
    assert.deepEqual((await editor.loadEditor(directory, 'v1')).events, [next]);
    await assert.rejects(save(next, { ...next, point: { x: -1, y: 5 } }), { code: 'invalid-event' });
    await save(next, null);
    assert.deepEqual((await editor.loadEditor(directory, 'v1')).events, []);
});

test('maps preview coordinates to source pixels and gives overlapping events separate lanes', () => {
    const display = { width: 1920, height: 1080 };
    const raster = rasterSize('3840 x 2160', display);
    const fit = fitPicture(400, 400, display);
    assert.deepEqual(fit, { left: 0, top: 87.5, width: 400, height: 225 });
    assert.deepEqual(videoPoint(fit, raster, 200, 200), { x: 1920, y: 1080 });
    assert.deepEqual(videoPoint(fit, raster, 430, 50), { x: 3839, y: 0 });
    const layout = eventLanes([{ id: 'first', frame: 15 }, { id: 'second', frame: 15 }, { id: 'third', frame: 30 }],
        { count: 60, duration: 2, position: (frame) => frame / 30 }, 400);
    assert.equal(layout.lanes, 2);
    assert.deepEqual(layout.markers.map(({ lane, position }) => [lane, position]), [[0, .25], [1, .25], [0, .5]]);
});

test('timeline moves stay inside the source and zoom events share a single nonempty track', () => {
    const click = { id: 'click', type: 'click', frame: 15 };
    const zoomIn = { id: 'zoom-in', type: 'zoom', frame: 15, durationFrames: 5 };
    const zoomOut = { id: 'zoom-out', type: 'zoom', frame: 30, durationFrames: 5 };
    const events = [zoomIn, zoomOut, click];
    assert.equal(projectEvents.shiftedFrame(click, -20, 60, events), 0);
    assert.equal(projectEvents.shiftedFrame(click, 183, 60, events), 59);
    assert.equal(projectEvents.shiftedFrame(click, 16, 60, events), 16);
    assert.ok(projectEvents.containsFrame(click, 15));
    assert.ok(!projectEvents.containsFrame(click, 16));
    const timing = { count: 60, duration: 2, position: (frame) => frame / 30, boundary: (frame) => frame / 30 };
    const tracks = eventTracks(events, timing, 300);
    assert.deepEqual(tracks.map(({ track, markers }) => [track, markers.map(({ event }) => event.id)]), [
        ['clicks', ['click']], ['zooms', ['zoom-in', 'zoom-out']],
    ]);
    assert.deepEqual(eventTracks([], timing, 300), []);
});

test('duration markers share a lane across joins and small gaps and stack when they overlap', () => {
    const clock = sourceClock({ fps: 10, frames: 100 }, null, 10);
    const width = 100;
    const zoom = (id, frame, durationFrames) => ({ id, frame, durationFrames, type: 'zoom' });
    const overlap = zoom('overlap', 15, 2);
    const events = [zoom('first', 10, 10), overlap, zoom('middle', 20, 1), zoom('last', 21, 9), zoom('gap', 31, 5)];
    const { markers, lanes } = eventLanes(events, clock, width);
    assert.equal(lanes, 2);
    assert.deepEqual(markers.map(({ lane, compactStart, compactEnd }) => [lane, compactStart, compactEnd]), [
        [0, false, true], [1, false, false], [0, true, true], [0, true, true], [0, true, false],
    ]);

    for (const trackWidth of [width, 4000]) {
        const laidOut = eventLanes(events, clock, trackWidth).markers;
        const snapPoints = sourceSnapPoints(clock, [], events, new Map());
        for (const { position, span, event, compactStart, compactEnd } of laidOut) {
            const box = markerBox(position, span, trackWidth, event.type, compactStart, compactEnd);
            const [start, end] = snapPoints.filter(({ itemId }) => itemId === event.id)
                .map(({ time }) => time / clock.duration * trackWidth);
            assert.ok(Math.abs(box.left - start) < 1e-8);
            assert.ok(Math.abs(box.left + box.width - end) < 1e-8);
        }
    }
});

test('speed changes one output frame apart share a lane when endpoint padding would collide', () => {
    const source = sourceClock({ fps: 30, frames: 300 }, null, 10);
    const first = { id: 'first', type: 'slowdown', frame: 30, durationFrames: 100, speed: 80 };
    const second = { id: 'second', type: 'slowdown', frame: 131, durationFrames: 80, speed: 125 };
    const events = [first, second];
    const clock = outputClock(source, events, 30);
    const width = clock.picture.duration * 15;
    assert.ok(Math.abs(clock.eventPosition(second) - clock.eventEnd(first) - 1 / 30) < 1e-8);
    const layout = eventLanes(events, clock, width);
    assert.equal(layout.lanes, 1);
    assert.deepEqual(layout.markers.map(({ compactStart, compactEnd }) => [compactStart, compactEnd]), [
        [false, true], [true, false],
    ]);
});

test('voiceover markers and preview use current recordings in the selected languages', () => {
    const clock = sourceClock({ fps: 10, frames: 40 }, null, 4);
    const events = [
        { id: 'first', type: 'voiceover', frame: 5 },
        { id: 'second', type: 'voiceover', frame: 12 },
        { id: 'draft', type: 'voiceover', frame: 30 },
    ];
    const recordings = {
        'first/en': { duration: 1 },
        'first/cs': { duration: 75, current: false },
        'first/de': { duration: 3, current: true },
        'second/en': { duration: 2.25 },
        'second/cs': { duration: 0.9, current: true },
    };
    const durations = longestVoiceovers(recordings, ['en', 'cs']);
    const [{ markers }] = eventTracks(events, clock, 400, durations);

    assert.deepEqual(markers.map(({ voiceoverDuration, span, lane }) => [voiceoverDuration, span, lane]), [
        [1, 100, 0],
        [2.25, 225, 1],
        [0, 0, 0],
    ]);
    const [preview] = voiceoverCues(events, recordings, 'cs', clock);
    assert.deepEqual(preview, { id: 'second', language: 'cs', start: 1.2, end: 2.1 });
    const snapPoints = sourceSnapPoints(clock, [], events, durations);

    for (const width of [80, 400]) {
        const { markers } = eventLanes(events, clock, width, durations);
        for (const { event, position, span, compactStart, compactEnd } of markers) {
            const box = markerBox(position, span, width, event.type, compactStart, compactEnd);
            if (event.id === 'draft') {
                assert.equal(box.left, width * .75);
                assert.equal(box.width, Math.min(42, width - box.left));
                continue;
            }
            const [start, end] = snapPoints.filter(({ itemId }) => itemId === event.id).map(({ time }) => time);
            assert.ok(Math.abs(box.left - start / clock.duration * width) < 1e-8);
            assert.ok(Math.abs(box.left + box.width - end / clock.duration * width) < 1e-8);
            if (event.id === preview.id) {
                assert.equal(start, preview.start);
                assert.ok(end > preview.end);
            }
        }
    }
});

test('event headers format source ranges and recorded audio with a three-digit frame field', () => {
    const clock = sourceClock({ fps: 30, frames: 180 }, null, 6);
    assert.equal(eventDurationLabel({ type: 'zoom', frame: 120, durationFrames: 60 }, clock, 30), '00:02.000');
    assert.equal(eventDurationLabel({ type: 'slowdown', frame: 30, durationFrames: 12, speed: 50 }, clock, 30), '00:00.012');
    assert.equal(eventDurationLabel({ type: 'freeze', durationMs: 1250 }, clock, 24), '00:01.006');
    assert.equal(eventDurationLabel({ type: 'voiceover' }, clock, 24, 72.25), '01:12.006');
    assert.equal(eventDurationLabel({ type: 'voiceover' }, clock, 24), '');
    assert.equal(eventDurationLabel({ type: 'click', variant: 'long' }, clock, 24), '');
});

test('new speed changes preserve duration and short spans use compact timeline boxes', () => {
    const source = sourceClock({ fps: 30, frames: 300 }, null, 10);
    const speed = retimeEvents.clipSpeed.initial;
    assert.equal(speed, 100);
    const events = [
        { id: 'first', type: 'slowdown', frame: 100, durationFrames: 1, speed },
        { id: 'second', type: 'slowdown', frame: 120, durationFrames: 1, speed },
    ];
    const clock = outputClock(source, events, 30);
    assert.equal(clock.duration, source.duration);
    const { markers, lanes } = eventLanes(events, clock, 300);
    assert.equal(lanes, 1);
    const [{ event, position, span }] = markers;
    assert.ok(Math.abs(span - 1) < 1e-8);
    const box = markerBox(position, span, 300, event.type);
    assert.ok(Math.abs(box.left - 93) < 1e-8);
    assert.ok(Math.abs(box.width - 15) < 1e-8);
});

test('playhead jumps to the nearer event boundary, then alternates', () => {
    const source = sourceClock({ fps: 10, frames: 100 }, null, 10);
    const zoom = { id: 'zoom', type: 'zoom', frame: 20, durationFrames: 20 };
    const clock = outputClock(source, [zoom], 10);
    const jump = (event, frame, duration) => eventJumpAnchor(event, clock, frame, 0, duration)?.frame;

    assert.equal(jump(zoom, 5), 20);
    assert.equal(jump(zoom, 30), 20);
    assert.equal(jump(zoom, 37), 40);
    assert.equal(jump(zoom, 70), 40);
    assert.equal(jump(zoom, 20), 40);
    assert.equal(jump(zoom, 40), 20);
    assert.equal(jump({ type: 'click', frame: 20 }, 40), 20);
    assert.equal(jump({ type: 'click', frame: 20 }, 20), undefined);
    assert.equal(jump({ frame: 20 }, 40), 20);
    assert.equal(jump({ type: 'voiceover', frame: 35 }, 40, 1.2), 35);
    assert.equal(jump({ type: 'voiceover', frame: 35 }, 35, 1.2), 47);
    assert.equal(jump({ type: 'voiceover', frame: 35 }, 35), undefined);
    assert.equal(jump({ type: 'voiceover', frame: 95 }, 95, 1.2), 99);
    assert.equal(jump({ type: 'voiceover', frame: 95 }, 99, 1.2), 95);
    assert.equal(jump({ ...zoom, frame: 90, durationFrames: 10 }, 95), 90);
});

test('playhead boundary jumps use output timing for freezes and speed changes', () => {
    const source = sourceClock({ fps: 10, frames: 100 }, null, 10);
    const freeze = { id: 'freeze', type: 'freeze', frame: 20, durationMs: 2000 };
    const speed = { id: 'speed', type: 'slowdown', frame: 40, durationFrames: 10, speed: 50 };
    const events = [freeze, speed];
    const clock = outputClock(source, events, 10);

    assert.deepEqual(eventJumpAnchor(freeze, clock, 20, 15), { frame: 20, retimeOffset: 20 });
    assert.deepEqual(eventJumpAnchor(freeze, clock, 20, 20), { frame: 20, retimeOffset: 0 });
    assert.deepEqual(eventJumpAnchor(speed, clock, 46, 0), { frame: 50, retimeOffset: 0 });
});

test('dragged playhead keeps its signed output-time distance and recovers after edge clamping', () => {
    const source = sourceClock({ fps: 10, frames: 100 }, null, 10);
    const freeze = { id: 'freeze', type: 'freeze', frame: 20, durationMs: 2000 };
    const clock = outputClock(source, [freeze], 10);
    const original = { frame: 20, retimeOffset: 5 };
    const time = clock.position(original.frame, original.retimeOffset);
    const fixed = { time, offset: null };
    const behind = { time, offset: -2 };
    const ahead = { time, offset: 2 };

    assert.deepEqual(draggedPlayheadAnchor(clock, 5, fixed, original), original);
    assert.deepEqual(draggedPlayheadAnchor(clock, 3.5, behind, original), { frame: 15, retimeOffset: 0 });
    assert.deepEqual(draggedPlayheadAnchor(clock, 1, behind, original), { frame: 0, retimeOffset: 0 });
    assert.deepEqual(draggedPlayheadAnchor(clock, 5, behind, original), { frame: 20, retimeOffset: 10 });
    assert.deepEqual(draggedPlayheadAnchor(clock, 11, ahead, original), { frame: 99, retimeOffset: 0 });
    const moved = { ...freeze, frame: 40 };
    const updated = outputClock(source, [moved], 10);
    assert.deepEqual(draggedPlayheadAnchor(updated, updated.eventPosition(moved), fixed, original), { frame: 25, retimeOffset: 0 });
    assert.deepEqual(draggedPlayheadAnchor(updated, updated.eventPosition(moved), { time, offset: .5 }, original), { frame: 40, retimeOffset: 5 });
});

test('editor output time lengthens the ruler and keeps independent click anchors in the same held frame', () => {
    const source = sourceClock({ fps: 30, frames: 180 }, null, 6);
    const events = [
        { id: 'hold', type: 'freeze', frame: 30, durationMs: 2000 },
        { id: 'slow', type: 'slowdown', frame: 90, durationFrames: 30, speed: 50 },
        { id: 'click', type: 'click', frame: 30, retimeOffset: 45 },
    ];
    const clock = outputClock(source, events, 30);
    assert.equal(clock.duration, 9);
    assert.deepEqual(clock.anchorAt(2.5), { frame: 30, retimeOffset: 45 });
    assert.equal(clock.seekTime(30), source.seekTime(30));
    assert.equal(clock.eventPosition(events[2]), 2.5);
    assert.deepEqual(sourceSnapPoints(clock, [], events, new Map()).filter(({ itemId }) => itemId === 'hold'), [
        { time: 1, itemId: 'hold' }, { time: 3, itemId: 'hold' },
    ]);
    assert.equal(eventTracks(events, clock, 900).find(({ track }) => track === 'retimes').markers[0].span, 200);
    const shortened = outputClock(source, [{ ...events[0], durationMs: 500 }], 30);
    const clamped = shortened.eventPosition(events[2]);
    assert.deepEqual(shortened.nearestAnchor(clamped), { frame: 30, retimeOffset: 15 });
});

test('dragging a speed change holds at the freeze edge before crossing and touches on either side', () => {
    const source = sourceClock({ fps: 30, frames: 180 }, null, 6);
    const freeze = { id: 'hold', type: 'retime', mode: 'freeze', frame: 30, durationMs: 2000, durationFrames: 1, speed: 100 };
    const speed = { ...freeze, id: 'speed', mode: 'slowdown', frame: 90, durationFrames: 30, speed: 50 };
    const base = outputClock(source, [freeze], 30);
    const gaps = createRetimePlacement(base, [freeze], speed);
    let gap;
    for (const [pointer, expectedFrame] of [[4, 60], [3.04, 31], [3.01, 30], [2.98, 30], [1.50, 30], [1.40, 0], [1.50, 0], [1.60, 30]]) {
        const place = placeRetime(gaps, pointer, speed, gap, .05);
        gap = place.gap;
        const moved = { ...speed, ...place.edit };
        assert.equal(moved.frame, expectedFrame, `at pointer time ${pointer}`);
        const clock = outputClock(source, [freeze, moved], 30);
        const first = moved.frame < freeze.frame ? moved : freeze;
        const second = first === moved ? freeze : moved;
        assert.ok(clock.eventEnd(first) <= clock.eventPosition(second));
        if (moved.frame === 30 || moved.frame === 0) assert.equal(clock.eventEnd(first), clock.eventPosition(second));
        assert.equal(eventTracks([moved, freeze], clock, 600)[0].lanes, 1);
    }
});

test('same-frame freeze order is editable and both ends of a speed change stop at adjacent retimes', () => {
    const source = sourceClock({ fps: 10, frames: 80 }, null, 8);
    const first = { id: 'first', type: 'retime', mode: 'freeze', frame: 20, durationMs: 2000, durationFrames: 1, speed: 100 };
    const moving = { ...first, id: 'moving', frame: 30 };
    const third = { ...first, id: 'third', holdOrder: 1 };
    const clock = outputClock(source, [first, third], 10);
    const gaps = createRetimePlacement(clock, [first, third], moving);
    const inserted = { ...moving, ...placeRetime(gaps, 4, moving).edit };
    assert.equal(inserted.frame, 20);
    const result = outputClock(source, [first, third, inserted], 10);
    assert.deepEqual(['first', 'moving', 'third'].map((id) => result.picture.ranges.get(id)),
        [{ start: 20, end: 40 }, { start: 40, end: 60 }, { start: 60, end: 80 }]);

    const last = { ...first, id: 'last', frame: 55 };
    const speed = { ...first, id: 'speed', mode: 'slowdown', frame: 30, durationFrames: 20, speed: 50 };
    const base = outputClock(source, [first, last], 10);
    const old = outputClock(source, [first, speed, last], 10);
    const start = { ...speed, ...trimRetime(old, base, [first, speed, last], speed, 'start', 0, false) };
    const end = { ...speed, ...trimRetime(old, base, [first, speed, last], speed, 'end', 30, false) };
    assert.deepEqual([start.frame, start.durationFrames, end.durationFrames], [20, 30, 25]);
    const startClock = outputClock(source, [first, start, last], 10);
    const endClock = outputClock(source, [first, end, last], 10);
    assert.equal(startClock.eventEnd(first), startClock.eventPosition(start));
    assert.equal(endClock.eventEnd(end), endClock.eventPosition(last));
});

test('adjacent retimes stay disjoint when variable-rate source samples round to the same Resolve frame', () => {
    const starts = [0, .04, .08, .10, .4, .45, .6, .9, .92, .95, .96, .97];
    const source = sourceClock({ fps: 10, frames: 10 }, { starts, end: 1 }, 1);
    const speed = { id: 'speed', type: 'retime', mode: 'slowdown', frame: 7, durationFrames: 1, durationMs: 1000, speed: 50 };
    const hold = { ...speed, id: 'hold', mode: 'freeze', frame: 8 };
    const faster = { ...speed, id: 'fast', frame: 8, durationFrames: 3, speed: 200 };
    const clock = outputClock(source, [speed, hold, faster], 10);
    assert.equal(clock.retimeError, undefined);
    assert.equal(clock.eventEnd(speed), clock.eventPosition(hold));
    assert.equal(clock.eventEnd(hold), clock.eventPosition(faster));
    assert.ok(clock.eventEnd(faster) > clock.eventPosition(faster));
    assert.equal(clock.eventPosition(hold), clock.position(8));
});

test('new zooms use the current scale and stay in the playhead gap', () => {
    const source = sourceClock({ fps: 10, frames: 100 }, null, 10);
    const example = { id: 'existing', type: 'zoom', frame: 20, durationFrames: 15, scale: 150, point: { x: 10, y: 30 } };
    const reset = { ...example, id: 'reset', frame: 55, durationFrames: 10, scale: 100 };
    const events = [example, reset];
    const clock = outputClock(source, events, 10);
    const axis = zoomPlacementAxis(clock, events);
    const add = (frame) => zoomInsertionAt(clock, axis, frame, 0);
    assert.deepEqual(add(0), { frame: 0, retimeOffset: 0, durationFrames: 10, scale: 200, point: undefined });
    assert.equal(add(20), null);
    assert.equal(add(30), null);
    assert.deepEqual(add(35), { frame: 35, retimeOffset: 0, durationFrames: 10, scale: 100, point: example.point });
    assert.equal(add(50).frame, 40);
    assert.equal(add(65).frame, 65);
    assert.equal(add(97).frame, 90);
    assert.equal(add(17).frame, 10);

    const close = { ...reset, frame: 40 };
    const short = zoomInsertionAt(clock, zoomPlacementAxis(clock, [example, close]), 38, 0);
    assert.deepEqual([short.frame, short.durationFrames], [35, 5]);
});

test('zoom placement inside a freeze uses the exact output frame and can cross another zoom', () => {
    const source = sourceClock({ fps: 10, frames: 100 }, null, 10);
    const hold = { id: 'hold', type: 'freeze', frame: 30, durationMs: 4000 };
    const fixed = { id: 'fixed', type: 'zoom', frame: 30, retimeOffset: 9, durationFrames: 10, scale: 180, point: { x: 3, y: 4 } };
    const moving = { ...fixed, id: 'moving', retimeOffset: 24 };
    const events = [hold, fixed, moving];
    const clock = outputClock(source, events, 10);
    const axis = zoomPlacementAxis(clock, events);
    assert.equal(zoomInsertionAt(clock, axis, 30, 12), null);
    const gaps = zoomMoveGaps(axis, moving);
    const after = placeZoom(axis, gaps, moving, 4.8);
    assert.equal(after.edit.retimeOffset, 19);
    const before = placeZoom(axis, gaps, moving, 3.8, 'start', after.gap, .05);
    assert.equal(before.edit.frame, 29);
    assert.equal(before.boundary + 1, clock.eventPosition(fixed));
    assert.equal(trimZoom(axis, moving, 'start', 3).edit.retimeOffset, 19);
    assert.equal(trimZoom(axis, fixed, 'end', 6).edit.durationFrames, 15);
    const add = zoomInsertionAt(clock, zoomPlacementAxis(clock, [hold, fixed]), 30, 30);
    assert.deepEqual([add.frame, add.retimeOffset, add.durationFrames, add.scale], [30, 20, 10, 100]);
});

test('zoom movement and edge trims stay continuous around a four-second freeze', () => {
    const fps = 43;
    const source = sourceClock({ fps, frames: 1292 }, null, 1292 / fps);
    const zoom = { id: 'zoom', type: 'zoom', frame: 756, retimeOffset: 84, durationFrames: 1 };
    const events = [{ id: 'freeze', type: 'freeze', frame: 756, durationMs: 4000 }, zoom,
        { id: 'following', type: 'zoom', frame: 817, durationFrames: 77 }];
    const clock = outputClock(source, events, fps);
    assert.equal(Math.round(clock.eventEnd(zoom) * fps), 841);
    const start = editOutputZoom(clock, events, zoom, 820 / fps, 'start');
    assert.deepEqual(start, { frame: 756, retimeOffset: 64, durationFrames: 21 });
    const end = editOutputZoom(clock, events, zoom, 906 / fps, 'end');
    assert.deepEqual(end, { frame: 756, retimeOffset: 84, durationFrames: 66 });
    const starts = Array.from({ length: 10 }, (_, index) => {
        const edit = editOutputZoom(clock, events, zoom, (924 + index) / fps);
        return Math.round(clock.position(edit.frame, edit.retimeOffset) * fps);
    });
    assert.deepEqual(starts, [924, 925, 926, 927, 928, 929, 930, 931, 932, 933]);
});

test('undo restores the exact frame inside a hold after moving a click elsewhere', async (t) => {
    const root = await mkdtemp(path.join(tmpdir(), 'screenflow-retime-history-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    const project = await projects.createProject(root, 'Example', 'First version');
    const edit = (action, data) => durableHistory.editProject(project.directory, project.id, 'v1', action, data);
    await edit('commit', { kind: 'source', expected: null, source: { id: 'clip', poolId: 'pool', name: 'Capture' } });
    const inside = { id: randomUUID(), type: 'click', variant: 'single', frame: 30, retimeOffset: 45, point: { x: 10, y: 20 } };
    await edit('commit', { kind: 'events', changes: [{ id: inside.id, expected: null, event: inside }] });
    const { retimeOffset: _offset, ...outside } = { ...inside, frame: 90 };
    const moved = await edit('commit', { kind: 'events', changes: [{ id: inside.id, expected: inside, event: outside }] });
    assert.deepEqual(moved.events, [outside]);
    assert.deepEqual((await edit('undo')).events, [inside]);
    assert.deepEqual((await edit('redo')).events, [outside]);
});

test('output bin changes participate in durable undo and redo', async (t) => {
    const root = await mkdtemp(path.join(tmpdir(), 'screenflow-bin-history-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    const project = await projects.createProject(root, 'Example', 'First version');
    const edit = (action, data) => durableHistory.editProject(project.directory, project.id, 'v1', action, data);
    const bin = { id: 'bin', poolId: 'pool', name: 'Output', path: ['Master', 'Output'] };
    assert.deepEqual((await edit('commit', { kind: 'output-bin', expected: null, bin })).outputBin, bin);
    assert.equal((await edit('undo')).outputBin, undefined);
    assert.deepEqual((await edit('redo')).outputBin, bin);
});

test('voiceover joins round outwards in either direction and preserve exact frame boundaries', () => {
    const clock = outputClock(sourceClock({ fps: 30, frames: 300 }, null, 10), [], 30);
    for (const [seconds, frames] of [[1, 30], [1.01, 31], [1.02, 31], [1.1, 33]]) {
        for (const edge of ['start', 'end']) {
            const after = edge === 'start';
            const fixed = { id: 'fixed', type: 'voiceover', frame: 90 };
            const durations = new Map([['fixed', seconds], ['moving', seconds]]);
            const points = sourceSnapPoints(clock, [], [fixed], durations);
            const time = after ? 3 + seconds : 3;
            const targets = snapPointsWithPlayhead(points, clock, fixed);
            const snap = pickSnap(targets, [{ edge, time }], 100, null, 'moving', (side, target, point) =>
                point.voiceEdge && point.voiceEdge !== side ? voiceoverJoinAnchor(clock, side, target, seconds)
                    : clock.nearestAnchor(target), true);
            assert.equal(snap.value.frame, 90 + (after ? frames : -frames));
            const moving = { id: 'moving', type: 'voiceover', ...snap.value };
            assert.equal(eventLanes([moving, fixed], clock, 1000, durations).lanes, 1);
        }
    }
});

test('voiceover joins respect indexed timestamps, timeline limits and output offsets', () => {
    const source = sourceClock({ fps: 10, frames: 4 }, { starts: [0, .11, .18, .32], end: .4 }, .4);
    const clock = outputClock(source, [], 10);
    assert.equal(voiceoverJoinAnchor(clock, 'start', .19, .1).frame, 3);
    assert.equal(voiceoverJoinAnchor(clock, 'end', .32, .15).frame, 1);
    assert.equal(voiceoverJoinAnchor(clock, 'start', .33, .1), null);
    assert.equal(voiceoverJoinAnchor(clock, 'end', .11, .12), null);
    const hold = { id: 'hold', type: 'freeze', frame: 1, durationMs: 1000 };
    const playback = outputClock(source, [hold], 10);
    assert.deepEqual(voiceoverJoinAnchor(playback, 'start', .21, .1), { frame: 1, retimeOffset: 2 });
    assert.deepEqual(voiceoverJoinAnchor(playback, 'end', .4, .11), { frame: 1, retimeOffset: 1 });
});

test('timeline snap points cover event boundaries, reject self targets and stay captured briefly', () => {
    const clock = sourceClock({ fps: 10, frames: 40 }, null, 4);
    const events = [
        { id: 'click', type: 'click', frame: 2 },
        { id: 'zoom', type: 'zoom', frame: 5, durationFrames: 5 },
        { id: 'voice', type: 'voiceover', frame: 12 },
        { id: 'freeze', type: 'freeze', frame: 25 },
        { id: 'slow', type: 'slowdown', frame: 30, durationFrames: 10 },
    ];
    const points = sourceSnapPoints(clock, [projectMarkers.makeMarker('frame-27', 27)], events, new Map([['voice', 0.8]]));
    assert.deepEqual(points.map(({ time }) => time), [0.2, 0.5, 1, 1.2, 2, 2.5, 2.7, 3, 4]);
    assert.equal(nearestBoundary(clock, 4), 40);
    const resolve = (_edge, target) => ({ frame: clock.nearestFrame(target) });
    const acquire = pickSnap(points, [{ edge: 'start', time: 0.48 }, { edge: 'end', time: 1.95 }], 100, null, 'zoom', resolve);
    assert.equal(acquire.edge, 'end');
    assert.equal(acquire.time, 2);
    assert.equal(pickSnap(points, [{ edge: 'end', time: 2.1 }], 100, acquire, 'zoom', resolve).time, 2);
    assert.equal(pickSnap(points, [{ edge: 'end', time: 2.14 }], 100, acquire, 'zoom', resolve), null);
});

test('the playhead supplies a separate snap point and follows retimed output offsets', () => {
    const source = sourceClock({ fps: 25, frames: 125 }, null, 5);
    const hold = { id: 'hold', type: 'freeze', frame: 25, durationMs: 2000 };
    const clock = outputClock(source, [hold], 25);
    const points = sourceSnapPoints(clock, [], [hold], new Map());
    const frame = 25;
    const playhead = { frame, retimeOffset: 20 };
    const targets = snapPointsWithPlayhead(points, clock, playhead);
    assert.deepEqual(targets.map(({ time }) => time), [1, 1.8, 3]);
    const resolve = (_edge, target) => clock.nearestAnchor(target);
    const snap = pickSnap(targets, [{ edge: 'end', time: 1.84 }], 100, null, 'hold', resolve);
    assert.equal(snap.edge, 'end');
    assert.equal(snap.time, 1.8);
    assert.deepEqual(snap.value, playhead);

    const moved = snapPointsWithPlayhead(points, clock, { frame, retimeOffset: 26 });
    assert.equal(pickSnap(moved, [{ edge: 'end', time: 2 }], 100, snap, 'hold', resolve).time, 2.04);
    assert.equal(pickSnap(points, [{ edge: 'end', time: 1.84 }], 100, snap, 'hold', resolve), null);
    assert.equal(snapPointsWithPlayhead(points, clock, null), points);
    assert.deepEqual(points.map(({ time }) => time), [1, 3]);
});

test('version markers persist in frame order and participate in undo and redo', async (t) => {
    const parent = await mkdtemp(path.join(tmpdir(), 'screenflow-markers-'));
    t.after(() => rm(parent, { recursive: true, force: true }));
    const { directory, id } = await projects.createProject(parent, 'Example', 'First version');
    await editor.saveSourceClip(directory, 'v1', { expected: null, source: { poolId: 'pool', id: 'clip', name: 'Capture.mov' } });
    const markers = (action, edit) => durableHistory.editProject(directory, id, 'v1', action, edit);
    await markers('commit', { kind: 'markers', expected: [], markers: [20] });
    await markers('commit', { kind: 'markers', expected: [20], markers: [20, 0] });
    const first = projectMarkers.makeMarker('frame-0', 0);
    const second = projectMarkers.makeMarker('frame-20', 20);
    assert.deepEqual((await durableHistory.readEditor(directory, id, 'v1')).markers, [first, second]);
    assert.deepEqual((await markers('undo')).markers, [second]);
    assert.deepEqual((await markers('redo')).markers, [first, second]);
    await assert.rejects(markers('commit', { kind: 'markers', expected: [20], markers: [] }), { code: 'invalid-event' });
    const moved = { ...second, frame: 15, note: 'New section', highlighted: true };
    assert.deepEqual((await markers('commit', { kind: 'markers', expected: [0, 20], markers: [first, moved] })).markers, [first, moved]);
    assert.deepEqual((await markers('undo')).markers, [first, second]);
    assert.deepEqual((await markers('redo')).markers, [first, moved]);
    await assert.rejects(markers('commit', { kind: 'markers', expected: [first, moved], markers: [first, { ...moved, frame: 0 }] }),
        { code: 'invalid-event' });
});

test('marker movement skips occupied frames and stays within the source', () => {
    const marker = projectMarkers.makeMarker('frame-6', 6);
    const markers = [marker, projectMarkers.makeMarker('frame-7', 7), projectMarkers.makeMarker('frame-9', 9)];
    assert.equal(projectMarkers.shiftedMarkerFrame(marker, 7, 10, markers, 1), 8);
    assert.equal(projectMarkers.shiftedMarkerFrame(marker, 9, 10, markers, 1), 8);
    assert.equal(projectMarkers.shiftedMarkerFrame(marker, -10, 10, markers, -1), 0);
});

test('restores surviving bins, their order-independent state and the stored scroll anchors', () => {
    const files = new Map();
    const settings = { read: (key) => files.get(key), write: (key, value) => files.set(key, value) };
    const first = pickerState.createPickerState(settings);
    const initial = first.open('editor-a', 'resolve-a');
    first.save(initial.token, { expanded: ['deleted', 'moved', 'parent'], anchors: ['bin:deleted', 'bin:moved'], top: 100, left: 50, anchorOffset: 3 });
    const second = pickerState.createPickerState(settings);
    const reopened = second.open('editor-a', 'resolve-a');
    const root = { folders: [
        { id: 'new', folders: [], clips: [] },
        { id: 'parent', folders: [{ id: 'moved', folders: [], clips: [] }], clips: [] },
    ], clips: [] };
    const bins = retainedBins(root, reopened.view.expanded);
    const rows = visibleRows(root, bins);
    assert.deepEqual([...bins], ['parent', 'moved']);
    assert.deepEqual(scrollAnchors(rows, 1), ['bin:parent', 'bin:moved', 'bin:new']);
    assert.equal(reopened.view.anchors.find((key) => rows.some((row) => row.key === key)), 'bin:moved');
    assert.equal(reopened.view.anchorOffset, 3);
    assert.equal(reopened.view.left, 50);
    assert.deepEqual(second.open('editor-a', 'resolve-b').view.expanded, []);
    second.save(reopened.token, reopened.view);
    assert.deepEqual(second.open('editor-a', 'resolve-b').view.expanded, []);
    assert.equal(second.open('editor-b', 'resolve-b').view.top, 0);
});

const zoomStart = {
    id: '4cf9f63e-5269-4aea-803b-a76ef24f8c56', type: 'zoom', frame: 10,
    point: { x: 120, y: 80 }, scale: 180, durationFrames: 5, easing: 'ease-in-out',
};
const zoomEnd = {
    ...zoomStart, id: '08e54f77-90cc-4760-8997-564849e2242a', frame: 30, scale: 100, durationFrames: 7,
};

test('zoom transitions can stand alone and are limited by neighboring transitions', () => {
    const following = { ...zoomStart, id: '68674b95-2bb8-40e0-9cb6-d0cb8637226a', frame: 50 };
    assert.deepEqual(projectEvents.readEvent(zoomEnd), zoomEnd);
    assert.equal(zoomEvents.validateZoomSequence([zoomEnd, zoomStart, following]), undefined);
    assert.equal(zoomEvents.validateZoomSequence([zoomEnd]), undefined);
    assert.equal(zoomEvents.validateZoomSequence([zoomStart, { ...zoomEnd, frame: 14 }]), 'zoom-overlap');
    assert.equal(zoomEvents.validateZoomSequence([{ ...zoomStart, scale: 100 }, { ...zoomEnd, scale: 186 }, { ...following, scale: 100 }]), undefined);
    assert.equal(zoomEvents.zoomLimits(following, [zoomStart, { ...zoomEnd, scale: 186 }, following], 80).from, 186);
    assert.equal(projectEvents.readEvent({ ...zoomStart, scale: 99 }), null);
    assert.equal(projectEvents.shiftedFrame(zoomStart, 49, 80, [zoomStart, zoomEnd]), 25);
    assert.equal(projectEvents.shiftedFrame(zoomEnd, 0, 80, [zoomStart, zoomEnd]), 15);
    assert.equal(projectEvents.shiftedFrame(zoomEnd, 70, 80, [zoomStart, zoomEnd, following]), 43);
    assert.equal(projectEvents.containsFrame(zoomStart, 14), true);
    assert.equal(projectEvents.containsFrame(zoomStart, 15), false);
});

test('legacy zooms load without a disk write and become independent when saved', async (t) => {
    const parent = await mkdtemp(path.join(tmpdir(), 'screenflow-zoom-'));
    t.after(() => rm(parent, { recursive: true, force: true }));
    const { directory } = await projects.createProject(parent, 'Example', 'First version');
    await editor.saveSourceClip(directory, 'v1', { expected: null, source: { poolId: 'pool', id: 'clip', name: 'Capture.mov' } });
    const manifest = path.join(directory, 'v1', 'version.json');
    const record = JSON.parse(await readFile(manifest, 'utf8'));
    const extra = { type: 'future', text: 'keep' };
    record.data.events = [
        { ...zoomStart, type: 'zoom-in' }, { ...zoomEnd, type: 'zoom-out', zoomInId: zoomStart.id, note: 'keep' }, extra,
    ];
    const legacy = JSON.stringify(record);
    await writeFile(manifest, legacy);
    assert.deepEqual((await editor.loadEditor(directory, 'v1')).events, [zoomStart, zoomEnd]);
    assert.equal(await readFile(manifest, 'utf8'), legacy);
    const edited = { ...zoomStart, scale: 200 };
    await assert.rejects(editor.saveEvent(directory, 'v1', { id: zoomStart.id, expected: zoomStart,
        event: { ...zoomStart, durationFrames: 30 } }), { code: 'zoom-overlap' });
    assert.equal(await readFile(manifest, 'utf8'), legacy);
    assert.deepEqual((await editor.saveEvent(directory, 'v1', { id: zoomStart.id, expected: zoomStart, event: edited })).events, [edited, zoomEnd]);
    assert.deepEqual(JSON.parse(await readFile(manifest, 'utf8')).data.events, [edited, { ...zoomEnd, note: 'keep' }, extra]);
    assert.deepEqual((await editor.saveEvent(directory, 'v1', { id: zoomStart.id, expected: edited, event: null })).events, [zoomEnd]);
    assert.deepEqual((await editor.saveEvent(directory, 'v1', { id: zoomStart.id, expected: null, event: edited })).events, [zoomEnd, edited]);
});

test('switching a numeric drag to its coarse grid preserves direction and aligns the value', () => {
    assert.deepEqual([1, 2, 3].map((steps) => draggedValue(3, steps, 10, true)), [10, 20, 30]);
    assert.deepEqual([1, 2, 3].map((steps) => draggedValue(.3, steps, 1, true)), [1, 2, 3]);
    assert.equal(draggedValue(223, -1, 10, true), 220);
    assert.equal(draggedValue(223, 0, 10, true), 223);
    assert.equal(draggedValue(220, -1, 10, true), 210);
    assert.equal(draggedValue(220, -1, 1), 219);
    assert.equal(draggedValue(.2, 1, .1), .3);
});

test('converts zoom duration to source-frame boundaries for variable frame rates', () => {
    const clock = sourceClock({ fps: 30, frames: 6 }, { starts: [0, .1, .2, .5, .9, 1], end: 1.35 }, 1.35);
    assert.equal(framesForDuration(clock, 1, .42, 4), 2);
    assert.equal(framesForDuration(clock, 4, .45, 2), 2);
    assert.equal(framesForDuration(clock, 1, 2, 1), 1);
    assert.equal(clock.boundary(clock.count), 1.35);
});

test('trimming either zoom edge preserves the opposite edge and respects adjacent zooms', () => {
    const clock = sourceClock({ fps: 10, frames: 60 }, null, 6);
    const event = { frame: 20, durationFrames: 20 };
    const limits = { first: 5, maxDuration: 30 };
    assert.deepEqual(trimSourceRange(clock, event, 'start', 2.66, false, limits), { frame: 27, durationFrames: 13 });
    assert.deepEqual(trimSourceRange(clock, event, 'start', 2.66, true, limits), { frame: 30, durationFrames: 10 });
    assert.deepEqual(trimSourceRange(clock, event, 'start', 0, false, limits), { frame: 5, durationFrames: 35 });
    assert.deepEqual(trimSourceRange(clock, event, 'start', 5, false, limits), { frame: 39, durationFrames: 1 });
    assert.deepEqual(trimSourceRange(clock, event, 'end', 4.7, true, limits), { frame: 20, durationFrames: 30 });
    assert.deepEqual(trimSourceRange(clock, event, 'end', 1, false, limits), { frame: 20, durationFrames: 1 });
});

test('persists the two independent retime configurations and validates mode switches', async (t) => {
    const parent = await mkdtemp(path.join(tmpdir(), 'screenflow-narration-'));
    t.after(() => rm(parent, { recursive: true, force: true }));
    const { directory } = await projects.createProject(parent, 'Example', 'First version');
    const source = { poolId: 'pool', id: 'clip', name: 'Capture.mov' };
    await editor.saveSourceClip(directory, 'v1', { expected: null, source });

    const voice = { id: randomUUID(), type: 'voiceover', frame: 18, text: '' };
    const editedVoice = { ...voice, text: 'Nahrajeme český text.\nDruhý řádek.' };
    const freeze = { id: randomUUID(), type: 'retime', mode: 'freeze', frame: 18, durationMs: 1250, durationFrames: 1, speed: 100 };
    const slow = { ...freeze, id: randomUUID(), mode: 'slowdown', durationFrames: 20, speed: 50 };
    const save = (expected, event) => editor.saveEvent(directory, 'v1', { id: (event ?? expected).id, expected, event });
    for (const event of [voice, freeze, slow]) await save(null, event);
    await save(voice, editedVoice);
    await assert.rejects(save(freeze, { ...freeze, durationMs: 0 }), { code: 'invalid-event' });
    await assert.rejects(save(slow, { ...slow, speed: 1601 }), { code: 'invalid-event' });
    const normal = { ...slow, speed: 100 };
    const fast = { ...slow, speed: 1600 };
    await save(slow, normal);
    await save(normal, fast);
    const held = { ...fast, mode: 'freeze', durationMs: 2500 };
    await save(fast, held);
    const blocker = { ...freeze, id: randomUUID(), frame: 27 };
    await save(null, blocker);
    await assert.rejects(save(held, { ...held, mode: 'slowdown' }), { code: 'timeline-retime-overlap' });
    assert.ok((await editor.loadEditor(directory, 'v1')).events.some((event) => projectEvents.sameEvent(event, held)));
    await save(blocker, null);
    await save(held, { ...held, mode: 'slowdown' });
    await assert.rejects(save({ ...held, mode: 'slowdown' }, { ...held, mode: 'slowdown', frame: 17 }),
        { code: 'timeline-retime-overlap' });
    const { events } = await editor.loadEditor(directory, 'v1');
    assert.deepEqual(events, [editedVoice, freeze, { ...fast, durationMs: 2500 }]);

    const clock = sourceClock({ fps: 10, frames: 40 }, null, 4);
    assert.deepEqual(eventTracks(events, clock, 400).map(({ track }) => track), ['voiceovers', 'retimes']);
    assert.equal(projectEvents.sourceSpan(freeze), 1);
    assert.equal(projectEvents.shiftedFrame(slow, 39, 40, events), 20);
    const limits = projectEvents.sourceRangeLimits(slow, events, clock.count);
    assert.deepEqual(trimSourceRange(clock, slow, 'start', 3.2, false, limits), { frame: 32, durationFrames: 6 });
    assert.deepEqual(trimSourceRange(clock, slow, 'end', 20, false, limits), { frame: 18, durationFrames: 22 });
});

test('legacy retime history converts both sides of edits including a recovered pending redo branch', async (t) => {
    const parent = await mkdtemp(path.join(tmpdir(), 'screenflow-retime-migration-'));
    t.after(() => rm(parent, { recursive: true, force: true }));
    const { directory, id } = await projects.createProject(parent, 'Example', 'First version');
    const source = { poolId: 'pool', id: 'clip', name: 'Capture.mov' };
    await editor.saveSourceClip(directory, 'v1', { expected: null, source });
    const projectFile = path.join(directory, 'project.json');
    const versionFile = path.join(directory, 'v1', 'version.json');
    const project = JSON.parse(await readFile(projectFile));
    const version = JSON.parse(await readFile(versionFile));
    const freeze = { id: randomUUID(), type: 'freeze', frame: 25, durationMs: 1250 };
    const moved = { ...freeze, durationMs: 2100 };
    const speed = { id: randomUUID(), type: 'slowdown', frame: 25, durationFrames: 20, speed: 75 };
    const changes = (id, expected, event) => ({ kind: 'events', changes: [{ id, expected, event }] });
    version.data.events = [freeze, speed];
    version.editorRevision = randomUUID();
    project.pendingEdit = { versionId: 'v1', revision: version.editorRevision, history: {
        entries: [changes(freeze.id, null, freeze), changes(speed.id, null, speed), changes(freeze.id, freeze, moved)], cursor: 2,
    } };
    await writeFile(projectFile, JSON.stringify(project));
    await writeFile(versionFile, JSON.stringify(version));

    const opened = await durableHistory.readEditor(directory, id, 'v1');
    assert.deepEqual(opened.events, [freeze, speed].map(retimeEvents.readRetimeEvent));
    assert.deepEqual(opened.history, { canUndo: true, canRedo: true });
    const apply = (action, edit) => durableHistory.editProject(directory, id, 'v1', action, edit);
    assert.deepEqual((await apply('redo')).events[0], retimeEvents.readRetimeEvent(moved));
    assert.deepEqual((await apply('undo')).events[0], retimeEvents.readRetimeEvent(freeze));
    assert.equal((await apply('undo')).events.length, 1);

    project.pendingEdit.history.entries[2] = changes(speed.id, speed, { ...speed, frame: 15 });
    await writeFile(projectFile, JSON.stringify(project));
    await writeFile(versionFile, JSON.stringify(version));
    assert.deepEqual((await durableHistory.readEditor(directory, id, 'v1')).history, { canUndo: false, canRedo: false });

    const legacySpeed = { ...speed, frame: 15, durationFrames: 30 };
    version.data.events = [freeze, legacySpeed];
    project.pendingEdit.history.entries[1] = changes(speed.id, null, legacySpeed);
    await writeFile(projectFile, JSON.stringify(project));
    await writeFile(versionFile, JSON.stringify(version));
    const repaired = await durableHistory.readEditor(directory, id, 'v1');
    assert.deepEqual(repaired.history, { canUndo: false, canRedo: false });
    assert.deepEqual(repaired.events.filter(retimeEvents.isSpeedChange).map(({ frame, durationFrames, speed }) =>
        [frame, durationFrames, speed]), [[15, 10, 75], [25, 20, 75]]);
    const clock = outputClock(sourceClock({ fps: 20, frames: 80 }, null, 4), repaired.events, 20);
    const [hold, before, after] = repaired.events;
    assert.equal(clock.eventEnd(before), clock.eventPosition(hold));
    assert.equal(clock.eventEnd(hold), clock.eventPosition(after));
    assert.deepEqual((await durableHistory.readEditor(directory, id, 'v1')).events, repaired.events);
});

test('zoom preview eases between fixed crops without a lateral excursion on the return to 100%', () => {
    const clock = sourceClock({ fps: 10, frames: 40 }, null, 4);
    const inEvent = { ...zoomStart, frame: 0, durationFrames: 10, scale: 200, point: { x: 0, y: 0 } };
    const outEvent = { ...zoomEnd, frame: 20, durationFrames: 10, scale: 100, point: { x: 99, y: 99 } };
    const events = [outEvent, inEvent];
    const size = { width: 100, height: 100 };
    const at = (frame, sequence = events) => zoomTransform(size, size, zoomAtFrame(sequence, clock, frame));
    assert.equal(at(0), null);
    assert.ok(at(2).factor < 1.2);
    assert.deepEqual(at(5), { factor: 1.5, x: 0, y: 0 });
    assert.deepEqual(at(17), { factor: 2, x: 0, y: 0 });
    assert.deepEqual(at(20), at(17));
    assert.deepEqual(at(25), at(5));
    assert.equal(at(30), null);
    const farCorner = { ...inEvent, point: { x: 99, y: 99 } };
    assert.deepEqual(at(5, [farCorner]), { factor: 1.5, x: -50, y: -50 });
    assert.deepEqual(at(10, [farCorner]), { factor: 2, x: -100, y: -100 });
    assert.deepEqual(at(25, [farCorner, { ...outEvent, point: { x: 0, y: 0 } }]), { factor: 1.5, x: -50, y: -50 });
    assert.deepEqual(at(25, [farCorner, { ...outEvent, scale: 150, point: { x: 0, y: 0 } }]), { factor: 1.75, x: -50, y: -50 });
});

test('zoom out reaches 100% on the final displayed frame even with a long last frame', () => {
    const clock = sourceClock({ fps: 24, frames: 5 }, { starts: [0, .1, .2, .4, .6], end: 1.4 }, 1.4);
    const inEvent = { ...zoomStart, frame: 0, durationFrames: 1, scale: 222 };
    const outEvent = { ...zoomEnd, frame: 2, durationFrames: 3 };
    const size = { width: 240, height: 160 };
    const at = (frame, end = outEvent) => zoomTransform(size, size, zoomAtFrame([inEvent, end], clock, frame));
    assert.equal(at(2).factor, 2.22);
    assert.ok(Math.abs(at(3).factor - 1.61) < 1e-10);
    assert.equal(at(4), null);
    const finalFrameOnly = { ...outEvent, frame: 4, durationFrames: 1 };
    assert.equal(at(3, finalFrameOnly).factor, 2.22);
    assert.equal(at(4, finalFrameOnly), null);
});

test('project history restores both directions across reload and branches only after a successful edit', async (t) => {
    const root = await mkdtemp(path.join(tmpdir(), 'screenflow-history-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    const { directory, id } = await projects.createProject(root, 'Initial', 'First version');
    const load = () => durableHistory.readEditor(directory, id, 'v1');
    const edit = (action, change) => durableHistory.editProject(directory, id, 'v1', action, change);
    const source = { poolId: 'pool', id: 'clip', name: 'Capture.mov' };
    await edit('commit', { kind: 'source', expected: null, source });
    await edit('commit', { kind: 'events', changes: [{ id: zoomStart.id, expected: null, event: zoomStart }] });
    await edit('commit', { kind: 'name', expected: 'Initial', name: 'Changed' });
    assert.equal((await edit('undo')).name, 'Initial');
    assert.deepEqual((await edit('undo')).events, []);
    assert.deepEqual((await load()).history, { canUndo: true, canRedo: true });
    assert.deepEqual((await edit('redo')).events, [zoomStart]);
    assert.equal((await edit('redo')).name, 'Changed');
    await edit('undo');
    await assert.rejects(edit('commit', { kind: 'name', expected: 'Changed', name: 'Branch' }), { code: 'project-name-conflict' });
    assert.equal((await load()).history.canRedo, true);
    await edit('commit', { kind: 'name', expected: 'Initial', name: 'Branch' });
    assert.equal((await load()).history.canRedo, false);
    await edit('undo');
    await edit('undo');
    assert.equal((await edit('undo')).source, null);
    assert.equal((await load()).history.canUndo, false);
});

test('the project JSON keeps at most 1000 steps and recovers an interrupted JSON update', async (t) => {
    const root = await mkdtemp(path.join(tmpdir(), 'screenflow-history-recovery-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    const { directory, id } = await projects.createProject(root, 'Project', 'First version');
    const manifest = path.join(directory, 'project.json');
    const versionFile = path.join(directory, 'v1', 'version.json');
    const record = JSON.parse(await readFile(manifest, 'utf8'));
    const entries = Array.from({ length: 1000 }, (_, number) => ({
        kind: 'name', expected: 'Name ' + number, name: 'Name ' + (number + 1),
    }));
    await writeFile(manifest, JSON.stringify({ ...record, name: 'Name 1000', editHistory: { v1: { entries, cursor: entries.length } } }));
    await durableHistory.editProject(directory, id, 'v1', 'commit', { kind: 'name', expected: 'Name 1000', name: 'Newest' });
    const saved = JSON.parse(await readFile(manifest, 'utf8'));
    assert.equal(saved.editHistory.v1.entries.length, 1000);
    assert.equal(saved.editHistory.v1.entries[0].expected, 'Name 1');
    const pending = { versionId: 'v1', revision: 'simulated-interruption', history: { ...saved.editHistory.v1, cursor: 999 } };
    await writeFile(manifest, JSON.stringify({ ...saved, pendingEdit: pending }));
    assert.equal((await durableHistory.readEditor(directory, id, 'v1')).history.canRedo, false);
    const version = JSON.parse(await readFile(versionFile, 'utf8'));
    await writeFile(versionFile, JSON.stringify({ ...version, editorRevision: pending.revision }));
    assert.deepEqual((await durableHistory.readEditor(directory, id, 'v1')).history, { canUndo: true, canRedo: true });
});

test('undo and redo use unmodified Z and Shift+Z outside inputs', () => {
    const keyboard = { key: 'z', shiftKey: false, ctrlKey: false, metaKey: false };
    assert.equal(shortcutAction(keyboard, 'darwin'), 'undo');
    assert.equal(shortcutAction({ ...keyboard, metaKey: true }, 'darwin'), undefined);
    assert.equal(shortcutAction({ ...keyboard, ctrlKey: true }, 'win32'), undefined);
    assert.equal(shortcutAction({ ...keyboard, shiftKey: true }, 'win32'), 'redo');
    assert.equal(shortcutAction({ ...keyboard, key: 'Z', shiftKey: true }, 'darwin'), 'redo');
    assert.equal(shortcutAction({ ...keyboard, target: { closest: () => ({}) } }, 'darwin'), undefined);
    assert.equal(shortcutLabel('redo', 'darwin'), '⇧Z');
    assert.equal(shortcutLabel('redo', 'win32'), 'Shift+Z');
});

test('saving a retime or a zoom cannot create overlapping output zooms in the source clip', async () => {
    const validator = createTimingValidation(async () => ({ FPS: '10', Frames: '80' }));
    const first = { id: 'first', type: 'zoom', frame: 2, durationFrames: 10, scale: 200 };
    const second = { ...first, id: 'second', frame: 15, scale: 100 };
    const fast = { id: 'fast', type: 'retime', mode: 'slowdown', frame: 0, durationFrames: 30, durationMs: 1000, speed: 200 };
    const source = { poolId: 'pool', id: 'clip' };
    const data = { source, events: [first, second], markers: [] };
    const changes = (expected, event) => ({ kind: 'events', changes: [{ expected, event }] });
    await assert.rejects(validator(data, { ...data, events: [...data.events, fast] }, changes(null, fast)),
        { code: 'zoom-overlap' });
    const adjacent = { ...second, frame: 21 };
    const retimed = { ...data, events: [first, adjacent, fast] };
    await validator(data, retimed, changes(second, adjacent));
    const overlapping = { ...adjacent, frame: 18 };
    await assert.rejects(validator(retimed, { ...retimed, events: [first, overlapping, fast] }, changes(adjacent, overlapping)),
        { code: 'zoom-overlap' });
});

const cutEvent = (frame, durationFrames, id = randomUUID()) => ({
    id, type: 'retime', mode: 'cut', frame, durationFrames, durationMs: 1000, speed: 100,
});

test('zoom move and trim use the visible side of an expanded cut splice', () => {
    const source = sourceClock({ fps: 10, frames: 40 }, null, 4);
    const cut = cutEvent(15, 10);
    const zoom = { id: 'zoom', type: 'zoom', frame: 12, durationFrames: 8 };
    const playback = outputClock(source, [cut, zoom], 10);
    const clock = expandCut(playback, source, cut);
    const axis = zoomPlacementAxis(clock, [cut, zoom]);
    const gaps = zoomMoveGaps(axis, zoom);

    const move = placeZoom(axis, gaps, zoom, 2.5);
    assert.equal(move.edit.frame, 25);
    const moved = { ...zoom, ...move.edit };
    assert.equal(move.boundary, clock.eventPosition(moved));
    assert.equal(move.boundary, 2.5);

    const trimStart = trimZoom(axis, zoom, 'start', 2.5);
    assert.equal(trimStart.edit.frame, 25);
    assert.equal(trimStart.boundary, clock.eventPosition({ ...zoom, ...trimStart.edit }));

    const trimEnd = trimZoom(axis, zoom, 'end', 1.5);
    const trimmed = { ...zoom, ...trimEnd.edit };
    assert.equal(trimEnd.edit.durationFrames, 3);
    assert.equal(trimEnd.boundary, 1.5);
    assert.equal(trimEnd.boundary, clock.eventEnd(trimmed));
    assert.equal(sourceSnapPoints(clock, [], [trimmed], new Map()).at(-1).time, trimEnd.boundary);
    assert.equal(placeZoom(axis, gaps, { ...zoom, durationFrames: 3 }, 1.5, 'end').boundary, 1.5);
});

test('a voiceover spanning an expanded cut draws and snaps to the same end', () => {
    const source = sourceClock({ fps: 10, frames: 40 }, null, 4);
    const cut = cutEvent(15, 10);
    const voice = { id: 'voice', type: 'voiceover', frame: 12 };
    const recordings = { 'voice/en': { duration: 1.25 } };
    const durations = longestVoiceovers(recordings, ['en']);
    const playback = outputClock(source, [cut, voice], 10);
    const [cue] = voiceoverCues([voice], recordings, 'en', playback);
    const clock = expandCut(playback, source, cut);
    const width = 400;
    const [{ position, span }] = eventLanes([voice], clock, width, durations).markers;
    const box = markerBox(position, span, width, voice.type);
    const [start, end] = sourceSnapPoints(clock, [], [voice], durations).map(({ time }) => time);
    assert.equal(start, cue.start);
    assert.equal(end, clock.displayTime(cue.end));
    const after = voiceoverJoinAnchor(clock, 'start', end, .3);
    assert.equal(playback.position(after.frame, after.retimeOffset), 2.5);
    const before = voiceoverJoinAnchor(clock, 'end', 3.5, 1.25);
    assert.equal(playback.position(before.frame, before.retimeOffset), 1.2);
    assert.ok(Math.abs(box.left + box.width - end / clock.duration * width) < 1e-8);
});

test('indexed playback keeps only retained frames while the selected cut exposes decoded source frames', () => {
    const fps = 10;
    const starts = Float64Array.from([0, .03, .14, .2, .34, .35, .57, .61, .8, .91, 1.05]);
    const source = sourceClock({ fps, frames: 12 }, { starts, end: 1.2 }, 1.2);
    const cuts = [cutEvent(0, 1), cutEvent(3, 2), cutEvent(5, 1), cutEvent(9, 2)];
    const events = [...cuts, { id: 'freeze', type: 'freeze', frame: 6, durationMs: 300 }];
    const playback = outputClock(source, events, fps, outputGrid(source, events, fps));
    assert.equal(playback.anchorAt(0).frame, 1);
    assert.equal(playback.anchorAt(playback.duration).frame, 8);
    assert.equal(playback.eventPosition(cuts[1]), playback.eventPosition(cuts[2]));
    assert.equal(playback.eventPosition(cuts[3]), playback.duration);
    const expanded = expandCut(playback, source, cuts[1]);
    assert.ok(Math.abs(expanded.duration - playback.duration - .15) < 1e-8);
    assert.equal(expanded.anchorAt(expanded.position(3)).frame, 3);
    assert.equal(expanded.anchorAt(expanded.position(4) + .001).frame, 4);
    assert.equal(expanded.anchorAt(expanded.eventEnd(cuts[1]) + .001).frame, 6);
    for (let frame = 0; frame < playback.picture.duration; frame++) {
        const anchor = playback.picture.fromOutput(frame);
        assert.ok(![0, 3, 4, 5, 9, 10].includes(anchor.frame));
        assert.equal(playback.picture.toOutput(anchor.frame, anchor.retimeOffset), frame);
    }
});

test('a cut and displaced events and markers are saved and replayed as one history entry', async (t) => {
    const root = await mkdtemp(path.join(tmpdir(), 'screenflow-cuts-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    const { directory, id } = await projects.createProject(root, 'Example', 'First');
    const validate = createTimingValidation(async () => ({ FPS: '10', Frames: '80' }));
    const edit = (action, data) => durableHistory.editProject(directory, id, 'v1', action, data, validate);
    const source = { poolId: 'pool', id: 'clip', name: 'Capture' };
    const click = { id: randomUUID(), type: 'click', variant: 'single', frame: 22, point: { x: 10, y: 10 } };
    const voice = { id: randomUUID(), type: 'voiceover', frame: 25, text: 'Across the splice.' };
    const markers = [19, 22, 23].map((frame) => ({ id: randomUUID(), frame, note: '', highlighted: false }));
    const cut = cutEvent(20, 6);
    const events = (...changes) => ({ kind: 'events', changes: changes.map(([expected, event]) => ({
        id: (event ?? expected).id, expected, event,
    })) });
    await edit('commit', { kind: 'source', expected: null, source });
    await edit('commit', { kind: 'markers', expected: [], markers });
    await edit('commit', events([null, click], [null, voice]));
    const moved = await edit('commit', events([null, cut]));
    assert.deepEqual(moved.events.map(({ frame }) => frame), [19, 26, 20]);
    assert.deepEqual(moved.markers.map(({ frame }) => frame), [18, 19, 26]);
    assert.deepEqual((await edit('undo')).markers, markers);
    assert.deepEqual((await durableHistory.readEditor(directory, id, 'v1')).events, [click, voice]);
    assert.deepEqual((await edit('redo')).events, moved.events);
    await assert.rejects(edit('commit', events([moved.events[0], click])), { code: 'timeline-cut-start' });
    await assert.rejects(edit('commit', events([null, { ...click, id: randomUUID() }])), { code: 'timeline-cut-start' });
    await assert.rejects(edit('commit', events([cut, cutEvent(0, 80, cut.id)])), { code: 'timeline-cut-empty' });
    const removed = await edit('commit', events([cut, null]));
    assert.deepEqual(removed.markers, moved.markers);
    assert.deepEqual(removed.events, moved.events.slice(0, 2));
});

test('covered retime starts avoid collisions, keep their duration and can still span a cut', async () => {
    const validate = createTimingValidation(async () => ({ FPS: '10', Frames: '80' }));
    const slow = { id: 'slow', type: 'retime', mode: 'slowdown', frame: 15, durationFrames: 5, speed: 50 };
    const hold = { id: 'hold', type: 'retime', mode: 'freeze', frame: 20, durationMs: 1900 };
    const speed = { ...slow, id: 'speed', frame: 21, durationFrames: 9 };
    const cut = cutEvent(20, 4);
    const data = { source: { poolId: 'pool', id: 'clip' }, events: [slow, hold, speed], markers: [] };
    const moved = await validate(data, { ...data, events: [...data.events, cut] },
        { kind: 'events', changes: [{ expected: null, event: cut }] });
    assert.deepEqual(moved.changes.map(({ event }) => event), [
        { ...hold, frame: 24 }, { ...speed, frame: 24 },
    ]);
    const cutClip = cutEvent(1, 79);
    await assert.rejects(validate(data, { ...data, events: [...data.events, cutClip] },
        { kind: 'events', changes: [{ expected: null, event: cutClip }] }), { code: 'timeline-cut-placement' });
});

test('speed applies to retained frames on both sides of a splice and cut endpoints can leave one frame', () => {
    const source = sourceClock({ fps: 10, frames: 40 }, null, 4);
    const speed = { id: 'speed', type: 'slowdown', frame: 5, durationFrames: 20, speed: 50 };
    const hold = { id: 'hold', type: 'freeze', frame: 25, durationMs: 200 };
    const events = [speed, hold, cutEvent(10, 10)];
    assert.deepEqual(outputClock(source, events, 10).picture.segments
        .map(({ source, sourceEnd, start, end, speed }) => [source, sourceEnd, start, end, speed]),
        [[0, 5, 0, 5, 100], [5, 10, 5, 15, 50], [20, 25, 15, 25, 50], [25, 26, 25, 27, 0], [25, 40, 27, 42, 100]]);
    const one = outputClock(source, [cutEvent(0, 9), cutEvent(10, 30)], 10);
    assert.equal(one.duration, .1);
    assert.equal(one.anchorAt(one.duration).frame, 9);
});

test('timeline navigation visits repeated clips at mixed frame rates and keeps both sequence ends', () => {
    const a = { id: 'a', clipKey: 'original' };
    const b = { id: 'b', clipKey: randomUUID() };
    const sources = sequenceSources([a, b, { ...a, clipKey: randomUUID() }], new Map([
        ['a', { media: { frames: 30, fps: 30 } }],
        ['b', { media: { frames: 48, fps: 24 } }],
    ]));
    const clock = sequencePlayback(sources, sequenceTiming(sources, [], []).picture);
    const stops = timelineStops(clock, [{ time: 1 }, { time: 1.001 }]);
    assert.deepEqual(stops.map(([time]) => time), [0, 1, 3, 119 / 30]);
    assert.equal(neighboringStop(stops, 0, -1), undefined);
    assert.equal(neighboringStop(stops, 1, 1).frame, 78);
    assert.equal(neighboringStop(stops, 2, -1).frame, 30);
    assert.equal(neighboringStop(stops, 119 / 30, 1), undefined);
});

test('timeline navigation merges coincident events and visits both sides of expanded cuts', () => {
    const source = sourceClock({ fps: 10, frames: 40 }, null, 4);
    const cut = cutEvent(15, 10);
    const events = [cut, { id: 'click', type: 'click', frame: 2 },
        { id: 'voice', type: 'voiceover', frame: 3 },
        { id: 'zoom', type: 'zoom', frame: 8, durationFrames: 4 }];
    const playback = outputClock(source, events, 10);
    const times = clock => timelineStops(clock, sourceSnapPoints(clock, [{ id: 'm', frame: 27 }],
        events, new Map([['voice', 0.49]]))).map(([time]) => Math.round(time * 10));
    assert.deepEqual(times(playback), [0, 2, 3, 8, 12, 15, 17, 29]);
    assert.deepEqual(times(expandCut(playback, source, cut)), [0, 2, 3, 8, 12, 15, 25, 27, 39]);
});

test('timeline navigation distinguishes output offsets within a freeze', () => {
    const source = sourceClock({ fps: 25, frames: 125 }, null, 5);
    const hold = { id: 'hold', type: 'freeze', frame: 25, durationMs: 2000 };
    const clock = outputClock(source, [hold], 25);
    const stops = timelineStops(clock, sourceSnapPoints(clock, [], [hold], new Map()));
    assert.deepEqual(neighboringStop(stops, 2, -1), clock.nearestAnchor(1));
    assert.deepEqual(neighboringStop(stops, 1, 1), clock.nearestAnchor(3));
});
