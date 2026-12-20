const { ResolveError } = require('./bridge.cjs');
const { duckingKeyframes, applyVolumeAutomation } = require('./timeline-volume.cjs');

async function finishSourceAudioClip({ project, pool, timeline, item, plan, segment, settings }) {
    const length = segment.end - segment.start;
    const keyframes = duckingKeyframes(settings, plan.tracks, plan.fps, length, -segment.start);

    const errorCode = 'timeline-source-audio-failed';
    const volume = keyframes[0]?.[1] ?? settings.normalVolume;
    if (keyframes.every(([, value]) => value === volume)) {
        if (!await item.SetProperties?.({ AudioVolumeEnabled: true, AudioVolume: volume })) {
            throw new ResolveError(errorCode);
        }
        return;
    }

    await applyVolumeAutomation({ project, pool, timeline, item, fps: plan.fps, length, keyframes, errorCode });
}

module.exports = { finishSourceAudioClip };
