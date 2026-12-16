const { ResolveError } = require('./bridge.cjs');
const { applyEffects } = require('./timeline-effects.cjs');
const { finishMusicClip } = require('./timeline-music.cjs');
const { writeBackground } = require('./timeline-background.cjs');
const { outputRaster } = require('../../project-output.cjs');

function check(value, code = 'timeline-create-failed') {
    if (!value) throw new ResolveError(code);
    return value;
}

async function addTrack(timeline, index, name) {
    const count = await timeline.GetTrackCount('audio');
    if (count < index) check(await timeline.AddTrack('audio', 'stereo'));
    check(await timeline.SetTrackName('audio', index, name));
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
    const [item] = await pool.AppendToTimeline([{
        mediaPoolItem: media, trackIndex: track, recordFrame: start, mediaType: rateType,
        ...(bounds ? { startFrame: bounds.source, endFrame: bounds.sourceEnd } : {}),
    }]) ?? [];
    return check(item);
}

async function addSegment(pool, clip, segment, start, track, mediaType) {
    const item = await append(pool, clip, track, start + segment.start, mediaType, segment);
    if (segment.speed !== 100) {
        check(await item.SetSpeed?.({ Percentage: segment.speed, PitchCorrection: true, RippleTimeline: false }), 'timeline-retime-failed');
    }
    const end = start + segment.end;
    if (Number(await item.GetEnd()) !== end) {
        // Resolve may keep a freeze at the clip's original length or round a speed boundary differently.
        check(await item.SetEnd?.(end, false, false), 'timeline-retime-failed');
        check(Number(await item.GetEnd()) === end, 'timeline-retime-failed');
    }
    check(Number(await item.GetStart()) === start + segment.start, 'timeline-position-failed');
    return item;
}

async function writeTimeline({ project, pool, clip, properties }, timeline, plan, assets, checkCurrent, labels, music, background) {
    check(await project.SetCurrentTimeline(timeline));
    const resolution = String(properties.Resolution ?? '').match(/(\d+)\s*[x×]\s*(\d+)/iu);
    const raster = resolution && { width: Number(resolution[1]), height: Number(resolution[2]) };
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
    const start = Number(await timeline.GetStartFrame());
    check(Number.isSafeInteger(start), 'timeline-position-failed');
    const audioChannels = Number(properties['Audio Ch'] ?? properties['Audio Channels']);
    const sourceHasAudio = Number.isFinite(audioChannels) ? audioChannels > 0
        : Boolean(properties['Audio Codec'] && properties['Audio Codec'] !== 'None');
    let nextAudio = 1;
    await checkCurrent(timeline);
    const videoTrack = background && plan.video ? 2 : 1;
    if (plan.video) {
        const videoTracks = await timeline.GetTrackCount('video');
        for (let index = videoTracks; index < videoTrack; index++) check(await timeline.AddTrack('video'));
        if (background) {
            check(await timeline.SetTrackName('video', 1, labels.background), 'timeline-background-failed');
            await writeBackground(pool, timeline, background, start, plan.duration, checkCurrent);
        }
    }
    if (sourceHasAudio) {
        await addTrack(timeline, nextAudio, labels.source);
        nextAudio += 1;
    }
    for (const segment of plan.picture.segments) {
        if (segment.start >= plan.duration || (!plan.video && !sourceHasAudio)) break;
        await checkCurrent(timeline);
        if (plan.video) {
            const item = await addSegment(pool, clip, segment, start, videoTrack, 1);
            await applyEffects(item, plan, segment, raster, viewport);
        }
        if (sourceHasAudio && segment.speed) await addSegment(pool, clip, segment, start, 1, 2);
    }
    for (const { language, lanes } of plan.tracks) {
        for (const [index, entries] of lanes.entries()) {
            const track = nextAudio++;
            const name = labels.languages[language] ?? language.toUpperCase();
            await addTrack(timeline, track, index ? `${name} (${index + 1})` : name);
            for (const entry of entries) {
                await checkCurrent(timeline);
                const item = await append(pool, assets.get(entry.path), track, start + entry.start, 2);
                if (plan.exactEnd && Number(await item.GetEnd()) > start + plan.duration) {
                    check(await item.SetEnd?.(start + plan.duration, false, false), 'timeline-position-failed');
                    check(Number(await item.GetEnd()) === start + plan.duration, 'timeline-position-failed');
                }
                check(Math.abs(Number(await item.GetStart()) - start - entry.start) < 1, 'timeline-position-failed');
            }
        }
    }
    if (!plan.video && await timeline.GetTrackCount('video')) {
        // Empty new timelines usually contain a default V1. Remove it from audio-only deliverables.
        await timeline.DeleteTrack?.('video', 1);
    }
    if (plan.silence) {
        await checkCurrent(timeline);
        const track = nextAudio++;
        await addTrack(timeline, track, labels.padding);
        const item = await append(pool, assets.get(plan.silence), track, start, 2);
        if (Number(await item.GetEnd()) !== start + plan.duration) {
            check(await item.SetEnd?.(start + plan.duration, false, false), 'timeline-position-failed');
        }
    }
    if (music) {
        await checkCurrent(timeline);
        await addTrack(timeline, nextAudio, labels.music);
        const item = await append(pool, music.item, nextAudio, start, 2);
        await finishMusicClip({ project, pool, timeline, item, plan, music: music.settings, start });
        await checkCurrent(timeline);
    }
    const markersByFrame = new Map();
    for (const marker of plan.markers) {
        const frame = plan.picture.toOutput(marker.frame);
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
    check(Number.isFinite(end) && Math.abs(end - (start + plan.duration)) <= (plan.exactEnd ? 0 : 1), 'timeline-position-failed');
}

module.exports = { writeTimeline };
