const duckingLimits = Object.freeze({
    normalVolume: [-100, 12],
    duckedVolume: [-100, 12],
    attack: [0, 10],
    release: [0, 10],
    startOffset: [-10, 10],
    endOffset: [-10, 10],
});

const defaults = {
    duckedVolume: -30, attack: 0.3, release: 0.7, startOffset: -0.4, endOffset: 0.2,
};

function audioNumber(value, [min, max]) {
    return Number.isFinite(value) && value >= min && value <= max
        ? Math.round(value * 10) / 10 || 0 : undefined;
}

function normalizeDucking(value, normalVolume = 0) {
    const result = { ...defaults, normalVolume, ducking: value?.ducking === true };
    for (const [field, limits] of Object.entries(duckingLimits)) {
        result[field] = audioNumber(value?.[field], limits) ?? result[field];
    }
    result.duckedVolume = Math.min(result.normalVolume, result.duckedVolume);
    return result;
}

function readDucking(value) {
    if (typeof value?.ducking !== 'boolean' || value.duckedVolume > value.normalVolume
        || Object.entries(duckingLimits).some(([field, limits]) => audioNumber(value[field], limits) === undefined)) return null;
    return normalizeDucking(value);
}

module.exports = { duckingLimits, audioNumber, normalizeDucking, readDucking };
