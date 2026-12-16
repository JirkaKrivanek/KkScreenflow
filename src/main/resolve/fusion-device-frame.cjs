const { fixed, value, linked, tool, background } = require('./fusion-tools.cjs');

// Build from the screen outwards, so that each line occupies its full width
// outside the preceding shape. Only the outermost layer needs transparency.
function addDeviceFrame(tools, foreground, frame, raster, x) {
    const { width, height } = raster;
    const { innerLineWidth, outerLineWidth, bezelWidth, innerRadius, outerRadius } = frame;
    const border = innerLineWidth + bezelWidth + outerLineWidth;
    const scale = frame.contentScale / (100 + 2 * border);
    const unit = Math.min(width, height) * scale / 100;

    function layer(name, backgroundName, color, padding, radius, transform = {}) {
        x += 140;
        const w = width * scale + 2 * padding * unit;
        const h = height * scale + 2 * padding * unit;
        // A Fusion rectangle's maximum radius is half its own shorter side.
        const roundness = Math.min(1, 2 * radius * unit / Math.min(w, h));
        tools.push(tool(`${name}Mask`, 'RectangleMask', {
            UseFrameFormatSettings: value(0), MaskWidth: value(width), MaskHeight: value(height),
            Width: value(fixed(w / width)), Height: value(fixed(h / height)), CornerRadius: value(fixed(roundness)),
        }, x, -60));
        const [red, green, blue] = color ? color.slice(1).match(/../gu).map(hex => fixed(parseInt(hex, 16) / 255)) : [0, 0, 0];
        tools.push(background(backgroundName, {
            UseFrameFormatSettings: value(0), Width: value(width), Height: value(height),
            TopLeftRed: value(red), TopLeftGreen: value(green), TopLeftBlue: value(blue), TopLeftAlpha: value(color ? 1 : 0),
        }, x, 60));
        tools.push(tool(name, 'Merge', {
            Background: linked(backgroundName), Foreground: linked(foreground), EffectMask: linked(`${name}Mask`, 'Mask'), ...transform,
        }, x));
        foreground = name;
    }

    // Click pulses are already merged over the source. Resize them together
    // and duplicate edge pixels underneath the antialiased aperture.
    layer('Screen', innerLineWidth ? 'InnerLine' : 'Bezel', innerLineWidth ? frame.innerLineColor : frame.bezelColor,
        0, innerRadius, { Size: value(fixed(scale)), Edges: value(2) });
    if (innerLineWidth) {
        layer('Display', 'Bezel', frame.bezelColor, innerLineWidth, innerRadius ? innerRadius + innerLineWidth : 0);
    }
    if (outerLineWidth) {
        layer('Housing', 'OuterLine', frame.outerLineColor, border - outerLineWidth, Math.max(0, outerRadius - outerLineWidth));
    }
    layer('Device', 'Canvas', null, border, outerRadius);
    return { foreground, scale, x };
}

module.exports = { addDeviceFrame };
