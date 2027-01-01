const { clickScale, clickTiming, clickLayers } = require('../../click-animation.cjs');
const { fixed, value, linked, tool, background, fusionFrame } = require('./fusion-tools.cjs');

const layerSpacing = 140;

function curve(tools, name, frames, values) {
    const numbers = values.map(fixed);
    if (numbers.every((number) => number === numbers[0])) return value(numbers[0]);
    const keys = frames.map((frame, i) => {
        if (numbers[i - 1] === numbers[i] && numbers[i + 1] === numbers[i]) return null;
        return `[${frame}] = { ${numbers[i]}, Flags = { Linear = true } }`;
    }).filter(Boolean);
    tools.push(`${name} = BezierSpline { KeyFrames = { ${keys.join(', ')} } }`);
    return linked(name, 'Value');
}

function createPulse(tools, foreground, event, segment, start, length, raster, index, x) {
    const { width, height } = raster;
    const { size, softEdge, color } = event.appearance;
    const px = Math.min(width, height) * clickScale * size / 100;
    const unit = px / width;
    const verticalUnit = px / height;
    const baseX = (event.point.x + .5) / width;
    const baseY = 1 - (event.point.y + .5) / height;
    const steps = Math.min(24, length);
    const offsets = Array.from({ length: steps + 1 }, (_, step) => Math.round(step * length / steps));
    const frames = offsets.map((offset) => fusionFrame(segment, start + offset));
    const poses = offsets.map((offset) => clickLayers(event.style, event.variant, offset / length, color));
    const format = {
        UseFrameFormatSettings: value(0), MaskWidth: value(width), MaskHeight: value(height),
        Solid: value(1), SoftEdge: value(fixed(softEdge)),
    };

    function addLayer(i) {
        const layer = poses[0][i];
        const node = `Click${index}${layer.name}`;
        const samples = (read) => poses.map((pose) => read(pose[i]));
        const control = (key, read) => curve(tools, node + key, frames, samples(read));
        let center = value(`{ ${fixed(baseX)}, ${fixed(baseY)} }`);
        if (poses.some((pose) => pose[i].x || pose[i].y)) {
            tools.push(tool(`${node}Center`, 'XYPath', {
                X: control('X', (shape) => baseX + shape.x * unit),
                Y: control('Y', (shape) => baseY - shape.y * verticalUnit),
            }));
            center = linked(`${node}Center`, 'Value');
        }

        x += layerSpacing;
        const diameter = control('Diameter', (shape) => shape.width * unit);
        const mask = `${node}Mask`;
        const maskInputs = { ...format, Center: center, Width: diameter, Height: diameter };
        if (layer.rectangle) {
            maskInputs.Height = control('Height', (shape) => shape.height * verticalUnit);
            maskInputs.CornerRadius = value(layer.rounded ? 1 : 0);
            maskInputs.Angle = value(layer.angle ?? 0);
        }
        tools.push(tool(mask, layer.rectangle ? 'RectangleMask' : 'EllipseMask', maskInputs, x, -110));

        let maskOutput = mask;
        if (layer.hole !== undefined) {
            const inner = control('HoleDiameter', (shape) => Math.max(.00001, shape.hole * unit));
            maskOutput = `${node}Hole`;
            tools.push(tool(maskOutput, 'EllipseMask', {
                ...format, Center: center, Width: inner, Height: inner,
                Level: control('HoleLevel', (shape) => shape.hole > 0 ? 1 : 0),
                PaintMode: value('FuID { "Subtract" }'), EffectMask: linked(mask, 'Mask'),
            }, x, -155));
        }

        const [red, green, blue] = layer.color.map((part) => fixed(part / 255));
        tools.push(background(`${node}Color`, {
            UseFrameFormatSettings: value(0), Width: value(width), Height: value(height),
            TopLeftRed: value(red), TopLeftGreen: value(green), TopLeftBlue: value(blue),
            EffectMask: linked(maskOutput, 'Mask'),
        }, x, -55));
        return node;
    }

    // clickLayers emits an expanded dark silhouette followed by its fill.
    // Fade the pair once so the dark layer cannot tint a translucent interior.
    for (let i = 0; i < poses[0].length; i += 2) {
        const edge = addLayer(i);
        const node = addLayer(i + 1);
        const blend = curve(tools, `${node}Opacity`, [fusionFrame(segment, start - 1), ...frames],
            [0, ...poses.map((pose) => pose[i + 1].alpha)]);
        tools.push(tool(node + 'Shape', 'Merge', {
            Background: linked(edge + 'Color'), Foreground: linked(node + 'Color'),
        }, x - layerSpacing, 0));
        tools.push(tool(node, 'Merge', { Background: linked(foreground), Foreground: linked(node + 'Shape'), Blend: blend }, x));
        foreground = node;
    }
    return { foreground, x };
}

function addClickEffects(tools, source, plan, segment, raster, startX = 0, prefix = '') {
    let foreground = source;
    let x = startX;
    let pulseCount = 0;
    let eventCount = 0;
    for (const event of plan.effects) {
        if (event.type !== 'click' || event.showClick === false) continue;
        const start = plan.picture.toOutput(event.frame, event.retimeOffset);
        const { offsets, length } = clickTiming(event.variant, plan.fps);
        const frames = offsets.map((offset) => start + offset)
            .filter((frame) => frame < segment.end && frame + length > segment.start);
        if (!frames.length) continue;

        // Composite the outlines, fills and overlapping double-click pulses before fading the whole event.
        const group = `${prefix}ClickEvent${++eventCount}`;
        const canvas = `${group}Canvas`;
        const { width, height } = raster;
        x += layerSpacing;
        tools.push(background(canvas, {
            UseFrameFormatSettings: value(0), Width: value(width), Height: value(height), TopLeftAlpha: value(0),
        }, x, 55));
        let overlay = canvas;
        for (const frame of frames) {
            const pulse = createPulse(tools, overlay, event, segment, frame, length, raster, `${prefix}${++pulseCount}`, x);
            overlay = pulse.foreground;
            x = pulse.x;
        }
        x += layerSpacing;
        tools.push(tool(group, 'Merge', {
            Background: linked(foreground), Foreground: linked(overlay), Blend: value(fixed(event.appearance.alpha / 100)),
        }, x));
        foreground = group;
    }
    return { foreground, x };
}

module.exports = { addClickEffects };
