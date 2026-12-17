const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { pathToFileURL } = require('node:url');
const { ResolveError } = require('./bridge.cjs');
const { writeSilence } = require('./timeline-assets.cjs');

function musicCheck(value) {
    if (!value) throw new ResolveError('timeline-music-failed');
    return value;
}

function duckingKeyframes(music, tracks, fps, length, voiceoverOffset = 0) {
    const normal = music.normalVolume;
    const quiet = music.duckedVolume;
    if (!music.ducking || normal === quiet) return [];
    const frames = (seconds) => Math.round(seconds * fps);
    const windows = tracks.flatMap(({ lanes }) => lanes.flat()).map(({ start, end }) => {
        const onset = start + voiceoverOffset + frames(music.startOffset);
        const attack = frames(music.attack);
        const holdEnd = Math.max(onset + attack, end + voiceoverOffset + frames(music.endOffset));
        return { start: attack ? onset : onset - 1, attackEnd: onset + attack,
            holdEnd, end: holdEnd + Math.max(1, frames(music.release)) };
    }).sort((a, b) => a.start - b.start);
    const groups = [];
    for (const window of windows) {
        const previous = groups.at(-1);
        if (!previous || previous.end < window.start) {
            groups.push(window);
        } else {
            previous.holdEnd = Math.max(window.holdEnd, previous.holdEnd);
            previous.end = Math.max(window.end, previous.end);
        }
    }
    const last = length - 1;
    const points = [];
    const interpolate = ([x0, y0], [x1, y1], x) => y0 + (y1 - y0) * (x - x0) / (x1 - x0);
    for (const group of groups) {
        if (group.end < 0 || group.start > last) continue;
        const knots = [[group.start, normal], [group.attackEnd, quiet], [group.holdEnd, quiet], [group.end, normal]];
        for (let i = 0; i < knots.length - 1; i += 1) {
            const a = knots[i];
            const b = knots[i + 1];
            if (a[0] > last || b[0] < 0) continue;
            const start = Math.max(a[0], 0);
            const end = Math.min(b[0], last);
            points.push([start, a[0] === b[0] ? a[1] : interpolate(a, b, start)]);
            points.push([end, a[0] === b[0] ? b[1] : interpolate(a, b, end)]);
        }
    }
    if (!points.some(([, volume]) => volume !== normal)) return [];
    if (points[0][0] > 0) points.unshift([0, normal]);
    if (points.at(-1)[0] < last) points.push([last, normal]);
    return [...new Map(points)];
}

function musicAutomationXml({ source, name, fps, length, keyframes }) {
    const ntsc = [23.976, 29.97, 47.952, 59.94, 119.88].some((rate) => Math.abs(rate - fps) < .001);
    const numerator = ntsc ? 1001 : 1000;
    const denominator = ntsc ? Math.round(fps * 1001) : Math.round(fps * 1000);
    const time = (frame) => `${frame * numerator}/${denominator}s`;
    const src = pathToFileURL(source).href.replace(/&/gu, '&amp;');
    const duration = time(length);
    const points = keyframes.map(([frame, volume]) =>
        `<keyframe time="${time(frame)}" value="${volume.toFixed(5)}dB" interp="linear"/>`).join('\n');
    return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE fcpxml>
<fcpxml version="1.9">
 <resources>
  <format id="r1" frameDuration="${time(1)}" width="1920" height="1080"/>
  <asset id="r2" name="${name}" start="0s" duration="${duration}" hasAudio="1" audioSources="1" audioChannels="1" audioRate="48000">
   <media-rep kind="original-media" src="${src}"/>
  </asset>
 </resources>
 <library><event name="${name}"><project name="${name}">
  <sequence format="r1" duration="${duration}" tcStart="0s" tcFormat="NDF" audioLayout="stereo" audioRate="48k">
   <spine><asset-clip ref="r2" name="${name}" offset="0s" start="0s" duration="${duration}" audioRole="music">
    <adjust-volume amount="${keyframes[0][1].toFixed(5)}dB"><param name="amount"><keyframeAnimation>
     ${points}
    </keyframeAnimation></param></adjust-volume>
   </asset-clip></spine>
  </sequence>
 </project></event></library>
</fcpxml>`;
}

async function applyAutomation({ project, pool, timeline, item, fps, length, keyframes }) {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'screenflow-music-'));
    const name = `Screenflow Music ${randomUUID()}`;
    const source = path.join(directory, `${name}.wav`);
    const file = path.join(directory, 'automation.fcpxml');
    let donor;
    let guide;
    try {
        await writeSilence(source, length, fps);
        await fs.writeFile(file, musicAutomationXml({ source, name, fps, length, keyframes }));
        donor = musicCheck(await pool.ImportTimelineFromFile(file, {
            timelineName: name, importSourceClips: true, sourceClipsPath: directory,
        }));
        const [clip] = await donor.GetItemListInTrack('audio', 1) ?? [];
        musicCheck(clip);
        guide = musicCheck(await clip.GetMediaPoolItem());
        const guidePath = await guide.GetClipProperty('File Path');
        if (path.basename(guidePath ?? '') !== path.basename(source)) {
            guide = undefined;
            throw new ResolveError('timeline-music-failed');
        }
        musicCheck(await project.SetCurrentTimeline(timeline));
        // Resolve.KEYFRAME_TIMING_MAINTAIN is 0. Keep the keyframes clip-relative.
        musicCheck(await clip.CopyAttributes?.([item], { audioVolume: true, keyframeTiming: 0 }));
    } finally {
        try {
            if (donor) {
                try { musicCheck(await project.SetCurrentTimeline(timeline)); }
                finally {
                    musicCheck(await pool.DeleteTimelines([donor]));
                    if (guide) musicCheck(await pool.DeleteClips([guide]));
                }
            }
        } finally {
            await fs.rm(directory, { recursive: true, force: true });
        }
    }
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
        await applyAutomation({ project, pool, timeline, item, fps: plan.fps, length, keyframes });
    } else {
        musicCheck(await item.SetProperties?.({ AudioVolumeEnabled: true, AudioVolume: music.normalVolume }));
    }
    if (trimmed) {
        const fade = Math.max(1, Math.min(length, Math.round(music.fadeOut * plan.fps)));
        musicCheck(await item.SetFades?.({ FadeIn: 0, FadeOut: fade }));
        musicCheck(Number((await item.GetFades?.())?.FadeOut) === fade);
    }
}

module.exports = { duckingKeyframes, musicAutomationXml, finishMusicClip };
