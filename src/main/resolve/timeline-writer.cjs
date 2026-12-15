const { ResolveError } = require('./bridge.cjs');
const { applyEffects } = require('./timeline-effects.cjs');

function check(value, code = 'timeline-create-failed') {
    if (!value) throw new ResolveError(code);
    return value;
}

async function addTrack(timeline, index, name) {
    const count = await timeline.GetTrackCount('audio');
    if (count < index) check(await timeline.AddTrack('audio', 'stereo'));
    check(await timeline.SetTrackName('audio', index, name));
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

async function writeTimeline({ project, pool, clip, properties }, timeline, plan, assets, checkCurrent, labels) {
    check(await project.SetCurrentTimeline(timeline));
    const rate = String(plan.rate);
    const inherited = Number(await timeline.GetSetting('timelineFrameRate'));
    if (Math.abs(inherited - plan.fps) > .005 || !Number.isFinite(inherited)) {
        if (typeof timeline.SetSettings === 'function') {
            await timeline.SetSettings({ useCustomSettings: '1', timelineFrameRate: rate });
        } else {
            check(await timeline.SetSetting('useCustomSettings', '1'), 'timeline-rate-mismatch');
            check(await timeline.SetSetting('timelineFrameRate', rate), 'timeline-rate-mismatch');
        }
        check(Math.abs(Number(await timeline.GetSetting('timelineFrameRate')) - plan.fps) <= .005, 'timeline-rate-mismatch');
    }
    const start = Number(await timeline.GetStartFrame());
    check(Number.isSafeInteger(start), 'timeline-position-failed');
    const resolution = String(properties.Resolution ?? '').match(/(\d+)\s*[x×]\s*(\d+)/iu);
    const raster = resolution && { width: Number(resolution[1]), height: Number(resolution[2]) };
    const audioChannels = Number(properties['Audio Ch'] ?? properties['Audio Channels']);
    const sourceHasAudio = Number.isFinite(audioChannels) ? audioChannels > 0
        : Boolean(properties['Audio Codec'] && properties['Audio Codec'] !== 'None');
    let nextAudio = 1;
    await checkCurrent(timeline);
    if (plan.video && !await timeline.GetTrackCount('video')) check(await timeline.AddTrack('video'));
    if (sourceHasAudio) {
        await addTrack(timeline, nextAudio, labels.source);
        nextAudio += 1;
    }
    for (const segment of plan.picture.segments) {
        if (segment.start >= plan.duration || (!plan.video && !sourceHasAudio)) break;
        await checkCurrent(timeline);
        if (plan.video) {
            const item = await addSegment(pool, clip, segment, start, 1, 1);
            await applyEffects(item, plan, segment, raster);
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
        await addTrack(timeline, nextAudio, labels.padding);
        const item = await append(pool, assets.get(plan.silence), nextAudio, start, 2);
        if (Number(await item.GetEnd()) !== start + plan.duration) {
            check(await item.SetEnd?.(start + plan.duration, false, false), 'timeline-position-failed');
        }
    }
    for (const marker of plan.markers) {
        check(await timeline.AddMarker(plan.picture.toOutput(marker.frame), marker.highlighted ? 'Yellow' : 'Blue',
            marker.note || labels.marker, marker.note, 1, `screenflow:${marker.id}`), 'timeline-marker-failed');
    }
    const end = Number(await timeline.GetEndFrame());
    check(Number.isFinite(end) && Math.abs(end - (start + plan.duration)) <= 1, 'timeline-position-failed');
}

module.exports = { writeTimeline };
