const { ResolveError } = require('./bridge.cjs');
const { confirmResolve } = require('./diagnostics.cjs');
const { applyEffects } = require('./timeline-effects.cjs');
const { writeMusic } = require('./timeline-music.cjs');
const { finishSourceAudioClip } = require('./timeline-source-audio.cjs');
const { writeBackground } = require('./timeline-background.cjs');
const { writeBookendVideo, writeBookendAudio } = require('./timeline-bookends.cjs');
const { outputRaster } = require('../../project-output.cjs');

function check(value, code = 'timeline-create-failed') {
    if (!value) throw new ResolveError(code);
    return value;
}

async function addTrack(timeline, index, name) {
    const count = await timeline.GetTrackCount('audio');
    if (count < index) await confirmResolve(`Timeline.AddTrack(audio, stereo) · A${index}`,
        () => timeline.AddTrack('audio', 'stereo'));
    await confirmResolve(`Timeline.SetTrackName(audio, ${index}, ${name})`,
        () => timeline.SetTrackName('audio', index, name));
}

async function timelineViewport(timeline) {
    return {
        width: Number(await timeline.GetSetting('timelineResolutionWidth')),
        height: Number(await timeline.GetSetting('timelineResolutionHeight')),
    };
}

async function matchesRaster(timeline, raster) {
    const viewport = await timelineViewport(timeline);
    return viewport.width === raster.width && viewport.height === raster.height
        && Number(await timeline.GetSetting('timelineOutputResolutionWidth')) === raster.width
        && Number(await timeline.GetSetting('timelineOutputResolutionHeight')) === raster.height;
}

async function append(pool, media, track, start, rateType, bounds) {
    const info = {
        mediaPoolItem: media, trackIndex: track, recordFrame: start, mediaType: rateType,
        ...(bounds ? { startFrame: bounds.source, endFrame: bounds.sourceEnd } : {}),
    };
    const target = `${rateType === 1 ? 'V' : 'A'}${track} @ ${start}`;
    return confirmResolve(`MediaPool.AppendToTimeline · ${target}`, async () => (await pool.AppendToTimeline([info]))?.[0]);
}

async function setSegmentSpeed(item, speed) {
    try {
        return await item.SetSpeed?.({ Percentage: speed, PitchCorrection: true, RippleTimeline: false });
    } catch (error) {
        console.warn('Resolve could not apply clip speed:', error.message);
        return false;
    }
}

async function setSegmentEnd(item, end) {
    if (Number(await item.GetEnd()) !== end) {
        // Resolve may keep a freeze at the clip's original length or round a speed boundary differently.
        check(await item.SetEnd?.(end, false, false), 'timeline-retime-failed');
        check(Number(await item.GetEnd()) === end, 'timeline-retime-failed');
    }
}

async function placeFreeze(timeline, item, start, end) {
    const scratch = Math.max(Number(await timeline.GetEndFrame()), end) + 1;
    check(Number.isSafeInteger(scratch), 'timeline-retime-failed');
    // Resolve can refuse a freeze at specific record frames. Apply it in empty space, then move it intact.
    for (let frame = scratch; frame < scratch + 3; frame += 1) {
        check(await item.SetPosition?.({ startFrame: frame }, false, false), 'timeline-retime-failed');
        check(Number(await item.GetStart()) === frame, 'timeline-retime-failed');
        if (!await setSegmentSpeed(item, 0)) continue;
        await setSegmentEnd(item, frame + end - start);
        check(await item.SetPosition({ startFrame: start }, false, false), 'timeline-retime-failed');
        check(Number(await item.GetEnd()) === end, 'timeline-retime-failed');
        return;
    }
    throw new ResolveError('timeline-retime-failed');
}

async function addSegment(pool, timeline, clip, segment, start, track, mediaType) {
    const first = start + segment.start;
    const end = start + segment.end;
    const item = await append(pool, clip, track, first, mediaType, segment);
    if (segment.speed === 100 || await setSegmentSpeed(item, segment.speed)) {
        await setSegmentEnd(item, end);
    } else {
        check(segment.speed === 0, 'timeline-retime-failed');
        await placeFreeze(timeline, item, first, end);
    }
    check(Number(await item.GetStart()) === first, 'timeline-position-failed');
    return item;
}

