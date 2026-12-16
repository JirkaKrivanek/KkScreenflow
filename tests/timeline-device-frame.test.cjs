const assert = require('node:assert/strict');
const { test } = require('node:test');
const { planTimelines } = require('../src/main/resolve/timeline-plan.cjs');
const { effectSettings } = require('../src/main/resolve/timeline-effects.cjs');

const landscape = { width: 1440, height: 960 };
const portrait = { width: 960, height: 1440 };
const frame = { enabled: true, bezelWidth: 7, outerLineWidth: 2, innerLineWidth: 1, outerRadius: 9, innerRadius: 4 };

function composition(raster, deviceFrame, events = [], viewport) {
    const [plan] = planTimelines({ languages: ['en'], events, markers: [], frame: deviceFrame },
        [], { FPS: '30', Frames: '120' }, 'Device', 'separate');
    return effectSettings(plan, plan.picture.segments[0], raster, viewport);
}

function node(settings, name) {
    const line = settings.split('\n').find(row => row.startsWith(name + ' = '));
    assert.ok(line, 'Missing ' + name);
    return line;
}

function control(line, field) {
    const part = line.split(' ' + field + ' = Input { Value = ')[1];
    assert.ok(part, 'Missing ' + field + ' in ' + line);
    return parseFloat(part);
}

function close(actual, expected) {
    assert.ok(Math.abs(actual - expected) < .0001, `${actual} ≈ ${expected}`);
}

test('landscape and portrait screens retain their aspect ratio with equal margins on all sides', () => {
    for (const raster of [landscape, portrait]) {
        const settings = composition(raster, frame);
        // 960 px / (1 + 20%) = 800 px. One percentage point means 8 output pixels.
        close(control(node(settings, 'Screen'), 'Size'), 800 / 960);
        for (const [mask, padding, radius] of [
            ['ScreenMask', 0, 32], ['DisplayMask', 8, 40], ['HousingMask', 64, 56], ['DeviceMask', 80, 72],
        ]) {
            const line = node(settings, mask);
            close(control(line, 'Width') * raster.width, raster.width * 800 / 960 + 2 * padding);
            close(control(line, 'Height') * raster.height, raster.height * 800 / 960 + 2 * padding);
            close(control(line, 'CornerRadius') * (400 + padding), radius);
        }
        assert.equal(control(node(settings, 'Canvas'), 'TopLeftAlpha'), 0);
    }
});

test('each zero-width line is omitted and either contour can have square corners', () => {
    const sharp = composition(landscape, { ...frame, outerRadius: 0, innerLineWidth: 0, outerLineColor: '#0080FF' });
    assert.doesNotMatch(sharp, /InnerLine|DisplayMask/u);
    assert.equal(control(node(sharp, 'DeviceMask'), 'CornerRadius'), 0);
    assert.equal(control(node(sharp, 'ScreenMask'), 'CornerRadius'), .08);
    close(control(node(sharp, 'OuterLine'), 'TopLeftGreen'), 128 / 255);
    const rounded = composition(portrait, { ...frame, innerRadius: 0, outerLineWidth: 0, innerLineColor: '#FF0000' });
    assert.doesNotMatch(rounded, /OuterLine|HousingMask/u);
    assert.equal(control(node(rounded, 'ScreenMask'), 'CornerRadius'), 0);
    assert.ok(control(node(rounded, 'DeviceMask'), 'CornerRadius') > 0);
    assert.equal(control(node(rounded, 'InnerLine'), 'TopLeftRed'), 1);
});

