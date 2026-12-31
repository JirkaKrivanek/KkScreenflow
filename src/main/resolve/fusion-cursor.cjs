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

function cursorKeys(targets, timeoutSeconds, fps, segment) {
    const timeout = timeoutSeconds * fps;
    const fade = .5 * fps;
    const minimumHidden = 2 * fps;
    // Merge on the full timeline before selecting segments. A cut must never restart a fade.
    const windows = [];
    for (const { time } of targets) {
        const previous = windows.at(-1);
        const start = time - timeout;
        const end = time + timeout;
        if (previous && start - previous.end < 2 * fade + minimumHidden) previous.end = end;
        else windows.push({ start: previous ? start : time, end });
    }
    const visibility = windows.flatMap(({ start, end }, i) => {
        const onset = i ? start - fade : start - 1;
        if (start - (i ? fade : 0) >= segment.end || end + fade <= segment.start) return [];
        return [[onset, 0], [start, 1], [end, 1], [end + fade, 0]];
    });
    if (!visibility.length) return null;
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

// Trace the rounded silhouette relative to its top hotspot (117, 95) in the 196 x 212 reference.
const roundedArrow = [
    [117, 95], [119, 95.2], [121, 96], [123, 97.5], [175, 151],
    [176.5, 153], [177.3, 155], [177.5, 157], [177.2, 159], [176.4, 161],
    [175, 162.6], [173, 163.8], [170, 164.5], [146, 164.5], [143, 165], [141, 166.2],
    [122, 182.5], [120, 183.5], [117, 184], [115, 183.7], [113, 182.8],
    [111.5, 181.4], [110.5, 179.5], [110, 177], [110, 103], [110.5, 100],
    [111.5, 98], [113, 96.5], [115, 95.5],
].map(([x, y]) => [(x - 117) / 89, (y - 95) / 89]);

function addCursor(tools, foreground, x, plan, segment, raster, media) {
    const targets = cursorTargets(plan, raster, media);
    const keys = cursorKeys(targets, plan.cursor.timeout, plan.fps, segment);
    if (!keys) return { foreground, x };
    const { width, height } = raster;
    const size = .034 * Math.min(width, height);
    const { shape } = plan.cursor;
    const arrow = shape !== 'circle';
    const mask = { UseFrameFormatSettings: value(0), MaskWidth: value(width), MaskHeight: value(height), Solid: value(1) };
    if (arrow) {
        // The tip sits at the center of the transparent foreground.
        const points = shape === 'roundedArrow' ? roundedArrow : [[0, 0], [.05, .86], [.25, .66], [.42, 1], [.59, .92], [.42, .58], [.71, .55]];
        const vertices = points.map(([u, v]) =>
            `{ Linear = true, X = ${fixed(u * size / width)}, Y = ${fixed(-v * size / height)} }`);
        mask.Polyline = value(`Polyline { Closed = true, Points = { ${vertices.join(', ')} } }`);
    } else {
        mask.Width = mask.Height = value(fixed(size / width));
    }
    x += 140;
    tools.push(tool('CursorMask', arrow ? 'PolylineMask' : 'EllipseMask', mask, x, -110));
    const [gray, alpha, opacity] = {
        circle: [.35, .55, 1],
        arrow: [.12, .9, 1],
        // Keep the fill opaque under the mask. Merge controls translucency and fades
        // together, without relying on how Background handles RGB at partial alpha.
        roundedArrow: [.98, 1, .53],
    }[shape];
    tools.push(background('CursorColor', {
        UseFrameFormatSettings: value(0), Width: value(width), Height: value(height),
        TopLeftRed: value(gray), TopLeftGreen: value(gray), TopLeftBlue: value(gray), TopLeftAlpha: value(alpha),
        EffectMask: linked('CursorMask', 'Mask'),
    }, x, -55));
    for (const axis of ['x', 'y']) {
        tools.push(spline('Cursor_' + axis, keys.positions.map((p) => [fusionFrame(segment, p.time), p[axis]])));
    }
    tools.push(tool('CursorCenter', 'XYPath', { X: linked('Cursor_x', 'Value'), Y: linked('Cursor_y', 'Value') }));
    tools.push(spline('CursorVisibility', keys.visibility.map(([time, level]) => [fusionFrame(segment, time), level * opacity])));
    tools.push(tool('Cursor', 'Merge', { Background: linked(foreground), Foreground: linked('CursorColor'),
        Center: linked('CursorCenter', 'Value'), Blend: linked('CursorVisibility', 'Value') }, x));
    return { foreground: 'Cursor', x };
}

module.exports = { addCursor, cursorKeys, cursorTargets };
