const defaultDeviceFrame = Object.freeze({
    enabled: false,
    contentScale: 100,
    bezelWidth: 4.25,
    bezelColor: '#131417',
    outerRadius: 5.5,
    innerRadius: 3.5,
    outerLineWidth: 0.35,
    outerLineColor: '#BFC2C7',
    innerLineWidth: 0,
    innerLineColor: '#43454B',
});

// Dimensions are percentages of the shorter side of the source recording.
const deviceFrameLimits = Object.freeze({
    bezelWidth: 30,
    outerRadius: 50,
    innerRadius: 50,
    outerLineWidth: 30,
    innerLineWidth: 30,
});
const deviceFrameColors = Object.freeze(['bezelColor', 'outerLineColor', 'innerLineColor']);
const contentScaleRange = Object.freeze({ min: 1, max: defaultDeviceFrame.contentScale });

function readFrameColor(value) {
    return typeof value === 'string' && /^#[\da-f]{6}$/iu.test(value) ? value.toUpperCase() : undefined;
}

function readDimension(field, value) {
    return Number.isFinite(value) && value >= 0 && value <= deviceFrameLimits[field] ? Math.round(value * 100) / 100 : undefined;
}

function readContentScale(value) {
    return Number.isFinite(value) && value >= contentScaleRange.min && value <= contentScaleRange.max
        ? Math.round(value * 100) / 100 : undefined;
}

function readDeviceFrame(value) {
    if (typeof value?.enabled !== 'boolean'
        || (value.contentScale !== undefined && readContentScale(value.contentScale) === undefined)
        || Object.keys(deviceFrameLimits).some((field) => readDimension(field, value[field]) === undefined)
        || deviceFrameColors.some((field) => !readFrameColor(value[field]))) return null;
    return normalizeDeviceFrame(value);
}

function normalizeDeviceFrame(value) {
    const frame = { ...defaultDeviceFrame, enabled: value?.enabled === true,
        contentScale: readContentScale(value?.contentScale) ?? defaultDeviceFrame.contentScale };
    for (const field of Object.keys(deviceFrameLimits)) {
        frame[field] = readDimension(field, value?.[field]) ?? defaultDeviceFrame[field];
    }
    for (const field of deviceFrameColors) frame[field] = readFrameColor(value?.[field]) ?? defaultDeviceFrame[field];
    return frame;
}

module.exports = { contentScaleRange, deviceFrameLimits, deviceFrameColors, readFrameColor, readDeviceFrame, normalizeDeviceFrame };
