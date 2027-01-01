const { spline, fixed, value, linked, tool, background, fusionFrame } = require('./fusion-tools.cjs');

function cursorTargets(plan, raster, media) {
    const targets = new Map();
    for (const event of plan.effects) {
        if (event.type !== 'click') continue;
        const time = plan.picture.toOutput(event.frame, event.retimeOffset);
        const { width, height } = media?.get(event.clipKey)?.raster ?? raster;
        // The last hotspot wins on a shared output frame. All click pulses remain independent.
        targets.set(time, { time, x: (event.point.x + .5) / width, y: 1 - (event.point.y + .5) / height });
    }
    return [...targets.values()].sort((a, b) => a.time - b.time);
}

function cursorKeys(targets, { timeout: timeoutSeconds, moveDelay, hideBetweenClicks }, fps, segment) {
    if (!targets.length) return null;
    const timeout = timeoutSeconds * fps;
    const delay = moveDelay * fps;
    const fade = .5 * fps;
    const hideThreshold = (2 * timeoutSeconds + 3 + 2 * moveDelay) * fps;
    const windows = [];
    const positions = [];
    let visibleFrom = targets[0].time;
    // Use output times for both fades and motion so cuts never restart either curve.
    for (const [i, from] of targets.entries()) {
        const to = targets[i + 1];
        const longGap = to && to.time - from.time >= hideThreshold;
        if (!to || (longGap && hideBetweenClicks)) {
            windows.push({ start: visibleFrom, end: from.time + timeout });
            if (to) visibleFrom = to.time - timeout - 2 * delay;
        }
        if (from.time >= segment.end || (to && to.time < segment.start)) continue;
        if (positions.at(-1)?.time !== from.time) positions.push(from);
        if (!to) continue;

        const moveStart = longGap ? to.time - timeout - delay : from.time;
        // Reserve a quarter second for motion, or half the gap for very close clicks.
        const gap = to.time - from.time;
        const minimumMove = Math.ceil(Math.min(fps / 4, gap / 2));
        const moveEnd = longGap ? to.time - delay : Math.max(from.time + minimumMove, to.time - delay);
        const duration = longGap ? timeout : moveEnd - moveStart;
        const steps = Math.min(32, Math.ceil(duration));
        if (longGap) positions.push({ ...from, time: moveStart });
        for (let j = 1; j < steps; j++) {
            const step = j * duration / steps;
            const offset = Number.isInteger(duration) ? Math.round(step) : step;
            const t = offset / duration;
            const mix = t * t * (3 - 2 * t);
            positions.push({ time: moveStart + offset, x: from.x + (to.x - from.x) * mix, y: from.y + (to.y - from.y) * mix });
        }
        if (moveEnd < to.time) positions.push({ ...to, time: moveEnd });
        positions.push(to);
    }
    const visibility = windows.flatMap(({ start, end }, i) => {
        const onset = i ? start - fade : start - 1;
        if ((i ? onset : start) >= segment.end || end + fade <= segment.start) return [];
        return [[onset, 0], [start, 1], [end, 1], [end + fade, 0]];
    });
    return visibility.length ? { positions, visibility } : null;
}

// Trace the rounded silhouette relative to its top hotspot (117, 95) in the 196 x 212 reference.
const roundedArrow = [
    [117, 95], [119, 95.2], [121, 96], [123, 97.5], [175, 151],
    [176.5, 153], [177.3, 155], [177.5, 157], [177.2, 159], [176.4, 161],
    [175, 162.6], [173, 163.8], [170, 164.5], [146, 164.5], [143, 165], [141, 166.2],
    [122, 182.5], [120, 183.5], [117, 184], [115, 183.7], [113, 182.8],
    [111.5, 181.4], [110.5, 179.5], [110, 177], [110, 103], [110.5, 100],
    [111.5, 98], [113, 96.5], [115, 95.5],
].map(([x, y]) => [(x - 117) / 89, (y - 95) / 89]);

const sharpArrow = [[0, 0], [.05, .86], [.25, .66], [.42, 1], [.59, .92], [.42, .58], [.71, .55]];

// Offset adjacent sides in square-pixel space before normalizing for the raster.
// The two arrow paths wind in opposite directions in screen coordinates.
function outline(points, distance) {
    const normals = points.map(([x, y], i) => {
        const [u, v] = points[(i + 1) % points.length];
        const length = Math.hypot(u - x, v - y);
        return [(v - y) / length, (x - u) / length];
    });
    return points.map(([x, y], i) => {
        const [a, b] = normals.at(i - 1);
        const [c, d] = normals[i];
        const scale = distance / (1 + a * c + b * d);
        return [x + (a + c) * scale, y + (b + d) * scale];
    });
}

function addCursor(tools, foreground, x, plan, segment, raster, media) {
    const targets = cursorTargets(plan, raster, media);
    const keys = cursorKeys(targets, plan.cursor, plan.fps, segment);
    if (!keys) return { foreground, x };
    const { width, height } = raster;
    const size = .034 * Math.min(width, height);
    const { shape } = plan.cursor;
    const [gray, opacity] = { circle: [.35, .55], arrow: [.12, .9], roundedArrow: [.35, .75] }[shape];
    const points = shape === 'roundedArrow' ? roundedArrow : sharpArrow;
    const stroke = .045;
    function addLayer(name, shade, border) {
        const mask = { UseFrameFormatSettings: value(0), MaskWidth: value(width), MaskHeight: value(height), Solid: value(1) };
        if (shape === 'circle') {
            mask.Width = mask.Height = value(fixed(size * (1 + 2 * border) / width));
        } else {
            const path = border ? outline(points, shape === 'arrow' ? -border : border) : points;
            const vertices = path.map(([u, v]) =>
                `{ Linear = true, X = ${fixed(u * size / width)}, Y = ${fixed(-v * size / height)} }`);
            mask.Polyline = value(`Polyline { Closed = true, Points = { ${vertices.join(', ')} } }`);
        }
        x += 140;
        tools.push(tool(name + 'Mask', shape === 'circle' ? 'EllipseMask' : 'PolylineMask', mask, x, -165));
        tools.push(background(name + 'Color', {
            UseFrameFormatSettings: value(0), Width: value(width), Height: value(height),
            TopLeftRed: value(shade), TopLeftGreen: value(shade), TopLeftBlue: value(shade), TopLeftAlpha: value(1),
            EffectMask: linked(name + 'Mask', 'Mask'),
        }, x, -110));
    }
    addLayer('CursorEdge', .025, stroke);
    addLayer('Cursor', gray, 0);
    // Apply opacity and movement once to the complete silhouette.
    tools.push(tool('CursorShape', 'Merge', {
        Background: linked('CursorEdgeColor'), Foreground: linked('CursorColor'),
    }, x, -55));
    for (const axis of ['x', 'y']) {
        tools.push(spline('Cursor_' + axis, keys.positions.map((p) => [fusionFrame(segment, p.time), p[axis]])));
    }
    tools.push(tool('CursorCenter', 'XYPath', { X: linked('Cursor_x', 'Value'), Y: linked('Cursor_y', 'Value') }));
    tools.push(spline('CursorVisibility', keys.visibility.map(([time, level]) => [fusionFrame(segment, time), level * opacity])));
    tools.push(tool('Cursor', 'Merge', { Background: linked(foreground), Foreground: linked('CursorShape'),
        Center: linked('CursorCenter', 'Value'), Blend: linked('CursorVisibility', 'Value') }, x));
    return { foreground: 'Cursor', x };
}

module.exports = { addCursor, cursorKeys, cursorTargets };
