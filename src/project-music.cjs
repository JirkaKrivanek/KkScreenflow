const { audioNumber, normalizeDucking, readDucking } = require('./project-ducking.cjs');

const fadeOutLimits = [0.1, 30];

function musicSource(source) {
    if (!source || !['poolId', 'id', 'name'].every((key) => typeof source[key] === 'string'
        && source[key].trim() && source[key].length <= 2048)) return null;
    const { poolId, id, name, duration } = source;
    return { poolId, id, name, duration: typeof duration === 'string' ? duration.slice(0, 256) : '' };
}

function normalizeProjectMusic(value) {
    return { ...normalizeDucking(value, -18), source: musicSource(value?.source),
        repeat: value?.repeat === true,
        fadeOut: audioNumber(value?.fadeOut, fadeOutLimits) ?? 1.5 };
}

function readProjectMusic(value) {
    if (!readDucking(value) || (value.source !== null && !musicSource(value.source))
        || (value.repeat !== undefined && typeof value.repeat !== 'boolean')
        || audioNumber(value.fadeOut, fadeOutLimits) === undefined) return null;
    return normalizeProjectMusic(value);
}

module.exports = { fadeOutLimits, normalizeProjectMusic, readProjectMusic };
