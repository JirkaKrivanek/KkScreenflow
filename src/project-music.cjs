const musicLimits = Object.freeze({
    normalVolume: [-100, 12],
    duckedVolume: [-100, 12],
    attack: [0, 10],
    release: [0, 10],
    startOffset: [-10, 10],
    endOffset: [-10, 10],
    fadeOut: [0.1, 30],
});

const defaults = Object.freeze({
    source: null, ducking: false, normalVolume: -18, duckedVolume: -30,
    attack: 0.3, release: 0.7, startOffset: -0.4, endOffset: 0.2, fadeOut: 1.5,
});

function musicSource(source) {
    if (!source || !['poolId', 'id', 'name'].every((key) => typeof source[key] === 'string'
        && source[key].trim() && source[key].length <= 2048)) return null;
    const { poolId, id, name, duration } = source;
    return { poolId, id, name, duration: typeof duration === 'string' ? duration.slice(0, 256) : '' };
}

function musicNumber(field, value) {
    const [min, max] = musicLimits[field];
    return Number.isFinite(value) && value >= min && value <= max
        ? Math.round(value * 10) / 10 || 0 : undefined;
}

function normalizeProjectMusic(value) {
    const result = { ...defaults, source: musicSource(value?.source), ducking: value?.ducking === true };
    for (const field of Object.keys(musicLimits)) result[field] = musicNumber(field, value?.[field]) ?? defaults[field];
    result.duckedVolume = Math.min(result.normalVolume, result.duckedVolume);
    return result;
}

function readProjectMusic(value) {
    if (typeof value?.ducking !== 'boolean' || (value.source !== null && !musicSource(value.source))
        || Object.keys(musicLimits).some((field) => musicNumber(field, value[field]) === undefined)
        || value.duckedVolume > value.normalVolume) return null;
    return normalizeProjectMusic(value);
}

module.exports = { musicLimits, normalizeProjectMusic, readProjectMusic };
