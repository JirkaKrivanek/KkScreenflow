import test from 'node:test';
import assert from 'node:assert/strict';
import { createGroupPlacement, eventTimeRange } from '../ui/project-editor/group-placement.mjs';
import { outputClock, outputGrid, sourceClock } from '../ui/project-editor/source-time.mjs';

const fps = 10;
const point = (id, frame, type = 'click') => ({ id, frame, type });
const zoom = (id, frame, durationFrames) => ({
    id, frame, type: 'zoom', durationFrames, scale: 150, point: { x: 0, y: 0 }, easing: 'ease-in-out',
});
const retime = (id, frame, mode, durationFrames = 1) => ({
    id, frame, type: 'retime', mode, durationFrames, speed: 50, durationMs: 1000,
});

function setup(allEvents, ids, { durations = new Map(), index, grab = ids[0] } = {}) {
    const source = sourceClock({ fps, frames: index?.starts.length ?? 100 }, index, 10);
    const make = (items, forceGrid = false) => {
        const grid = outputGrid(source, items, fps);
        return grid.error ? null : outputClock(source, items, fps, grid, forceGrid);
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

test('a group must leave existing cross-track overlaps and stay within the retained timeline', () => {
    const duration = new Map([['v', 1]]);
    const placement = setup([point('a', 20), zoom('b', 25, 10), point('v', 25, 'voiceover'),
        retime('left', 0, 'cut', 15), retime('right', 50, 'cut', 50)], ['a', 'b'], {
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

test('touching zooms move together across a change in source frame rate', () => {
    const starts = Array.from({ length: 60 }, (_, frame) => frame < 24 ? frame / 20 : 1.2 + (frame - 24) / 10);
    const items = [zoom('in', 4, 8), { ...zoom('out', 12, 8), scale: 100 }];
    const placement = setup(items, ['in', 'out'], { index: { starts, end: 4.8 } });
    const moved = nearest(placement, 2);
    assert.deepEqual(frames(moved), [32, 36]);
    assert.deepEqual([...moved.moved.values()].map(({ durationFrames }) => durationFrames), [4, 4]);
    assert.equal(moved.clock.eventEnd(moved.moved.get('in')), moved.clock.eventPosition(moved.moved.get('out')));
    const returnPlacement = setup([...moved.moved.values()], ['in', 'out'], { index: { starts, end: 4.8 }, grab: 'out' });
    const returned = nearest(returnPlacement, .6);
    assert.deepEqual(frames(returned), [4, 12]);
    assert.deepEqual([...returned.moved.values()].map(({ durationFrames }) => durationFrames), [8, 8]);
});

test('a group can be moved by any member for every combination of event types', () => {
    const kinds = [
        (id, frame) => point(id, frame),
        (id, frame) => zoom(id, frame, 3),
        (id, frame) => point(id, frame, 'voiceover'),
        (id, frame) => retime(id, frame, 'slowdown', 3),
        (id, frame) => retime(id, frame, 'freeze'),
        (id, frame) => retime(id, frame, 'cut', 3),
    ];
    const selections = kinds.map((kind) => [kind('a', 8), kind('b', 14)]);
    for (let mask = 1; mask < 2 ** kinds.length; mask++) {
        const group = kinds.flatMap((kind, index) => mask & (1 << index) ? [kind(String(index), 8 + index * 6)] : []);
        if (group.length > 1) selections.push(group);
    }

    for (const events of selections) {
        const ids = events.map(({ id }) => id);
        const durations = new Map(events.filter(({ type }) => type === 'voiceover').map(({ id }) => [id, .4]));
        for (const grab of ids) {
            const label = `${events.map(({ type, mode }) => mode ?? type).join(', ')} from ${grab}`;
            const placement = setup(events, ids, { grab, durations });
            const result = nearest(placement, placement.origin + 3);
            assert.ok(result, label);
            assert.equal(result.changes.length, events.length, label);
            for (const event of events) {
                const next = result.moved.get(event.id);
                const { start } = eventTimeRange(result.clock, next, durations);
                assert.ok(Math.abs(start - placement.ranges.get(event.id).start - 3) < 1 / fps, label);
                assert.equal(next.durationFrames, event.durationFrames, label);
            }
        }
    }
});

test('when the group cannot fit, no candidate is returned', () => {
    const placement = setup([point('a', 5), point('b', 12), point('v', 0, 'voiceover')], ['a', 'b'], {
        durations: new Map([['v', 10]]),
    });
    assert.equal(nearest(placement, 8), null);
});

test('snapping a group by a voiceover keeps both joins clear of the stationary recording', () => {
    const placement = setup([point('a', 5, 'voiceover'), point('b', 3), point('fixed', 40, 'voiceover')],
        ['a', 'b'], { durations: new Map([['a', 1.01], ['fixed', 1.01]]) });
    assert.deepEqual(frames(placement.exact(4, 'end', 'start')), [29, 27]);
    assert.equal(placement.exact(5.01, 'start', 'end'), null); // The click would land inside fixed.
    const trailing = setup([point('a', 5, 'voiceover'), point('b', 25), point('fixed', 40, 'voiceover')],
        ['a', 'b'], { durations: new Map([['a', 1.01], ['fixed', 1.01]]) });
    assert.deepEqual(frames(trailing.exact(5.01, 'start', 'end')), [51, 71]);
});
