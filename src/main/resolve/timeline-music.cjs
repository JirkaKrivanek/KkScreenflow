const { ResolveError } = require('./bridge.cjs');
const { duckingKeyframes, applyVolumeAutomation } = require('./timeline-volume.cjs');

function musicCheck(value) {
    if (!value) throw new ResolveError('timeline-music-failed');
    return value;
}

async function finishMusicClip({ project, pool, timeline, item, plan, music, start, duration = plan.duration, voiceoverOffset = 0 }) {
    const end = Number(await item.GetEnd());
    const limit = start + duration;
    musicCheck(Number(await item.GetStart()) === start && Number.isSafeInteger(end) && end > start);
    const trimmed = end > limit;
    if (trimmed) {
        musicCheck(await item.SetEnd?.(limit, false, false));
        musicCheck(Number(await item.GetEnd()) === limit);
    }
    const length = Math.min(end, limit) - start;
    const keyframes = duckingKeyframes(music, plan.tracks, plan.fps, length, voiceoverOffset);
    if (keyframes.length) {
        await applyVolumeAutomation({ project, pool, timeline, item, fps: plan.fps, length, keyframes,
            errorCode: 'timeline-music-failed' });
    } else {
        musicCheck(await item.SetProperties?.({ AudioVolumeEnabled: true, AudioVolume: music.normalVolume }));
    }
    if (trimmed) {
        const fade = Math.max(1, Math.min(length, Math.round(music.fadeOut * plan.fps)));
        musicCheck(await item.SetFades?.({ FadeIn: 0, FadeOut: fade }));
        musicCheck(Number((await item.GetFades?.())?.FadeOut) === fade);
    }
}

module.exports = { finishMusicClip };
