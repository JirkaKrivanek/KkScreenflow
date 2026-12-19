import test from 'node:test';
import assert from 'node:assert/strict';
import { createGroupPlacement, eventTimeRange } from '../ui/project-editor/group-placement.mjs';
import { outputClock, outputGrid, sourceClock } from '../ui/project-editor/source-time.mjs';

const fps = 10;
const point = (id, frame, type = 'click') => ({ id, frame, type });
const zoom = (id, frame, durationFrames) => ({ id, frame, type: 'zoom', durationFrames, scale: 150 });
const retime = (id, frame, mode, durationFrames = 1) => ({
    id, frame, type: 'retime', mode, durationFrames, speed: 50, durationMs: 1000,
});

function setup(allEvents, ids, { trim, durations = new Map(), index, grab = ids[0] } = {}) {
    const source = sourceClock({ fps, frames: index?.starts.length ?? 100 }, index, 10);
    const make = (items, forceGrid = false) => {
        const grid = outputGrid(source, items, fps);
        return grid.error ? null : outputClock(source, items, fps, trim, grid, forceGrid);
    };
    const clock = make(allEvents);
    const group = ids.map((id) => allEvents.find((event) => id === event.id));
    const grabbed = group.find(({ id }) => id === grab);
    return createGroupPlacement({ clock, allEvents, group, grabbed, durations, makeClock: (items) => make(items, true) });
}

function nearest(placement, time, previous = null) {
    const search = placement.nearest(time, previous);
    let step;
    do {
        step = search.next();
    } while (!step.done);
    return step.value;
}

function frames(result) {
    return Array.from(result.moved.values()).map(({ frame }) => frame);
}

test('the group can jump a voiceover on another track without compressing its spacing', () => {
    const placement = setup([point('a', 8), point('b', 12), point('v', 30, 'voiceover')], ['a', 'b'], {
        durations: new Map([['v', 2]]),
    });
    const before = nearest(placement, 2.85);
    assert.deepEqual(frames(before), [25, 29]);
    const after = nearest(placement, 4.9, before);
    assert.deepEqual(frames(after), [50, 54]);
    assert.equal(after.changes.length, 2);
    assert.equal(nearest(placement, .8, after), null);
});

test('a group must leave existing cross-track overlaps and stay within the trimmed timeline', () => {
    const duration = new Map([['v', 1]]);
    const placement = setup([point('a', 20), zoom('b', 25, 10), point('v', 25, 'voiceover')], ['a', 'b'], {
        trim: { start: { frame: 15, retimeOffset: 0 }, end: { frame: 50, retimeOffset: 0 } },
        durations: duration,
    });
    assert.equal(placement.exact(.5, 'start'), null);
    assert.equal(nearest(placement, 0), null);
    assert.deepEqual(frames(nearest(placement, 4)), [35, 40]);
});

test('touching ends are allowed, while a point on the start of an interval collides', () => {
    const placement = setup([point('a', 5), zoom('b', 10, 5), point('other', 20)], ['a', 'b']);
    assert.ok(placement.exact(1, 'start'));
    assert.equal(placement.exact(1.5, 'start'), null);
    assert.ok(placement.exact(2.1, 'start'));
});

test('selected events can already overlap one another and move across a fixed freeze', () => {
    const placement = setup([point('a', 8), point('b', 8, 'voiceover'), retime('freeze', 30, 'freeze')], ['a', 'b'], {
        durations: new Map([['b', .4]]),
    });
    const result = nearest(placement, 4.1);
    assert.deepEqual(frames(result), [31, 31]);
    assert.equal(result.clock.eventPosition(result.item), 4.1);
});

test('a mixed group rebuilds its time map before positioning clicks and checking collisions', () => {
    const freeze = retime('freeze', 10, 'freeze');
    const click = point('click', 12);
    const placement = setup([freeze, click, point('other', 46)], ['freeze', 'click'], { grab: 'click' });
    const result = nearest(placement, 4.2);
    assert.equal(result.clock.eventPosition(result.item), 4.2);
    assert.equal(result.clock.eventPosition(result.moved.get('freeze')), 3);
    assert.equal(result.moved.get('click').frame, 32);
    const later = nearest(placement, 5.3, result);
    assert.ok(later.clock.eventEnd(later.moved.get('freeze')) <= later.clock.eventPosition(point('other', 46))
        || later.clock.eventPosition(later.moved.get('freeze')) > later.clock.eventPosition(point('other', 46)));
});

test('a group keeps unchanging ranges when moved through variable frame timestamps', () => {
    const starts = Array.from({ length: 60 }, (_, frame) => frame * .15 + (frame % 2 ? .03 : 0));
    const placement = setup([zoom('a', 5, 6), point('b', 12), point('edge', 36)], ['a', 'b'], {
        index: { starts, end: 9 },
    });
    const result = nearest(placement, 3.9);
    const movedZoom = result.moved.get('a');
    assert.equal(movedZoom.durationFrames, 6);
    assert.ok(Math.abs(result.clock.eventPosition(result.moved.get('b')) - result.clock.eventPosition(movedZoom)
        - (starts[12] - starts[5])) < .1);
    const range = eventTimeRange(result.clock, movedZoom, new Map());
    assert.ok(range.end <= 5.4);
});

test('when the group cannot fit, no candidate is returned', () => {
    const placement = setup([point('a', 5), point('b', 12), point('v', 0, 'voiceover')], ['a', 'b'], {
        durations: new Map([['v', 10]]),
    });
    assert.equal(nearest(placement, 8), null);
});
