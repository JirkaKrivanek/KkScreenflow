const { outputZooms } = require('../../zoom-event.cjs');
const { zoomSamples } = require('./fusion-zoom.cjs');
const { spline, fixed, value, linked, tool, background, fusionFrame } = require('./fusion-tools.cjs');

// Match Fusion's linear interpolation between the actual zoom keys, including mid-zoom clicks.
function viewAt(samples, frame) {
    const index = samples.findLastIndex(([time]) => time <= frame);
    const [start, from] = samples[index];
    if (!samples[index + 1]) return from;
    const [end, to] = samples[index + 1];
    const t = (frame - start) / (end - start);
    const mix = (key) => from[key] + (to[key] - from[key]) * t;
    return { x: mix('x'), y: mix('y'), size: mix('size') };
}

function cursorTargets(plan, raster, output, media) {
    const { frame, picture, effects } = plan;
    const border = frame?.enabled ? frame.innerLineWidth + frame.bezelWidth + frame.outerLineWidth : 0;
    const scale = (frame?.contentScale ?? 100) / (100 + 2 * border);
    const views = new Map();
    const targets = new Map();
    const zooms = outputZooms(effects, picture);
    for (const event of effects) {
        if (event.type !== 'click') continue;
        const time = picture.toOutput(event.frame, event.retimeOffset);
        const { width, height } = media?.get(event.clipKey)?.raster ?? raster;
        const fit = Math.min(output.width / width, output.height / height) * scale;
        if (!views.has(event.clipKey)) {
            const local = zooms.filter(({ event: zoom }) => zoom.clipKey === event.clipKey);
            const screen = { x: fit * width / output.width, y: fit * height / output.height };
            const end = picture.byKey?.get(event.clipKey)?.end ?? picture.duration;
            views.set(event.clipKey, local.length ? zoomSamples(local, { width, height }, screen, end)
                : [[0, { x: .5, y: .5, size: 1 }]]);
        }
        const view = viewAt(views.get(event.clipKey), time);
        // Only one hotspot can be shown per output frame. Keep the last click, preserving all pulses.
        targets.set(time, {
            time,
            x: view.x + (event.point.x + .5 - width / 2) * fit * view.size / output.width,
            y: view.y - (event.point.y + .5 - height / 2) * fit * view.size / output.height,
        });
    }
    return [...targets.values()].sort((a, b) => a.time - b.time);
}

function cursorKeys(targets, timeout, segment) {
    const windows = [];
    for (const { time } of targets) {
        const start = Math.max(segment.start, targets[0].time, time - timeout);
        const end = Math.min(segment.end, time + timeout);
        if (end <= start) continue;
        const previous = windows.at(-1);
        if (previous && start <= previous.end) previous.end = Math.max(previous.end, end);
        else windows.push({ start, end });
    }
    if (!windows.length) return null;
    const visibility = windows.flatMap(({ start, end }) => [
        [start - 1, 0], [start, 1], [end - 1, 1], [end, 0],
    ]);
    // Keep motion independent from visibility. Sample the same global curve on both sides of cuts.
    const positions = [];
    for (const [i, from] of targets.entries()) {
        const to = targets[i + 1];
        if (!to) {
            if (from.time < segment.end) positions.push(from);
            break;
        }
        if (to.time < segment.start) continue;
        if (from.time >= segment.end) break;
        const duration = to.time - from.time;
        const steps = Math.min(32, duration);
        for (let j = 0; j < steps; j++) {
            const offset = Math.round(j * duration / steps);
            const t = offset / duration;
            const mix = t * t * (3 - 2 * t);
            positions.push({ time: from.time + offset, x: from.x + (to.x - from.x) * mix, y: from.y + (to.y - from.y) * mix });
        }
        positions.push(to);
    }
    return { positions, visibility };
}

function addCursor(tools, foreground, x, plan, segment, raster, output, media) {
    const targets = cursorTargets(plan, raster, output, media);
    const keys = cursorKeys(targets, Math.round(plan.cursor.timeout * plan.fps), segment);
    if (!keys) return { foreground, x };
    const { width, height } = output;
    const size = .034 * Math.min(width, height);
    const arrow = plan.cursor.shape === 'arrow';
    const mask = { UseFrameFormatSettings: value(0), MaskWidth: value(width), MaskHeight: value(height), Solid: value(1) };
    if (arrow) {
        // The tip sits at the center of the transparent foreground.
        const points = [[0, 0], [.05, .86], [.25, .66], [.42, 1], [.59, .92], [.42, .58], [.71, .55]];
        const vertices = points.map(([u, v]) =>
            `{ Linear = true, X = ${fixed(u * size / width)}, Y = ${fixed(-v * size / height)} }`);
        mask.Polyline = value(`Polyline { Closed = true, Points = { ${vertices.join(', ')} } }`);
    } else {
        mask.Width = mask.Height = value(fixed(size / width));
    }
    x += 140;
    tools.push(tool('CursorMask', arrow ? 'PolylineMask' : 'EllipseMask', mask, x, -110));
    const gray = value(arrow ? .12 : .35);
    tools.push(background('CursorColor', {
        UseFrameFormatSettings: value(0), Width: value(width), Height: value(height),
        TopLeftRed: gray, TopLeftGreen: gray, TopLeftBlue: gray, TopLeftAlpha: value(arrow ? .9 : .55),
        EffectMask: linked('CursorMask', 'Mask'),
    }, x, -55));
    for (const axis of ['x', 'y']) {
        tools.push(spline('Cursor_' + axis, keys.positions.map((p) => [fusionFrame(segment, p.time), p[axis]])));
    }
    tools.push(tool('CursorCenter', 'XYPath', { X: linked('Cursor_x', 'Value'), Y: linked('Cursor_y', 'Value') }));
    tools.push(spline('CursorVisibility', keys.visibility.map(([time, alpha]) => [fusionFrame(segment, time), alpha])));
    tools.push(tool('Cursor', 'Merge', { Background: linked(foreground), Foreground: linked('CursorColor'),
        Center: linked('CursorCenter', 'Value'), Blend: linked('CursorVisibility', 'Value') }, x));
    return { foreground: 'Cursor', x };
}

module.exports = { addCursor, cursorKeys, cursorTargets };
