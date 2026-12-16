const { fixed, value, linked, tool } = require('./fusion-tools.cjs');

// Build from the screen outwards, so that each line occupies its full width
// outside the preceding shape. Only the outermost layer needs transparency.
function addDeviceFrame(tools, foreground, frame, raster, x, viewport) {
    const { width, height } = raster;
    const { innerLineWidth, outerLineWidth, bezelWidth, innerRadius, outerRadius } = frame;
    const border = innerLineWidth + bezelWidth + outerLineWidth;
    const scale = frame.contentScale / (100 + 2 * border);
    const unit = Math.min(width, height) * scale / 100;

    function layer(name, background, color, padding, radius, transform = {}) {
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
        tools.push(tool(background, 'Background', {
            UseFrameFormatSettings: value(0), Width: value(width), Height: value(height),
            TopLeftRed: value(red), TopLeftGreen: value(green), TopLeftBlue: value(blue), TopLeftAlpha: value(color ? 1 : 0),
        }, x, 60));
        tools.push(tool(name, 'Merge', {
            Background: linked(background), Foreground: linked(foreground), EffectMask: linked(`${name}Mask`, 'Mask'), ...transform,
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
    // Fusion crops Transform output at the input bounds. Pad the unzoomed
    // device to the timeline aspect first, retaining source pixels 1:1.
    const aspect = viewport?.width / viewport?.height;
    const screenScale = { x: scale, y: scale };
    if (Number.isFinite(aspect) && aspect > 0) {
        const padX = Math.max(0, Math.round((height * aspect - width) / 2));
        const padY = Math.max(0, Math.round((width / aspect - height) / 2));
        if (padX || padY) {
            const canvasWidth = width + 2 * padX;
            const canvasHeight = height + 2 * padY;
            x += 140;
            tools.push(tool('Viewport', 'Crop', {
                Input: linked(foreground), XSize: value(canvasWidth), YSize: value(canvasHeight), KeepCentered: value(1),
            }, x));
            foreground = 'Viewport';
            screenScale.x *= width / canvasWidth;
            screenScale.y *= height / canvasHeight;
        }
    }
    return { foreground, screenScale, x };
}

module.exports = { addDeviceFrame };
