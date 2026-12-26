const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { ResolveError } = require('./bridge.cjs');
const { outputZooms } = require('../../zoom-event.cjs');
const { clickTiming } = require('../../click-animation.cjs');

const { fixed, value, linked, tool, background, fusionFrame } = require('./fusion-tools.cjs');
const { addDeviceFrame } = require('./fusion-device-frame.cjs');
const { addClickEffects } = require('./fusion-clicks.cjs');

function contentScale(plan) {
    return (plan.frame?.contentScale ?? 100) / 100;
}

function spline(name, samples) {
    const keys = [...new Map(samples).entries()].sort(([a], [b]) => a - b);
    const keyframes = keys.map(([frame, number]) => `[${frame}] = { ${fixed(number)}, Flags = { Linear = true } }`);
    return `${name} = BezierSpline { KeyFrames = { ${keyframes.join(', ')} } }`;
}

function coordinate(event, raster, size, screenScale) {
    const center = (axis, dimension) => {
        const offset = (.5 - (event.point[axis] + .5) / dimension) * screenScale[axis];
        return Math.min(size / 2, Math.max(1 - size / 2, .5 + size * offset));
    };
    return { x: center('x', raster.width), y: 1 - center('y', raster.height), size };
}

function needsOutputCanvas(raster, viewport) {
    return viewport && (viewport.width !== raster.width || viewport.height !== raster.height);
}

function carriedClick(event, plan, origin, output) {
    const clip = plan.picture.byKey.get(event.clipKey);
    const fit = Math.min(output.width / origin.width, output.height / origin.height);
    const { frame } = plan;
    const border = frame?.enabled ? frame.innerLineWidth + frame.bezelWidth + frame.outerLineWidth : 0;
    const scale = (frame?.contentScale ?? 100) / (100 + 2 * border);
    const screen = { x: fit * scale * origin.width / output.width, y: fit * scale * origin.height / output.height };
    const zoom = outputZooms(plan.effects, plan.picture).findLast(({ event: zoomEvent, start }) =>
        zoomEvent.clipKey === event.clipKey && start < clip.end - 1);
    const view = zoom ? coordinate(zoom.event, origin, zoom.event.scale / 100, screen) : { x: .5, y: .5, size: 1 };
    return { ...event, point: {
        x: (view.x + ((event.point.x + .5) / origin.width - .5) * screen.x * view.size) * output.width - .5,
        y: (1 - view.y + ((event.point.y + .5) / origin.height - .5) * screen.y * view.size) * output.height - .5,
    }, appearance: { ...event.appearance,
        size: event.appearance.size * fit * scale * view.size * Math.min(origin.width, origin.height) / Math.min(output.width, output.height) } };
}

