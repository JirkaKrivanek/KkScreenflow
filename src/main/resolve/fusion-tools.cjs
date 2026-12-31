const fixed = (number) => Number(number.toFixed(7));
const value = (data) => `Input { Value = ${data} }`;
const linked = (node, output = 'Output') => `Input { SourceOp = "${node}", Source = "${output}" }`;

function fusionFrame(segment, outputFrame) {
    // Resolve retimes the Fusion composite with the media, so its clock runs at the clip speed.
    // A held frame uses the hold's own composition time.
    return fixed((outputFrame - segment.start) * (segment.speed || 100) / 100);
}

function tool(name, type, inputs, x = 0, y = 0) {
    return `${name} = ${type} { Inputs = { ${Object.entries(inputs).map(([key, input]) => `${key} = ${input}`).join(', ')} }, ViewInfo = OperatorInfo { Pos = { ${x}, ${y} } } }`;
}

function background(name, inputs, x, y) {
    // Merge uses its Background input's depth. Keep the composite in float32 even with generated layers.
    return tool(name, 'Background', { ...inputs, Depth: value(4) }, x, y);
}

function spline(name, samples) {
    const keys = [...new Map(samples).entries()].sort(([a], [b]) => a - b);
    const keyframes = keys.map(([frame, number]) => `[${frame}] = { ${fixed(number)}, Flags = { Linear = true } }`);
    return `${name} = BezierSpline { KeyFrames = { ${keyframes.join(', ')} } }`;
}

module.exports = { spline, fixed, value, linked, tool, background, fusionFrame };
