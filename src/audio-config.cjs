const defaultAudioSettings = Object.freeze({
    inputDeviceId: 'default',
    outputDeviceId: 'default',
    inputGainDb: 0,
    outputVolume: 1,
    echoCancellation: true,
});
const audioSettingLimits = Object.freeze({ minGainDb: -24, maxGainDb: 24 });

function deviceId(value) {
    return typeof value === 'string' && value.trim() && value.length <= 512 ? value.trim() : 'default';
}

function clamp(value, minimum, maximum, fallback) {
    return Number.isFinite(value) ? Math.min(maximum, Math.max(minimum, value)) : fallback;
}

function normalizeAudioSettings(settings) {
    return {
        inputDeviceId: deviceId(settings?.inputDeviceId),
        outputDeviceId: deviceId(settings?.outputDeviceId),
        inputGainDb: clamp(settings?.inputGainDb, audioSettingLimits.minGainDb, audioSettingLimits.maxGainDb, 0),
        outputVolume: clamp(settings?.outputVolume, 0, 1, 1),
        echoCancellation: typeof settings?.echoCancellation === 'boolean' ? settings.echoCancellation : true,
    };
}

module.exports = { audioSettingLimits, defaultAudioSettings, normalizeAudioSettings };