function effectSettings(plan, segment, raster, viewport, media) {
    const zooms = outputZooms(plan.effects, plan.picture).filter(({ event }) =>
        !segment.clipKey || segment.clipKey === event.clipKey);
    const scale = contentScale(plan);
    const fitOutput = needsOutputCanvas(raster, viewport);
    const tools = [tool('MediaIn1', 'MediaIn', { MediaSource: value('FuID { "Timeline" }') })];
    const crossing = media?.size ? plan.effects.filter((event) => {
        if (event.type !== 'click' || event.clipKey === segment.clipKey) return false;
        const start = plan.picture.toOutput(event.frame, event.retimeOffset);
        const { offsets, length } = clickTiming(event.variant, plan.fps);
        return start < segment.start && start + offsets.at(-1) + length > segment.start;
    }) : [];
    const local = crossing.length ? { ...plan, effects: plan.effects.filter((event) => event.clipKey === segment.clipKey) } : plan;
    let { foreground: last, x } = addClickEffects(tools, 'MediaIn1', local, segment, raster);
    if (!crossing.length && !fitOutput && !plan.frame?.enabled && scale === 1
        && !zooms.some(({ start }) => start < segment.end) && last === 'MediaIn1') return null;
    let screenSize = scale;
    if (plan.frame?.enabled) {
        const device = addDeviceFrame(tools, last, plan.frame, raster, x);
        last = device.foreground;
        screenSize = device.scale;
        x = device.x;
    } else if (!fitOutput && scale < 1) {
        x += 140;
        tools.push(tool('ContentScale', 'Transform', { Input: linked(last), Size: value(fixed(scale)), Edges: value(0) }, x));
        last = 'ContentScale';
    }
    const screenScale = { x: screenSize, y: screenSize };
    if (fitOutput) {
        const { width, height } = viewport;
        const fit = Math.min(width / raster.width, height / raster.height);
        // Give the zoom a transparent canvas at the target resolution. Merge
        // positions the source pixels against that canvas before any zoom.
        x += 140;
        tools.push(background('OutputCanvas', {
            UseFrameFormatSettings: value(0), Width: value(width), Height: value(height), TopLeftAlpha: value(0),
        }, x, 60));
        tools.push(tool('FitOutput', 'Merge', {
            Background: linked('OutputCanvas'), Foreground: linked(last),
            Size: value(fixed(fit * (plan.frame?.enabled ? 1 : scale))),
        }, x));
        last = 'FitOutput';
        screenScale.x *= fit * raster.width / width;
        screenScale.y *= fit * raster.height / height;
    }
    if (zooms.length) {
        let previous = { x: .5, y: .5, size: 1 };
        const samples = [[Math.min(0, zooms[0].start), previous]];
        for (const { event, start, end: boundary } of zooms) {
            const clipEnd = plan.picture.byKey?.get(segment.clipKey)?.end ?? plan.picture.duration;
            const end = Math.max(start + 1, Math.min(clipEnd - 1, boundary));
            const target = coordinate(event, raster, event.scale / 100, screenScale);
            const steps = Math.min(16, end - start);
            for (let i = 0; i <= steps; i += 1) {
                const t = i / steps;
                const mix = t * t * (3 - 2 * t);
                const values = Object.fromEntries(['x', 'y', 'size'].map((key) => [key, previous[key] + (target[key] - previous[key]) * mix]));
                samples.push([start + Math.round((end - start) * t), values]);
            }
            previous = target;
        }
        // Independent, clamped values preserve the same center during a return to 100% as the editor preview.
        for (const key of ['x', 'y', 'size']) {
            tools.push(spline(`Zoom_${key}`, samples.map(([frame, values]) => [fusionFrame(segment, frame), values[key]])));
        }
        tools.push(tool('ZoomCenter', 'XYPath', { X: linked('Zoom_x', 'Value'), Y: linked('Zoom_y', 'Value') }));
        x += 140;
        tools.push(tool('Zoom', 'Transform', { Input: linked(last), Size: linked('Zoom_size', 'Value'), Center: linked('ZoomCenter', 'Value') }, x));
        last = 'Zoom';
    }
    if (crossing.length) {
        const effects = crossing.map((event) => carriedClick(event, plan, media.get(event.clipKey)?.raster ?? raster, viewport ?? raster));
        ({ foreground: last, x } = addClickEffects(tools, last, { ...plan, effects }, segment, viewport ?? raster, x, 'Carry'));
    }
    if (last === 'MediaIn1') return null;
    tools.push(tool('MediaOut1', 'MediaOut', { Input: linked(last), Index: value('"0"') }, x + 140));
    return `{ Tools = ordered() {\n${tools.join(',\n')}\n} }\n`;
}

async function applyEffects(item, plan, segment, raster, viewport, media) {
    if (!raster?.width || !raster.height) throw new ResolveError('timeline-effects-failed');
    const settings = effectSettings(plan, segment, raster, viewport, media);
    if (!settings) return;
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'screenflow-fusion-'));
    try {
        const file = path.join(directory, 'Kk Screenflow.comp');
        await fs.writeFile(file, settings);
        if (!await item.ImportFusionComp(file)) throw new ResolveError('timeline-effects-failed');
    } finally {
        await fs.rm(directory, { recursive: true, force: true });
    }
}

module.exports = { effectSettings, applyEffects };
