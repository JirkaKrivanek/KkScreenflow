const test = require('node:test');
const assert = require('node:assert/strict');
const { cursorTargets, cursorKeys } = require('../src/main/resolve/fusion-cursor.cjs');
const { effectSettings } = require('../src/main/resolve/timeline-effects.cjs');
const { planTimelines } = require('../src/main/resolve/timeline-plan.cjs');

const raster = { width: 1000, height: 500 };
const cursor = { enabled: true, shape: 'circle', timeout: 1 };
const click = (frame, x = 200) => ({ type: 'click', variant: 'single', frame, point: { x, y: 125 } });
const build = (events, settings) => planTimelines({ languages: ['en'], events, markers: [], cursor: settings },
    [], { FPS: '30', Frames: '300' }, 'Cursor', 'separate')[0];
const comp = (plan) => effectSettings(plan, plan.picture.segments[0], raster);
const segment = { start: 0, end: 300 };

test('no cursor without clicks or opt-in, single click keeps its animation and stationary cursor', () => {
    assert.equal(comp(build([], cursor)), null);
    const events = [click(40)];
    assert.doesNotMatch(comp(build(events)), /Cursor/);
    const settings = comp(build(events, cursor));
    assert.match(settings, /CursorMask = EllipseMask/);
    assert.match(settings, /Cursor_x = BezierSpline .*\[40\] = \{ 0.2005,/);
    assert.match(settings, /Cursor_y = BezierSpline .*\[40\] = \{ 0.749,/);
    assert.match(settings, /CursorVisibility = BezierSpline .*\[39\] = \{ 0,.*\[40\] = \{ 1,.*\[69\] = \{ 1,.*\[70\] = \{ 0,/);
    assert.match(settings, /Cursor = Merge .*SourceOp = "ClickEvent1"/);
    assert.match(settings, /MediaOut1 = MediaOut .*SourceOp = "Cursor"/);
    const arrow = comp(build(events, { ...cursor, shape: 'arrow' }));
    assert.match(arrow, /CursorMask = PolylineMask .*Closed = true.*X = 0, Y = 0/);
});

test('motion continues while hidden, touching windows merge, first and last frames clamp visibility', () => {
    const targets = [{ time: 20, x: 0, y: 1 }, { time: 180, x: 1, y: 0 }];
    const keys = cursorKeys(targets, 40, segment);
    assert.deepEqual(keys.visibility, [[19, 0], [20, 1], [59, 1], [60, 0], [139, 0], [140, 1], [219, 1], [220, 0]]);
    assert.deepEqual(keys.positions.find(p => p.time === 100), { time: 100, x: .5, y: .5 });
    assert.equal(keys.positions.find(p => p.time === 140).x, .84375);
    assert.deepEqual(keys.positions.at(-1), targets[1]);
    assert.equal(cursorKeys(targets, 40, { start: 60, end: 140 }), null);
    assert.deepEqual(cursorKeys(targets, 80, segment).visibility, [[19, 0], [20, 1], [259, 1], [260, 0]]);
    assert.deepEqual(cursorKeys(targets, 18000, segment).visibility, [[19, 0], [20, 1], [299, 1], [300, 0]]);
    assert.equal(cursorKeys(targets, 18000, { start: 0, end: 20 }), null);
    assert.deepEqual(cursorKeys([{ time: 299 }], 30, segment).visibility, [[298, 0], [299, 1], [299, 1], [300, 0]]);
});

test('coordinates use output fit, per-clip rasters, zoom interpolation and last click per frame', () => {
    const plan = build([{ type: 'zoom', frame: 0, durationFrames: 10, scale: 200, point: { x: 499, y: 249 } },
        click(10), click(5), click(10, 600)], cursor);
    const targets = cursorTargets(plan, raster, raster);
    assert.deepEqual(targets.map(p => p.time), [5, 10]);
    assert.ok(Math.abs(targets[0].x - .05125) < 1e-8);
    assert.ok(Math.abs(targets[1].x - .702) < 1e-8);
    const mixed = build([{ ...click(0), clipKey: 'portrait' }], cursor);
    const media = new Map([['portrait', { raster: { width: 500, height: 1000 } }]]);
    assert.deepEqual(cursorTargets(mixed, raster, raster, media), [{ time: 0, x: .47525, y: .8745 }]);
});

test('cursor uses output time including hold offsets and the local Fusion clock on retimed segments', () => {
    const plan = build([{ type: 'freeze', frame: 10, durationMs: 200 },
        { type: 'slowdown', frame: 20, durationFrames: 20, speed: 50 },
        { ...click(10), retimeOffset: 3 }, click(30, 800)], cursor);
    assert.deepEqual(cursorTargets(plan, raster, raster).map(p => p.time), [13, 46]);
    const [, hold, middle, slow, tail] = plan.picture.segments;
    assert.match(effectSettings(plan, hold, raster), /CursorVisibility = BezierSpline .*\[3\] = \{ 1,/);
    assert.match(effectSettings(plan, middle, raster), /Cursor = Merge/);
    assert.match(effectSettings(plan, slow, raster), /Cursor_x = BezierSpline .*\[10\] = \{ 0.8005,/);
    assert.match(effectSettings(plan, tail, raster), /CursorVisibility = BezierSpline .*\[10\] = \{ 0,/);
});
