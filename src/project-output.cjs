const resolutions = Object.freeze({
    '480p': Object.freeze({ width: 854, height: 480 }),
    '720p': Object.freeze({ width: 1280, height: 720 }),
    '1080p': Object.freeze({ width: 1920, height: 1080 }),
    '4k': Object.freeze({ width: 3840, height: 2160 }),
});
const outputFormats = Object.freeze(['source', '1080p', '4k', '720p', '480p']);
const outputOrientations = Object.freeze(['landscape', 'portrait', 'square']);

function readBackground(value) {
    if (!value || !['poolId', 'id', 'name'].every((key) => typeof value[key] === 'string'
        && value[key].trim() && value[key].length <= 2048)) return null;
    const { poolId, id, name } = value;
    return { poolId, id, name };
}

function normalizeProjectOutput(value) {
    return {
        format: outputFormats.includes(value?.format) ? value.format : 'source',
        orientation: outputOrientations.includes(value?.orientation) ? value.orientation : 'landscape',
        background: readBackground(value?.background),
    };
}

function readProjectOutput(value) {
    if (!outputFormats.includes(value?.format) || !outputOrientations.includes(value?.orientation)
        || (value.background !== null && !readBackground(value.background))) return null;
    return normalizeProjectOutput(value);
}

function outputRaster(output, source) {
    if (output.format === 'source') return source;
    const { width, height } = resolutions[output.format];
    if (output.orientation === 'square') return { width: height, height };
    if (output.orientation === 'portrait') return { width: height, height: width };
    return { width, height };
}

module.exports = { outputFormats, outputOrientations, normalizeProjectOutput, readProjectOutput, outputRaster };
