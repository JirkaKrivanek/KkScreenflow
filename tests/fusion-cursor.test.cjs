const test = require('node:test');
const assert = require('node:assert/strict');
const { cursorTargets, cursorKeys } = require('../src/main/resolve/fusion-cursor.cjs');
const { readFile } = require('node:fs/promises');
const { effectSettings, applyEffects } = require('../src/main/resolve/timeline-effects.cjs');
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
    assert.match(settings, /CursorVisibility = BezierSpline .*\[39\] = \{ 0,.*\[40\] = \{ 1,.*\[70\] = \{ 1,.*\[85\] = \{ 0,/);
    assert.match(settings, /Cursor = Merge .*SourceOp = "ClickEvent1"/);
    assert.match(settings, /MediaOut1 = MediaOut .*SourceOp = "Cursor"/);
    const arrow = comp(build(events, { ...cursor, shape: 'arrow' }));
    assert.match(arrow, /CursorMask = PolylineMask .*Closed = true.*X = 0, Y = 0/);
});

test('half-second fades leave at least two seconds fully hidden and never interrupt motion', () => {
    const targets = [{ time: 20, x: 0, y: 1 }, { time: 180, x: 1, y: 0 }];
    const keys = cursorKeys(targets, 1, 30, segment);
    assert.deepEqual(keys.visibility, [[19, 0], [20, 1], [50, 1], [65, 0], [135, 0], [150, 1], [210, 1], [225, 0]]);
    assert.deepEqual(keys.positions.find(p => p.time === 100), { time: 100, x: .5, y: .5 });
    assert.equal(keys.positions.find(p => p.time === 140).x, .84375);
    assert.deepEqual(keys.positions.at(-1), targets[1]);
    assert.equal(cursorKeys(targets, 1, 30, { start: 65, end: 135 }), null);
    assert.deepEqual(cursorKeys(targets, 1, 30, { start: 55, end: 57 }).visibility, keys.visibility.slice(0, 4));
    assert.deepEqual(cursorKeys(targets, 1, 30, { start: 136, end: 140 }).visibility, keys.visibility.slice(4));
    assert.equal(cursorKeys(targets, 600, 30, { start: 0, end: 20 }), null);
    assert.deepEqual(cursorKeys(targets, 600, 30, segment).visibility, [[19, 0], [20, 1], [18180, 1], [18195, 0]]);
    assert.deepEqual(cursorKeys([{ time: 299 }], 1, 25, segment).visibility, [[298, 0], [299, 1], [324, 1], [336.5, 0]]);
});

test('one frame below threshold suppresses both fades, equality permits them even across a cut', () => {
    const keys = (time, fps = 30) => cursorKeys([{ time: 0 }, { time }], 1, fps, segment).visibility;
    assert.deepEqual(keys(149), [[-1, 0], [0, 1], [179, 1], [194, 0]]);
    assert.deepEqual(keys(150), [[-1, 0], [0, 1], [30, 1], [45, 0], [105, 0], [120, 1], [180, 1], [195, 0]]);
    assert.equal(keys(149, 30000 / 1001).length, 4);
    assert.equal(keys(150, 30000 / 1001).length, 8);
    assert.deepEqual(cursorKeys([{ time: 0 }, { time: 149 }], 1, 30, { start: 70, end: 80 }).visibility, keys(149));
});

test('source cursor and highlights share all animated pan and zoom transforms including midpoints', () => {
    const events = [click(0, 300), click(10, 500), click(10, 600)];
    const plan = build([{ type: 'zoom', frame: 0, durationFrames: 10, scale: 200, point: { x: 600, y: 260 } }, ...events], cursor);
    const targets = cursorTargets(plan, raster);
    assert.deepEqual(targets.map(p => p.time), [0, 10]);
    const mid = cursorKeys(targets, 1, 30, segment).positions.find(p => p.time === 5);
    assert.equal(mid.x, .4505);
    assert.equal(mid.y, .749);
    const settings = comp(plan);
    assert.match(settings, /Cursor = Merge .*SourceOp = "ClickEvent3"/);
    assert.match(settings, /Zoom = Transform .*Input = Input \{ SourceOp = "Cursor"/);
    assert.match(settings, /Zoom_size = BezierSpline .*\[5\] = \{ 1.5,/);
    assert.match(settings, /Zoom_x = BezierSpline .*\[5\] = \{ 0.3995,/);
    assert.match(settings, /MediaOut1 = MediaOut .*SourceOp = "Zoom"/);
    const fitted = effectSettings(plan, segment, raster, { width: 1080, height: 1920 });
    assert.match(fitted, /FitOutput = Merge .*Foreground = Input \{ SourceOp = "Cursor"/);
    assert.match(fitted, /Zoom = Transform .*SourceOp = "FitOutput"/);
    for (const graph of [settings, fitted, comp(build(events, cursor))]) {
        assert.match(graph, /Cursor_x = BezierSpline .*\[5\] = \{ 0.4505,.*\[10\] = \{ 0.6005,/);
        assert.match(graph, /CursorMask = EllipseMask .*MaskWidth = Input \{ Value = 1000 .*Width = Input \{ Value = 0.017 /);
    }
    const mixed = build([{ ...click(0), clipKey: 'portrait' }], cursor);
    const media = new Map([['portrait', { raster: { width: 500, height: 1000 } }]]);
    assert.deepEqual(cursorTargets(mixed, raster, media), [{ time: 0, x: .401, y: .8745 }]);
});

test('rounded arrow is a translucent gray solid with a centered hotspot and reference proportions', () => {
    const settings = comp(build([click(0)], { ...cursor, shape: 'roundedArrow' }));
    assert.match(settings, /CursorMask = PolylineMask .*Solid = Input \{ Value = 1 .*Closed = true/);
    assert.match(settings, /CursorColor = Background .*TopLeftRed = Input \{ Value = 0.35 .*TopLeftAlpha = Input \{ Value = 1 /);
    const mask = settings.split('\n').find(line => line.startsWith('CursorMask'));
    const points = [...mask.matchAll(/X = ([-.\d]+), Y = ([-.\d]+)/g)].map(([, x, y]) =>
        [117 + Math.round(x * raster.width * 89 / 17), 95 - Math.round(y * raster.height * 89 / 17)]);
    assert.deepEqual(points[0], [117, 95]);
    for (const [px, py] of [[110, 103], [110, 177], [117, 184], [175, 151], [146, 165]]) {
        assert.ok(points.some(([x, y]) => Math.abs(x - px) <= 1 && Math.abs(y - py) <= 1));
    }
});

test('cursor uses output time including hold offsets and the local Fusion clock on retimed segments', () => {
    const plan = build([{ type: 'freeze', frame: 10, durationMs: 200 },
        { type: 'slowdown', frame: 20, durationFrames: 20, speed: 50 },
        { ...click(10), retimeOffset: 3 }, click(30, 800)], cursor);
    assert.deepEqual(cursorTargets(plan, raster).map(p => p.time), [13, 46]);
    const [, hold, middle, slow, tail] = plan.picture.segments;
    assert.match(effectSettings(plan, hold, raster), /CursorVisibility = BezierSpline .*\[3\] = \{ 1,/);
    assert.match(effectSettings(plan, middle, raster), /Cursor = Merge/);
    assert.match(effectSettings(plan, slow, raster), /Cursor_x = BezierSpline .*\[10\] = \{ 0.8005,/);
    assert.match(effectSettings(plan, tail, raster), /CursorVisibility = BezierSpline .*\[10\] = \{ 1,.*\[25\] = \{ 0,/);
});

test('hidden click waypoints retain timing, trajectory and visibility with any combination of highlights', () => {
    const events = [click(5, 100), click(55, 800), click(130, 300), click(220, 500)];
    const mixed = events.map((e, i) => ({ ...e, showClick: i === 0 || i === 3 }));
    const hidden = events.map(e => ({ ...e, showClick: false }));
    const curves = graph => graph.split('\n').filter(line => /^Cursor(_[xy]|Visibility) =/.test(line));
    const baseline = curves(comp(build(events, cursor)));
    const graph = comp(build(mixed, cursor));
    assert.deepEqual(curves(graph), baseline);
    assert.match(graph, /Cursor_x = BezierSpline .*\[5\] = \{ 0.1005,.*\[55\] = \{ 0.8005,.*\[130\] = \{ 0.3005,.*\[220\] = \{ 0.5005,/);
    assert.equal(graph.match(/ClickEvent\d+ = Merge/g).length, 2);
    assert.equal(comp(build(mixed)).trim(), comp(build([events[0], events[3]])).trim());
    const onlyCursor = comp(build(hidden, cursor));
    assert.deepEqual(curves(onlyCursor), baseline);
    assert.doesNotMatch(onlyCursor, /ClickEvent/);
    assert.match(onlyCursor, /Cursor = Merge .*SourceOp = "MediaIn1"/);
    assert.equal(comp(build(hidden)), null);
    assert.match(comp(build([hidden[0]], cursor)), /CursorVisibility = BezierSpline .*\[5\] = \{ 1,.*\[35\] = \{ 1,.*\[50\] = \{ 0,/);
});

test('hidden animation never spills into the next clip', () => {
    const plan = build([{ ...click(9), clipKey: 'first', variant: 'long', showClick: false }]);
    const media = new Map([['first', { raster }], ['second', { raster }]]);
    const next = { start: 10, end: 100, clipKey: 'second' };
    assert.equal(effectSettings(plan, next, raster, raster, media), null);
    const graph = effectSettings({ ...plan, cursor }, next, raster, raster, media);
    assert.doesNotMatch(graph, /CarryClick|ClickEvent/);
    assert.match(graph, /Cursor = Merge/);
});

test('rounded arrow uses a masked opaque fill and a single Merge opacity envelope over different backgrounds', () => {
    const settings = comp(build([click(5), click(200)], { ...cursor, shape: 'roundedArrow' }));
    const node = name => settings.split('\n').find(line => line.startsWith(name + ' = '));
    const fill = node('CursorColor');
    assert.match(fill, /TopLeftAlpha = Input \{ Value = 1 \}, EffectMask = Input \{ SourceOp = "CursorMask", Source = "Mask"/);
    assert.match(node('Cursor'), /Foreground = Input \{ SourceOp = "CursorColor".*Blend = Input \{ SourceOp = "CursorVisibility"/);
    const rgb = [...fill.matchAll(/TopLeft(?:Red|Green|Blue) = Input \{ Value = ([\d.]+)/g)].map(m => Number(m[1]));
    assert.deepEqual(rgb, [.35, .35, .35]);
    const keys = [...node('CursorVisibility').matchAll(/\[(\d+)\] = \{ ([\d.]+), Flags = \{ Linear = true/g)]
        .map(([, time, blend]) => [Number(time), Number(blend)]);
    assert.deepEqual(keys, [[4, 0], [5, .75], [35, .75], [50, 0], [155, 0], [170, .75], [230, .75], [245, 0]]);
    const over = (background, blend, coverage = 1) => background.map((channel, i) =>
        Math.round(channel + coverage * blend * (255 * rgb[i] - channel)));
    const opacity = keys[1][1];
    const dark = [17, 21, 26];
    assert.deepEqual(over(dark, opacity), [71, 72, 73]);
    assert.deepEqual(over([45, 75, 114], opacity), [78, 86, 95]);
    assert.deepEqual(over([220, 230, 240], opacity), [122, 124, 127]);
    assert.deepEqual(over(dark, opacity / 2), [44, 47, 50]);
    assert.deepEqual(over(dark, opacity, .5), over(dark, opacity / 2));
    assert.deepEqual(over(dark, opacity, 0), dark);
    assert.deepEqual(over(dark, 0), dark);
});

test('the imported rounded arrow stays gray on black and white in both encoded and linear light', async () => {
    const plan = build([{ ...click(5), showClick: false }], { ...cursor, shape: 'roundedArrow' });
    let file;
    await applyEffects({ async ImportFusionComp(path) {
        file = await readFile(path, 'utf8');
        return true;
    } }, plan, plan.picture.segments[0], raster);
    const lines = file.split('\n');
    const node = (name) => {
        const matches = lines.filter(line => line.startsWith(name + ' = '));
        assert.equal(matches.length, 1);
        return matches[0];
    };
    assert.match(node('MediaOut1'), /SourceOp = "Cursor"/);
    assert.match(node('Cursor'), /Background = Input \{ SourceOp = "MediaIn1".*Foreground = Input \{ SourceOp = "CursorColor".*Blend = Input \{ SourceOp = "CursorVisibility"/);
    const color = node('CursorColor');
    const channels = [...color.matchAll(/TopLeft(Red|Green|Blue|Alpha) = Input \{ Value = ([\d.]+) \}/g)];
    assert.equal(channels.length, 4);
    const rgba = Object.fromEntries(channels.map(([, channel, value]) => [channel, Number(value)]));
    assert.deepEqual(rgba, { Red: .35, Green: .35, Blue: .35, Alpha: 1 });
    const blend = Number(node('CursorVisibility').match(/\[5\] = \{ ([\d.]+),/)[1]);
    assert.equal(blend, .75);
    // Compare the two limiting neutral backgrounds. When Fusion values are linear,
    // convert the composited result to sRGB for the display comparison.
    const over = [0, 1].map(bg => bg + (rgba.Red - bg) * blend);
    assert.deepEqual(over.map(v => Math.round(255 * v)), [67, 131]);
    assert.deepEqual(over.map(v => Math.round(255 * (1.055 * v ** (1 / 2.4) - .055))), [140, 190]);
});
