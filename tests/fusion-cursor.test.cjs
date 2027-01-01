const test = require('node:test');
const assert = require('node:assert/strict');
const { cursorTargets, cursorKeys } = require('../src/main/resolve/fusion-cursor.cjs');
const { readFile } = require('node:fs/promises');
const { effectSettings, applyEffects } = require('../src/main/resolve/timeline-effects.cjs');
const { planTimelines, sequencePicture } = require('../src/main/resolve/timeline-plan.cjs');

const raster = { width: 1000, height: 500 };
const cursor = { enabled: true, shape: 'circle', timeout: 1, moveDelay: 1, hideBetweenClicks: true };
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
    assert.match(settings, /CursorVisibility = BezierSpline .*\[39\] = \{ 0,.*\[40\] = \{ 0.55,.*\[70\] = \{ 0.55,.*\[85\] = \{ 0,/);
    assert.match(settings, /Cursor = Merge .*SourceOp = "ClickEvent1"/);
    assert.match(settings, /MediaOut1 = MediaOut .*SourceOp = "Cursor"/);
    const arrow = comp(build(events, { ...cursor, shape: 'arrow' }));
    assert.match(arrow, /CursorMask = PolylineMask .*Closed = true.*X = 0, Y = 0/);
});

test('long gaps fade at the first hotspot and ease between the two waits', () => {
    const targets = [{ time: 0, x: 0, y: 1 }, { time: 360, x: 1, y: 0 }];
    const settings = { ...cursor, timeout: 2 };
    const full = { start: 0, end: 500 };
    const keys = cursorKeys(targets, settings, 30, full);
    assert.deepEqual(keys.visibility, [[-1, 0], [0, 1], [60, 1], [75, 0], [225, 0], [240, 1], [420, 1], [435, 0]]);
    assert.deepEqual(keys.positions.find(p => p.time === 270), { time: 270, x: 0, y: 1 });
    assert.deepEqual(keys.positions.find(p => p.time === 300), { time: 300, x: .5, y: .5 });
    assert.equal(keys.positions.find(p => p.time === 285).x, .15625);
    assert.deepEqual(keys.positions.find(p => p.time === 330), { time: 330, x: 1, y: 0 });
    assert.deepEqual(keys.positions.at(-1), targets[1]);
    assert.ok(keys.positions.filter(p => p.time < 270).every(p => p.x === 0 && p.y === 1));
    assert.ok(keys.positions.filter(p => p.time > 330).every(p => p.x === 1 && p.y === 0));

    const slice = (start, end) => cursorKeys(targets, settings, 30, { start, end });
    assert.equal(slice(75, 225), null);
    assert.deepEqual(slice(65, 70).visibility, keys.visibility.slice(0, 4));
    assert.deepEqual(slice(226, 230).visibility, keys.visibility.slice(4));
    for (const [start, end] of [[226, 230], [250, 260], [290, 300], [300, 310], [340, 350]]) {
        assert.deepEqual(slice(start, end).positions, keys.positions);
    }
    const longTimeout = { ...settings, timeout: 600 };
    assert.deepEqual(cursorKeys(targets, longTimeout, 30, full).visibility, [[-1, 0], [0, 1], [18360, 1], [18375, 0]]);
    assert.deepEqual(cursorKeys([{ time: 299 }], cursor, 25, segment).visibility, [[298, 0], [299, 1], [324, 1], [336.5, 0]]);
    assert.equal(cursorKeys([{ time: 20 }], cursor, 30, { start: 0, end: 20 }), null);
});

test('one frame below threshold stays visible, equality permits fades and zero delay removes both waits', () => {
    const targets = (time) => [{ time: 0, x: 0, y: 0 }, { time, x: 1, y: 1 }];
    const full = { start: 0, end: 400 };
    const keys = (time, settings = cursor, fps = 30) => cursorKeys(targets(time), settings, fps, full);
    assert.deepEqual(keys(209).visibility, [[-1, 0], [0, 1], [239, 1], [254, 0]]);
    assert.ok(keys(209).positions[1].x > 0);
    assert.deepEqual(keys(209).positions.at(-2), { time: 179, x: 1, y: 1 });
    assert.deepEqual(keys(210).visibility, [[-1, 0], [0, 1], [30, 1], [45, 0], [105, 0], [120, 1], [240, 1], [255, 0]]);
    assert.equal(keys(209, cursor, 30000 / 1001).visibility.length, 4);
    assert.equal(keys(210, cursor, 30000 / 1001).visibility.length, 8);
    assert.deepEqual(cursorKeys(targets(209), cursor, 30, { start: 70, end: 80 }).visibility, keys(209).visibility);

    const zero = { ...cursor, moveDelay: 0 };
    assert.equal(keys(149, zero).visibility.length, 4);
    const zeroKeys = keys(150, zero);
    assert.deepEqual(zeroKeys.visibility, [[-1, 0], [0, 1], [30, 1], [45, 0], [105, 0], [120, 1], [180, 1], [195, 0]]);
    assert.deepEqual(zeroKeys.positions[1], { time: 120, x: 0, y: 0 });
    assert.ok(zeroKeys.positions.find(p => p.time === 121).x > 0);
    assert.ok(zeroKeys.positions.find(p => p.time === 149).x < 1);
    assert.deepEqual(zeroKeys.positions.at(-1), targets(150)[1]);
});

test('short gaps hold both cursor coordinates before the click regardless of visibility settings', () => {
    const events = [click(0, 100), { ...click(150), point: { x: 800, y: 375 } }];
    for (const hideBetweenClicks of [true, false]) {
        for (const timeout of [2, 600]) {
            const graph = comp(build(events, { ...cursor, timeout, hideBetweenClicks }));
            assert.match(graph, /Cursor_x = BezierSpline .*\[120\] = \{ 0.8005,.*\[150\] = \{ 0.8005,/);
            assert.match(graph, /Cursor_y = BezierSpline .*\[120\] = \{ 0.249,.*\[150\] = \{ 0.249,/);
        }
    }
});

test('short moves reserve time for motion and keep the requested wait when possible', () => {
    for (const [gap, moveDelay, fps, arrival] of [
        [1, 1, 30, 1], [2, 1, 30, 1], [9, 1, 30, 5], [30, 1, 30, 8],
        [150, 3, 30, 60], [150, 0, 30, 150], [150, 1, 30000 / 1001, 150 - 30000 / 1001],
    ]) {
        const targets = [{ time: 0, x: 0, y: 1 }, { time: gap, x: 1, y: 0 }];
        const { positions } = cursorKeys(targets, { ...cursor, moveDelay }, fps, segment);
        assert.equal(positions.find(p => p.x === 1).time, arrival);
        assert.ok(positions.every((p, i) => !i || p.time > positions[i - 1].time));
        assert.deepEqual(positions.at(-1), targets[1]);
    }
});

test('keeping the cursor visible removes only the fades between clicks', () => {
    const events = [click(5, 100), { ...click(220, 800), showClick: false }, click(240, 450)];
    const visible = comp(build(events, { ...cursor, hideBetweenClicks: false }));
    const hidden = comp(build(events, cursor));
    const legacy = comp(build(events, { enabled: true, shape: 'circle', timeout: 1, moveDelay: 1 }));
    const lines = (graph, prefix) => graph.split('\n').filter(line => line.startsWith(prefix));
    assert.deepEqual(lines(visible, 'Cursor_'), lines(hidden, 'Cursor_'));
    assert.equal(legacy, hidden);
    const visibility = (graph) => [...lines(graph, 'CursorVisibility')[0].matchAll(/\[(\d+)\] = \{ ([\d.]+),/g)]
        .map(([, time, blend]) => [Number(time), Number(blend)]);
    assert.deepEqual(visibility(visible), [[4, 0], [5, .55], [270, .55], [285, 0]]);
    assert.deepEqual(visibility(hidden), [[4, 0], [5, .55], [35, .55], [50, 0], [115, 0], [130, .55], [270, .55], [285, 0]]);
    assert.equal(lines(visible, 'ClickEvent').length, lines(hidden, 'ClickEvent').length);
    const gap = { start: 60, end: 100 };
    const targets = cursorTargets(build(events, cursor), raster);
    assert.equal(cursorKeys(targets, cursor, 30, gap), null);
    assert.deepEqual(cursorKeys(targets, { ...cursor, hideBetweenClicks: false }, 30, gap).positions[0], targets[0]);
});

test('a long move crosses a source clip boundary with the same curve and short gaps on either side', async () => {
    const clips = [{ clipKey: 'first' }, { clipKey: 'second' }];
    const events = [
        { ...click(0, 100), clipKey: 'first' },
        { ...click(20, 200), clipKey: 'first', showClick: false },
        { ...click(90, 800), clipKey: 'second', showClick: false },
        { ...click(120, 900), clipKey: 'second' },
    ];
    const data = { languages: ['en'], events, markers: [], clips, cursor: { ...cursor, timeout: 2, moveDelay: 2 } };
    const properties = { FPS: '30', Frames: '270' };
    const source = await sequencePicture(data, clips.map(() => ({ properties })));
    const [plan] = planTimelines(source.data, [], properties, 'Cursor', 'separate', undefined, source);
    assert.deepEqual(cursorTargets(plan, raster).map(p => p.time), [0, 20, 360, 390]);
    const [first, second] = plan.picture.segments;
    const earlier = effectSettings(plan, first, raster);
    const later = effectSettings(plan, second, raster);
    for (const [graph, start] of [[earlier, 0], [later, 270]]) {
        const x = graph.split('\n').find(line => line.startsWith('Cursor_x = '));
        for (const [time, value] of [[240, '0.2005'], [270, '0.5005'], [300, '0.8005']]) {
            assert.ok(x.includes(`[${time - start}] = { ${value},`), x);
        }
        assert.equal(graph.match(/ClickEvent\d+ = Merge/g).length, 1);
    }
    assert.match(earlier, /CursorVisibility = BezierSpline .*\[80\] = \{ 0.55,.*\[95\] = \{ 0,.*\[165\] = \{ 0,.*\[180\] = \{ 0.55,/);
    assert.match(later, /Cursor_x = BezierSpline .*\[90\] = \{ 0.8005,.*\[98\] = \{ 0.9005,.*\[120\] = \{ 0.9005,/);
});

test('source cursor and highlights share all animated pan and zoom transforms including midpoints', () => {
    const noDelay = { ...cursor, moveDelay: 0 };
    const events = [click(0, 300), click(10, 500), click(10, 600)];
    const plan = build([{ type: 'zoom', frame: 0, durationFrames: 10, scale: 200, point: { x: 600, y: 260 } }, ...events], noDelay);
    const targets = cursorTargets(plan, raster);
    assert.deepEqual(targets.map(p => p.time), [0, 10]);
    const mid = cursorKeys(targets, noDelay, 30, segment).positions.find(p => p.time === 5);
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
    for (const graph of [settings, fitted, comp(build(events, noDelay))]) {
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
    assert.match(effectSettings(plan, hold, raster), /CursorVisibility = BezierSpline .*\[3\] = \{ 0.55,/);
    assert.match(effectSettings(plan, middle, raster), /Cursor = Merge/);
    assert.match(effectSettings(plan, slow, raster), /Cursor_x = BezierSpline .*\[10\] = \{ 0.8005,/);
    assert.match(effectSettings(plan, tail, raster), /CursorVisibility = BezierSpline .*\[10\] = \{ 0.55,.*\[25\] = \{ 0,/);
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
    assert.match(comp(build([hidden[0]], cursor)), /CursorVisibility = BezierSpline .*\[5\] = \{ 0.55,.*\[35\] = \{ 0.55,.*\[50\] = \{ 0,/);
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

test('all cursor outlines share the fill motion, opacity and fade', () => {
    for (const [shape, opacity] of [['circle', .55], ['arrow', .9], ['roundedArrow', .75]]) {
        const graph = comp(build([click(5)], { ...cursor, shape }));
        const node = name => graph.split('\n').find(line => line.startsWith(name + ' = '));
        assert.match(node('CursorEdgeColor'), /TopLeftRed = Input \{ Value = 0.025 .*SourceOp = "CursorEdgeMask"/);
        assert.match(node('CursorShape'), /Background = Input \{ SourceOp = "CursorEdgeColor".*Foreground = Input \{ SourceOp = "CursorColor"/);
        assert.match(node('Cursor'), /SourceOp = "CursorShape".*SourceOp = "CursorCenter".*SourceOp = "CursorVisibility"/);
        assert.ok(node('CursorVisibility').includes(`[35] = { ${opacity},`));
        assert.ok(node('CursorVisibility').includes('[50] = { 0,'));
        if (shape === 'circle') {
            assert.match(node('CursorEdgeMask'), /Width = Input \{ Value = 0.01853 /);
        } else {
            const vertices = name => [...node(name).matchAll(/X = ([-.\d]+), Y = ([-.\d]+)/g)]
                .map(([, x, y]) => [x * raster.width, y * raster.height]);
            const fill = vertices('CursorMask');
            const edge = vertices('CursorEdgeMask');
            assert.equal(edge.length, fill.length);
            assert.ok(edge[0][1] > fill[0][1]);
            for (const [i, [x, y]] of fill.entries()) {
                const [u, v] = fill[(i + 1) % fill.length];
                const [a, b] = edge[i];
                const distance = Math.abs((a - x) * (v - y) - (b - y) * (u - x)) / Math.hypot(u - x, v - y);
                assert.ok(Math.abs(distance - 17 * .045) < .001);
            }
        }
    }
});

test('rounded arrow uses a masked opaque fill and a single Merge opacity envelope over different backgrounds', () => {
    const settings = comp(build([click(5), click(200)], { ...cursor, shape: 'roundedArrow', moveDelay: 0 }));
    const node = name => settings.split('\n').find(line => line.startsWith(name + ' = '));
    const fill = node('CursorColor');
    assert.match(fill, /TopLeftAlpha = Input \{ Value = 1 \}, EffectMask = Input \{ SourceOp = "CursorMask", Source = "Mask"/);
    assert.match(node('Cursor'), /Foreground = Input \{ SourceOp = "CursorShape".*Blend = Input \{ SourceOp = "CursorVisibility"/);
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
    assert.match(node('Cursor'), /Background = Input \{ SourceOp = "MediaIn1".*Foreground = Input \{ SourceOp = "CursorShape".*Blend = Input \{ SourceOp = "CursorVisibility"/);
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
