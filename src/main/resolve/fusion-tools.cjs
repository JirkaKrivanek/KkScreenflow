const fixed = (number) => Number(number.toFixed(7));
const value = (data) => `Input { Value = ${data} }`;
const linked = (node, output = 'Output') => `Input { SourceOp = "${node}", Source = "${output}" }`;

function tool(name, type, inputs, x = 0, y = 0) {
    return `${name} = ${type} { Inputs = { ${Object.entries(inputs).map(([key, input]) => `${key} = ${input}`).join(', ')} }, ViewInfo = OperatorInfo { Pos = { ${x}, ${y} } } }`;
}

function background(name, inputs, x, y) {
    // Merge uses its Background input's depth. Keep the composite in float32 even with generated layers.
    return tool(name, 'Background', { ...inputs, Depth: value(4) }, x, y);
}

module.exports = { fixed, value, linked, tool, background };
