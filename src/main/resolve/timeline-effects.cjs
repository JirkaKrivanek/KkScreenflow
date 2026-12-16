const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { ResolveError } = require('./bridge.cjs');
const { outputZooms } = require('../../zoom-event.cjs');

const { fixed, value, linked, tool } = require('./fusion-tools.cjs');
const { addDeviceFrame } = require('./fusion-device-frame.cjs');
const clickGraphSpacing = 560;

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

function addClickPulse(tools, background, { event, frame, length }, segment, raster, index) {
    const local = frame - segment.start;
    const unit = Math.min(raster.width, raster.height) / raster.width;
    const hold = event.variant === 'long' ? .44 : 0;
    const release = (progress) => hold + (1 - hold) * progress;
    const center = value(`{ ${fixed((event.point.x + .5) / raster.width)}, ${fixed(1 - (event.point.y + .5) / raster.height)} }`);
    const wave = [[0, .027], [hold, .027], [release(.19), .061], [release(.4), .087], [1, .113]];
    const crest = [[0, .94], [hold, .94], [release(.42), .72], [1, 0]];
    const layers = [
        { name: 'Echo', color: [.29, .89, 1], stroke: .002,
            size: [[0, .035], [release(.2), .055], [release(.5), .109], [1, .155]],
            opacity: [[0, 0], [release(.2), 0], [release(.45), .52], [1, 0]] },
        { name: 'Outline', color: [.025, .09, .16], stroke: .008, size: wave,
            opacity: crest.map(([time, alpha]) => [time, alpha * .83]) },
        { name: 'Ring', color: [.3, .94, 1], stroke: .004, size: wave, opacity: crest },
        { name: 'Core', color: [.95, 1, 1],
            size: [[0, .018], [hold, .018], [release(.16), .021], [release(.52), .008], [1, .008]],
            opacity: [[0, 1], [hold, 1], [release(.2), .86], [release(.57), 0], [1, 0]] },
    ];
    for (const [layerIndex, layer] of layers.entries()) {
        const node = `Click${index}${layer.name}`;
        const x = (index - 1) * clickGraphSpacing + (layerIndex + 1) * 140;
        const keyframes = (samples, scale = 1) => samples.map(([time, amount]) => [local + Math.round(time * length), amount * scale]);
        tools.push(spline(`${node}Diameter`, keyframes(layer.size, unit)));
        tools.push(spline(`${node}Opacity`, [[local - 1, 0], ...keyframes(layer.opacity)]));
        const diameter = linked(`${node}Diameter`, 'Value');
        // Fusion's ellipse controls both use horizontal frame units. Equal axes form a circle.
        tools.push(tool(`${node}Mask`, 'EllipseMask', {
            UseFrameFormatSettings: value(0), MaskWidth: value(raster.width), MaskHeight: value(raster.height),
            Center: center, Width: diameter, Height: diameter,
            Solid: value(layer.stroke ? 0 : 1), ...(layer.stroke ? { BorderWidth: value(fixed(layer.stroke * unit)) } : {}),
        }, x, -100));
        const [red, green, blue] = layer.color;
        tools.push(tool(`${node}Color`, 'Background', {
            UseFrameFormatSettings: value(0), Width: value(raster.width), Height: value(raster.height),
            TopLeftRed: value(red), TopLeftGreen: value(green), TopLeftBlue: value(blue),
            EffectMask: linked(`${node}Mask`, 'Mask'),
        }, x, -50));
        tools.push(tool(node, 'Merge', {
            Background: linked(background), Foreground: linked(`${node}Color`), Blend: linked(`${node}Opacity`, 'Value'),
        }, x));
        background = node;
    }
    return background;
}

function needsOutputCanvas(raster, viewport) {
    return viewport && (viewport.width !== raster.width || viewport.height !== raster.height);
}

function effectSettings(plan, segment, raster, viewport) {
    const zooms = outputZooms(plan.effects, plan.picture);
    const clicks = plan.effects.filter(({ type }) => type === 'click').flatMap((event) => {
        const start = plan.picture.toOutput(event.frame, event.retimeOffset);
        const pulses = event.variant === 'double' ? [start, start + Math.max(1, Math.round(plan.fps * .19))] : [start];
        const length = Math.max(4, Math.round(plan.fps * (event.variant === 'long' ? .76 : .34)));
        return pulses.filter((frame) => frame < segment.end && frame + length > segment.start)
            .map((frame) => ({ event, frame, length }));
    });
    const scale = contentScale(plan);
    const fitOutput = needsOutputCanvas(raster, viewport);
    if (!fitOutput && !plan.frame?.enabled && scale === 1 && !zooms.some(({ start }) => start < segment.end) && !clicks.length) return null;
    const tools = [tool('MediaIn1', 'MediaIn', { MediaSource: value('FuID { "Timeline" }') })];
    let last = 'MediaIn1';
    for (const [index, { event, frame, length }] of clicks.entries()) {
        last = addClickPulse(tools, last, { event, frame, length }, segment, raster, index + 1);
    }
    let x = clicks.length * clickGraphSpacing;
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
        tools.push(tool('OutputCanvas', 'Background', {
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
        const samples = [[0, previous]];
        for (const { event, start, end: boundary } of zooms) {
            const end = Math.max(start + 1, Math.min(plan.picture.duration - 1, boundary));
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
            tools.push(spline(`Zoom_${key}`, samples.map(([frame, values]) => [frame - segment.start, values[key]])));
        }
        tools.push(tool('ZoomCenter', 'XYPath', { X: linked('Zoom_x', 'Value'), Y: linked('Zoom_y', 'Value') }));
        x += 140;
        tools.push(tool('Zoom', 'Transform', { Input: linked(last), Size: linked('Zoom_size', 'Value'), Center: linked('ZoomCenter', 'Value') }, x));
        last = 'Zoom';
    }
    tools.push(tool('MediaOut1', 'MediaOut', { Input: linked(last), Index: value('"0"') }, x + 140));
    return `{ Tools = ordered() {\n${tools.join(',\n')}\n} }\n`;
}

async function applyEffects(item, plan, segment, raster, viewport) {
    if (!raster?.width || !raster.height) throw new ResolveError('timeline-effects-failed');
    const settings = effectSettings(plan, segment, raster, viewport);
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
