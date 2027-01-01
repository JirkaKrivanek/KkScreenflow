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

    const subtract = (mask) => ({ PaintMode: value('FuID { "Subtract" }'), EffectMask: linked(mask, 'Mask') });
    const dimensions = { UseFrameFormatSettings: value(0), Width: value(width), Height: value(height) };

    // clickLayers emits the larger silhouette first, then the fill.
    for (let i = 1; i < poses[0].length; i += 2) {
        const layer = poses[0][i];
        const node = `Click${index}${layer.name}`;
        const edge = node + 'Edge';
        const type = layer.rectangle ? 'RectangleMask' : 'EllipseMask';
        const nominal = (poses[0][i - 1].width - layer.width) * px / 2;
        const stroke = Math.max(1.5, nominal * 2.5);
        // Keep the full feather on the fill. Limit the stroke feather to a
        // fraction of its width so opposite edges cannot blur into one another.
        const feather = value(fixed(Math.min(softEdge, .55 * stroke / width)));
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
        tools.push(tool(mask, type, maskInputs, x, -110));
        const outer = control('EdgeDiameter', (shape) => shape.width * unit + 2 * stroke / width);
        const edgeInputs = { ...maskInputs, SoftEdge: feather, Width: outer, Height: outer };
        if (layer.rectangle) {
            edgeInputs.Height = control('EdgeHeight', (shape) => shape.height * verticalUnit + 2 * stroke / height);
        }
        const ink = { ...dimensions, TopLeftRed: value(.008), TopLeftGreen: value(.01), TopLeftBlue: value(.016) };
        const frameKeys = [fusionFrame(segment, start - 1), ...frames];
        const alpha = samples((shape) => shape.alpha);
        const blend = curve(tools, node + 'Opacity', frameKeys, [0, ...alpha]);
        // The expanding disk is intentionally translucent even at its peak.
        // Match its timing while giving the line the contrast of the other styles.
        const lineBlend = layer.name === 'Disk'
            ? curve(tools, edge + 'Opacity', frameKeys, [0, ...alpha.map((a) => Math.min(1, a * 2))])
            : blend;
        let maskOutput = mask;
        let base = node + 'Shape';
        if (layer.hole !== undefined) {
            const inner = control('HoleDiameter', (shape) => Math.max(.00001, shape.hole * unit));
            maskOutput = node + 'Hole';
            const hole = {
                ...format, Center: center, Width: inner, Height: inner,
                Level: control('HoleLevel', (shape) => shape.hole > 0 ? 1 : 0),
            };
            tools.push(tool(maskOutput, 'EllipseMask', { ...hole, ...subtract(mask) }, x, -155));
            const inset = control('EdgeHoleDiameter', (shape) => Math.max(.00001, shape.hole * unit - 2 * stroke / width));
            const innerX = x + layerSpacing;
            tools.push(tool(edge + 'Hole', 'EllipseMask', { ...hole, SoftEdge: feather }, innerX, -155));
            tools.push(tool(edge + 'Inset', 'EllipseMask', {
                ...format, Center: center, Width: inset, Height: inset, SoftEdge: feather, ...subtract(edge + 'Hole'),
            }, innerX, -110));
            tools.push(background(edge + 'InnerColor', { ...ink, EffectMask: linked(edge + 'Inset', 'Mask') }, innerX, -55));
        }

        const [red, green, blue] = layer.color.map((part) => fixed(part / 255));
        tools.push(background(node + 'Color', {
            ...dimensions, TopLeftRed: value(red), TopLeftGreen: value(green), TopLeftBlue: value(blue),
            EffectMask: linked(maskOutput, 'Mask'),
        }, x, -55));
        tools.push(tool(node + 'Shape', 'Merge', {
            Background: linked(foreground), Foreground: linked(node + 'Color'), Blend: blend,
        }, x));

        if (layer.hole !== undefined) {
            tools.push(tool(edge + 'Inner', 'Merge', {
                Background: linked(base), Foreground: linked(edge + 'InnerColor'), Blend: lineBlend,
            }, x + layerSpacing));
            base = edge + 'Inner';
        }

        // Subtract the original silhouette to draw only the perimeter over the fill.
        x += layerSpacing * (layer.hole === undefined ? 1 : 2);
        tools.push(tool(edge + 'Mask', type, edgeInputs, x, -155));
        tools.push(tool(edge + 'Cutout', type, {
            ...maskInputs, SoftEdge: feather, ...subtract(edge + 'Mask'),
        }, x, -110));
        tools.push(background(edge + 'Color', { ...ink, EffectMask: linked(edge + 'Cutout', 'Mask') }, x, -55));
        tools.push(tool(node, 'Merge', {
            Background: linked(base), Foreground: linked(edge + 'Color'), Blend: lineBlend,
        }, x));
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