test('source clicks share the screen transform, and zoom centers the framed target then returns to neutral', () => {
    const point = { x: 360, y: 900 };
    const events = [
        { type: 'click', variant: 'single', frame: 2, point: { x: 0, y: 1439 } },
        { type: 'zoom', frame: 0, durationFrames: 8, point, scale: 200 },
        { type: 'zoom', frame: 10, durationFrames: 8, point, scale: 100 },
    ];
    const settings = composition(portrait, frame, events);
    assert.match(node(settings, 'Click1DiskMask'), /Center = Input \{ Value = \{ 0\.0005208, 0\.0003472 \}/u);
    for (const [name, source] of [
        ['ClickEvent1', 'Click1Disk'], ['Screen', 'ClickEvent1'], ['Display', 'Screen'], ['Housing', 'Display'], ['Device', 'Housing'],
        ['Zoom', 'Device'], ['MediaOut1', 'Zoom'],
    ]) assert.ok(node(settings, name).includes(`SourceOp = "${source}"`));
    const key = (axis, time) => parseFloat(node(settings, 'Zoom_' + axis).split(`[${time}] = { `)[1]);
    close(key('x', 8) + 2 * (800 / 960) * ((point.x + .5) / portrait.width - .5), .5);
    close(key('y', 8) - 2 * (800 / 960) * ((point.y + .5) / portrait.height - .5), .5);
    assert.deepEqual([4, 8, 14, 18].map(time => key('size', time)), [1.5, 2, 1.5, 1]);
    assert.deepEqual([key('x', 18), key('y', 18)], [.5, .5]);
});

test('missing and disabled frames preserve unframed exports', () => {
    assert.equal(composition(landscape, undefined), null);
    const events = [{ type: 'click', variant: 'single', frame: 2, point: { x: 700, y: 260 } }];
    const original = composition(landscape, undefined, events);
    assert.equal(composition(landscape, { ...frame, enabled: false }, events, landscape), original);
    assert.match(node(original, 'MediaOut1'), /SourceOp = "ClickEvent1"/u);
});

test('a reduced recording scales the frame and click highlights before the animated zoom', () => {
    const point = { x: 360, y: 900 };
    const events = [
        { type: 'click', variant: 'single', frame: 2, point },
        { type: 'zoom', frame: 0, durationFrames: 8, point, scale: 200 },
        { type: 'zoom', frame: 10, durationFrames: 8, point, scale: 100 },
    ];
    const unframed = composition(portrait, { contentScale: 80 });
    assert.equal(control(node(unframed, 'ContentScale'), 'Size'), .8);
    assert.match(node(unframed, 'MediaOut1'), /SourceOp = "ContentScale"/u);
    for (const enabled of [false, true]) {
        const settings = composition(portrait, { ...frame, enabled, contentScale: 80 }, events);
        const screenScale = enabled ? .8 / 1.2 : .8;
        if (enabled) {
            close(control(node(settings, 'Screen'), 'Size'), screenScale);
            close(control(node(settings, 'DeviceMask'), 'Width'), .8);
        } else {
            assert.match(node(settings, 'ContentScale'), /SourceOp = "ClickEvent1"/u);
        }
        assert.ok(node(settings, 'Zoom').includes(`SourceOp = "${enabled ? 'Device' : 'ContentScale'}"`));
        const key = (axis, time) => parseFloat(node(settings, 'Zoom_' + axis).split(`[${time}] = { `)[1]);
        close(key('x', 8) + 2 * screenScale * ((point.x + .5) / portrait.width - .5), .5);
        close(key('y', 8) - 2 * screenScale * ((point.y + .5) / portrait.height - .5), .5);
        assert.deepEqual([key('x', 18), key('y', 18), key('size', 18)], [.5, .5, 1]);
    }
});

test('zoom animates on the timeline canvas when the device and timeline orientations differ', () => {
    const point = { x: 360, y: 600 };
    const events = [{ type: 'zoom', frame: 0, durationFrames: 8, point, scale: 200 }];
    for (const [source, viewport] of [
        [portrait, { width: 1920, height: 1080 }],
        [landscape, { width: 1080, height: 1920 }],
    ]) {
        const settings = composition(source, frame, events, viewport);
        const fit = Math.min(viewport.width / source.width, viewport.height / source.height);
        const canvas = node(settings, 'OutputCanvas');
        assert.equal(control(canvas, 'Width'), viewport.width);
        assert.equal(control(canvas, 'Height'), viewport.height);
        assert.equal(control(canvas, 'TopLeftAlpha'), 0);
        assert.match(node(settings, 'FitOutput'), /Merge .*SourceOp = "Device"/u);
        close(control(node(settings, 'FitOutput'), 'Size'), fit);
        assert.match(node(settings, 'Zoom'), /SourceOp = "FitOutput"/u);
        const target = axis => parseFloat(node(settings, 'Zoom_' + axis).split('[8] = { ')[1]);
        close(target('x') + 2 * (800 / 960) * fit * (point.x + .5 - source.width / 2) / viewport.width, .5);
        close(target('y') - 2 * (800 / 960) * fit * (point.y + .5 - source.height / 2) / viewport.height, .5);
        assert.equal(composition(source, frame, events, source), composition(source, frame, events));
    }
});

test('an unframed recording is contained in the output canvas even with no events', () => {
    const square = { width: 1080, height: 1080 };
    for (const percentage of [100, 75]) {
        const settings = composition(landscape, { contentScale: percentage }, [], square);
        assert.equal(control(node(settings, 'OutputCanvas'), 'Width'), 1080);
        assert.equal(control(node(settings, 'OutputCanvas'), 'Height'), 1080);
        close(control(node(settings, 'FitOutput'), 'Size') * landscape.width, 1080 * percentage / 100);
        assert.match(node(settings, 'FitOutput'), /SourceOp = "MediaIn1"/u);
    }
});
