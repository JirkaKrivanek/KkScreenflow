const { resolveClickAppearance } = require('../../click-appearance.cjs');
const { resolveClickStyle } = require('../../click-event.cjs');
const { ResolveError } = require('./bridge.cjs');
const { outputNames } = require('../../timeline-output.cjs');
const { normalizeDeviceFrame } = require('../../device-frame.cjs');
const { normalizeProjectOutput } = require('../../project-output.cjs');
const { validateZoomSequence, outputZooms } = require('../../zoom-event.cjs');

const { normalFrameRate, picturePlan, indexedPicturePlan } = require('../../retime.cjs');

const { trimBounds, trimPicture, visibleAt, outputEventRange, insideRange } = require('../../timeline-trim.cjs');

function audioLanes(recordings, language, picture, fps, limit) {
    const lanes = [[]];
    const ordered = recordings.filter((row) => row.language === language)
        .map((row) => ({ ...row, start: picture.toOutput(row.frame, row.retimeOffset) })).sort((a, b) => a.start - b.start);
    for (const recording of ordered) {
        const { start } = recording;
        const end = Math.min(limit, start + Math.max(1, Math.ceil(recording.duration * fps)));
        const item = { ...recording, start, end };
        const lane = lanes.find((entries) => !entries.length || entries.at(-1).end <= start);
        if (lane) lane.push(item);
        else lanes.push([item]);
    }
    return lanes;
}

async function readSourceStarts(properties) {
    const filename = properties['File Path'];
    if (!filename) return undefined;
    try {
        const { readFrameIndex } = require('../../frame-index.cjs');
        return (await readFrameIndex(filename))?.starts;
    } catch { /* Use the same nominal-rate fallback as the preview. */ }
}

function sourcePicture(data, properties, starts) {
    const reported = Number.parseFloat(properties.FPS);
    const fps = normalFrameRate(reported);
    const count = Number(properties.Frames);
    if (!Number.isFinite(fps) || fps < 1 || fps > 240 || !Number.isSafeInteger(count) || count < 2) {
        throw new ResolveError('source-changed');
    }
    for (const marker of data.markers) {
        if (marker.frame >= (starts?.length || count)) throw new ResolveError('timeline-event-outside-source');
    }
    const picture = indexedPicturePlan(data.events, count, fps, starts);
    if (picture.error) throw new ResolveError(picture.error);
    const bounds = trimBounds(picture, data.trim);
    if (bounds.end <= bounds.start) throw new ResolveError('invalid-timeline-trim');
    return { full: picture, bounds, count, fps, reported, events: data.events };
}

function planTimelines(data, recordings, properties, base, mode, starts, source = sourcePicture(data, properties, starts)) {
    const { full, bounds, count, fps, reported } = source;
    const trimmed = Boolean(data.trim?.start || data.trim?.end);
    const picture = trimmed ? trimPicture(full, bounds) : full;
    const visible = (frame, offset) => visibleAt(full.toOutput(frame, offset), bounds);
    // Without retiming the editor measures zoom spans in original frames.
    // Once retimed, durationFrames is already expressed in output frames.
    const retimed = data.events.some(({ type }) => type === 'freeze' || type === 'slowdown');
    if (trimmed && data.events.some((event) => {
        if (event.type === 'voiceover') return false;
        const range = outputEventRange(event, full, fps, retimed);
        return (data.trim.start && insideRange(bounds.start, range)) || (data.trim.end && insideRange(bounds.end, range));
    })) throw new ResolveError('invalid-timeline-trim');
    const effects = data.events.filter(({ type, frame, retimeOffset }) =>
        (type === 'zoom' && full.toOutput(frame, retimeOffset) < bounds.end)
        || (type === 'click' && visible(frame, retimeOffset))).map((event) => {
        if (event.type === 'click') {
            return { ...event, style: resolveClickStyle(event, data.clickStyle), appearance: resolveClickAppearance(event, data.clickAppearance) };
        }
        if (!starts?.length || retimed) return event;
        const end = event.frame + event.durationFrames;
        if (end > starts.length) throw new ResolveError('timeline-event-outside-source');
        return { ...event, durationFrames: Math.max(1, picture.toOutput(end) - picture.toOutput(event.frame)) };
    });
    const validation = validateZoomSequence(effects, full);
    if (validation) throw new ResolveError(validation);
    if (outputZooms(effects, full).some(({ end }) => end > bounds.end)) throw new ResolveError('timeline-event-outside-source');
    const names = outputNames(base, data.languages, mode);
    const audible = recordings.filter(({ frame, retimeOffset }) => visible(frame, retimeOffset));
    const limit = data.trim?.end ? picture.duration : Infinity;
    const languageAudio = data.languages.map((language) => ({ language, lanes: audioLanes(audible, language, picture, fps, limit) }));
    const languageEnd = ({ lanes }) => lanes.reduce((end, lane) => Math.max(end, lane.at(-1)?.end ?? 0), picture.duration);
    const commonEnd = languageAudio.reduce((end, track) => Math.max(end, languageEnd(track)), picture.duration);
    const frame = normalizeDeviceFrame(data.frame);
    const projectOutput = normalizeProjectOutput(data.output);
    function output(name, duration, video, tracks) {
        const segments = [...picture.segments];
        if (video && duration > picture.duration) {
            segments.push({ source: count - 1, sourceEnd: count, start: picture.duration, end: duration, speed: 0 });
        }
        return { picture: { ...picture, segments }, fps, rate: reported, effects, frame: video ? frame : null,
            output: projectOutput, markers: data.markers.filter(({ frame }) => visible(frame)),
            count, duration, name, video, tracks, exactEnd: Boolean(data.trim?.end) };
    }
    if (mode === 'multitrack') return [output(names[0], commonEnd, true, languageAudio)];
    return languageAudio.map((track, i) => output(names[i], mode === 'separate' ? languageEnd(track) : commonEnd,
        mode === 'separate' || i === 0, [track]));
}

module.exports = { planTimelines, picturePlan, sourcePicture, readSourceStarts };
