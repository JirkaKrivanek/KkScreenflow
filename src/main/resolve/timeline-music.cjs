const { ResolveError } = require('./bridge.cjs');
const { duckingKeyframes, applyVolumeAutomation } = require('./timeline-volume.cjs');

function musicCheck(value) {
    if (!value) throw new ResolveError('timeline-music-failed');
    return value;
}

async function setMusicFades(item, length, requestedFadeIn, requestedFadeOut) {
    // Resolve rejects fades whose combined duration exceeds the clip. Share the space when both need it.
    const fadeIn = Math.min(requestedFadeIn, length - Math.min(requestedFadeOut, Math.floor(length / 2)));
    const fadeOut = Math.min(requestedFadeOut, length - fadeIn);
    if (!fadeIn && !fadeOut) return;
    musicCheck(await item.SetFades?.({ FadeIn: fadeIn, FadeOut: fadeOut }));
    const fades = await item.GetFades?.();
    musicCheck(Number(fades?.FadeIn) === fadeIn && Number(fades?.FadeOut) === fadeOut);
}

async function writeMusic({ project, pool, timeline, media, track, plan, music, start, end, mainStart, checkCurrent }) {
    const joinFade = Math.max(1, Math.round(plan.fps));
    const trimFade = Math.max(1, Math.round(music.fadeOut * plan.fps));
    let position = start;
    while (position < end) {
        await checkCurrent(timeline);
        const [item] = await pool.AppendToTimeline([{
            mediaPoolItem: media, trackIndex: track, recordFrame: position, mediaType: 2,
        }]) ?? [];
        musicCheck(item);
        const clipEnd = Number(await item.GetEnd());
        musicCheck(Number(await item.GetStart()) === position && Number.isSafeInteger(clipEnd) && clipEnd > position);
        const trimmed = clipEnd > end;
        if (trimmed) {
            musicCheck(await item.SetEnd?.(end, false, false));
            musicCheck(Number(await item.GetEnd()) === end);
        }

        const length = Math.min(clipEnd, end) - position;
        const keyframes = duckingKeyframes(music, plan.tracks, plan.fps, length, mainStart - position);
        if (keyframes.length) {
            await applyVolumeAutomation({ project, pool, timeline, item, fps: plan.fps, length, keyframes,
                errorCode: 'timeline-music-failed' });
        } else {
            musicCheck(await item.SetProperties?.({ AudioVolumeEnabled: true, AudioVolume: music.normalVolume }));
        }
        const repeats = music.repeat && clipEnd < end;
        await setMusicFades(item, length, position > start ? joinFade : 0, repeats ? joinFade : trimmed ? trimFade : 0);
        if (!repeats) break;
        position = clipEnd;
    }
    await checkCurrent(timeline);
}

module.exports = { writeMusic };