function sourceMedia(clip, properties) {
    const resolution = String(properties.Resolution ?? '').match(/(\d+)\s*[x×]\s*(\d+)/iu);
    const raster = resolution && { width: Number(resolution[1]), height: Number(resolution[2]) };
    const channels = Number(properties['Audio Ch'] ?? properties['Audio Channels']);
    const audio = Number.isFinite(channels) ? channels > 0
        : Boolean(properties['Audio Codec'] && properties['Audio Codec'] !== 'None');
    return { clip, raster, audio };
}

async function writeTimeline({ project, pool, clip, properties }, timeline, plan, assets, checkCurrent, labels,
    { music, musicSettings, sourceAudio, visuals: { background, intro, outro }, timing, silence }) {
    await confirmResolve('Project.SetCurrentTimeline', () => project.SetCurrentTimeline(timeline));
    const first = sourceMedia(clip, properties);
    const { raster } = first;
    const media = new Map(plan.picture.clips?.map(({ clipKey, clip, properties }) => [clipKey, sourceMedia(clip, properties)]));
    if (plan.video) check(raster?.width > 0 && raster.height > 0, 'timeline-resolution-mismatch');
    const viewport = plan.video ? outputRaster(plan.output, raster) : undefined;
    const rate = String(plan.rate);
    const matchesRate = async () => Math.abs(Number(await timeline.GetSetting('timelineFrameRate')) - plan.fps) <= .005;
    const rateMismatch = !await matchesRate();
    const resolutionMismatch = plan.video && !await matchesRaster(timeline, viewport);
    if (rateMismatch || resolutionMismatch) {
        const settings = { useCustomSettings: '1' };
        if (rateMismatch) settings.timelineFrameRate = rate;
        if (resolutionMismatch) {
            settings.timelineResolutionWidth = String(viewport.width);
            settings.timelineResolutionHeight = String(viewport.height);
            settings.timelineOutputResMatchTimelineRes = '1';
        }
        if (typeof timeline.SetSettings === 'function') {
            await timeline.SetSettings(settings);
        } else {
            for (const [key, value] of Object.entries(settings)) await timeline.SetSetting(key, value);
        }
        check(await matchesRate(), 'timeline-rate-mismatch');
        if (plan.video) check(await matchesRaster(timeline, viewport), 'timeline-resolution-mismatch');
    }
    const timelineStart = Number(await timeline.GetStartFrame());
    check(Number.isSafeInteger(timelineStart), 'timeline-position-failed');
    const sourceHasAudio = media.size ? [...media.values()].some(({ audio }) => audio) : first.audio;
    const mixSourceAudio = sourceAudio.normalVolume !== 0
        || (sourceAudio.ducking && plan.tracks.some(({ lanes }) => lanes.some((entries) => entries.length)));
    let nextAudio = 1;
    await checkCurrent(timeline);
    // Resolve requires at least one video track. Audio-only outputs leave the default V1 empty.
    const videoTrack = background && plan.video ? 2 : 1;
    let introDuration = timing?.introDuration ?? 0;
    let outroDuration = timing?.outroDuration ?? 0;
    if (plan.video) {
        const videoTracks = await timeline.GetTrackCount('video');
        for (let index = videoTracks; index < videoTrack; index++) {
            await confirmResolve(`Timeline.AddTrack(video) · V${index + 1}`, () => timeline.AddTrack('video'));
        }
        introDuration = await writeBookendVideo(pool, intro, videoTrack, timelineStart, 'intro');
    }
    const start = timelineStart + introDuration;
    const mainEnd = start + plan.duration;
    if (sourceHasAudio) {
        await addTrack(timeline, nextAudio, labels.source);
        nextAudio += 1;
    }
    for (const segment of plan.picture.segments) {
        if (segment.start >= plan.duration || (!plan.video && !sourceHasAudio)) break;
        const source = media.get(segment.clipKey) ?? first;
        await checkCurrent(timeline);
        if (plan.video) {
            const item = await addSegment(pool, timeline, source.clip, segment, start, videoTrack, 1);
            await applyEffects(item, plan, segment, source.raster, viewport, media);
        }
        if (source.audio && segment.speed) {
            const item = await addSegment(pool, timeline, source.clip, segment, start, 1, 2);
            if (mixSourceAudio) {
                await finishSourceAudioClip({ project, pool, timeline, item, plan, segment, settings: sourceAudio });
                await checkCurrent(timeline);
            }
        }
    }
    if (plan.video && outro) {
        await checkCurrent(timeline);
        outroDuration = await writeBookendVideo(pool, outro, videoTrack, mainEnd, 'outro');
    }
    const outputEnd = mainEnd + outroDuration;
    if (plan.video && background) {
        await checkCurrent(timeline);
        const backgroundStart = plan.output.backgroundUnderIntro ? timelineStart : start;
        const backgroundEnd = plan.output.backgroundUnderOutro ? outputEnd : mainEnd;
        check(await timeline.SetTrackName('video', 1, labels.background), 'timeline-background-failed');
        await writeBackground(pool, timeline, background, backgroundStart, backgroundEnd - backgroundStart, checkCurrent);
    }
    if (intro?.hasAudio || outro?.hasAudio) {
        const track = nextAudio++;
        await checkCurrent(timeline);
        await addTrack(timeline, track, labels.bookends);
        if (intro?.hasAudio) await writeBookendAudio(pool, intro, track, timelineStart, introDuration, 'intro');
        if (outro?.hasAudio) {
            await checkCurrent(timeline);
            await writeBookendAudio(pool, outro, track, mainEnd, outroDuration, 'outro');
        }
    }
    let narrationEnd = outputEnd;
    for (const { language, lanes } of plan.tracks) {
        for (const [index, entries] of lanes.entries()) {
            const track = nextAudio++;
            const name = labels.languages[language] ?? language.toUpperCase();
            await addTrack(timeline, track, index ? `${name} (${index + 1})` : name);
            for (const entry of entries) {
                await checkCurrent(timeline);
                const item = await append(pool, assets.get(entry.path), track, start + entry.start, 2);
                if ((!plan.hasCuts && outroDuration > 0) && Number(await item.GetEnd()) > mainEnd) {
                    check(await item.SetEnd?.(mainEnd, false, false), 'timeline-position-failed');
                    check(Number(await item.GetEnd()) === mainEnd, 'timeline-position-failed');
                }
                if (plan.hasCuts) narrationEnd = Math.max(narrationEnd, Number(await item.GetEnd()));
                check(Math.abs(Number(await item.GetStart()) - start - entry.start) < 1, 'timeline-position-failed');
            }
        }
    }
    if (silence) {
        await checkCurrent(timeline);
        const track = nextAudio++;
        await addTrack(timeline, track, labels.padding);
        const item = await append(pool, silence, track, timelineStart, 2);
        if (Number(await item.GetEnd()) !== outputEnd) {
            check(await item.SetEnd?.(outputEnd, false, false), 'timeline-position-failed');
        }
    }
    if (music) {
        await checkCurrent(timeline);
        await addTrack(timeline, nextAudio, labels.music);
        const musicStart = plan.output.musicOverIntro ? timelineStart : start;
        const musicEnd = plan.output.musicOverOutro ? outputEnd : mainEnd;
        await writeMusic({ project, pool, timeline, media: music, track: nextAudio, plan, music: musicSettings,
            start: musicStart, end: musicEnd, mainStart: start, checkCurrent });
    }
    const markersByFrame = new Map();
    for (const marker of plan.markers) {
        const frame = introDuration + plan.picture.toOutput(marker.frame);
        if (!markersByFrame.has(frame)) markersByFrame.set(frame, []);
        markersByFrame.get(frame).push(marker);
    }
    for (const [frame, markers] of markersByFrame) {
        // Resolve stores a single timeline marker per frame.
        const [first] = markers;
        const note = markers.length === 1 ? first.note : markers.map((marker) => marker.note || labels.marker).join('\n');
        const color = markers.some((marker) => marker.highlighted) ? 'Yellow' : 'Blue';
        const ids = markers.map((marker) => marker.id).join(',');
        check(await timeline.AddMarker(frame, color, first.note || labels.marker, note, 1, `screenflow:${ids}`), 'timeline-marker-failed');
    }
    const end = Number(await timeline.GetEndFrame());
    check(Number.isFinite(end) && Math.abs(end - narrationEnd) <= (outroDuration > 0 ? 0 : 1), 'timeline-position-failed');
    return { introDuration, outroDuration };
}

module.exports = { writeTimeline };
