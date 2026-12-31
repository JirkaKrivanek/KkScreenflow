const { normalizeCursor } = require('../../cursor.cjs');
const { isCut } = require('../../retime-event.cjs');
const { resolveClickAppearance } = require('../../click-appearance.cjs');
const { resolveClickStyle } = require('../../click-event.cjs');
const { ResolveError } = require('./bridge.cjs');
const { outputNames } = require('../../timeline-output.cjs');
const { normalizeDeviceFrame } = require('../../device-frame.cjs');
const { normalizeProjectOutput } = require('../../project-output.cjs');
const { isZoom, usesOutputZooms, validateZoomSequence, outputZooms } = require('../../zoom-event.cjs');

const { normalFrameRate, picturePlan, indexedPicturePlan } = require('../../retime.cjs');

const { cutAt } = require('../../cut-placement.cjs');
const { clipSequence } = require('../../clip-sequence.cjs');
const { originalClip } = require('../../project-event.cjs');

function audioLanes(recordings, language, picture, fps) {
    const lanes = [[]];
    const ordered = recordings.filter((row) => row.language === language)
        .map((row) => ({ ...row, start: picture.toOutput(row.frame, row.retimeOffset) })).sort((a, b) => a.start - b.start);
    for (const recording of ordered) {
        const item = { ...recording, end: recording.start + Math.ceil(recording.duration * fps) };
        const { start } = item;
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
    const cuts = data.events.filter(isCut);
    if ([...data.events, ...data.markers].some((event) => !isCut(event) && cutAt(cuts, event.frame))) {
        throw new ResolveError('timeline-cut-start');
    }
    const picture = indexedPicturePlan(data.events, count, fps, starts);
    if (picture.error) throw new ResolveError(picture.error);
    // Before any retiming, zoom durations count decoded source frames.
    const zooms = data.events.filter(isZoom).map((event) => {
        if (!starts?.length || usesOutputZooms(data.events)) return event;
        const end = event.frame + event.durationFrames;
        if (end > starts.length) throw new ResolveError('timeline-event-outside-source');
        return { ...event, durationFrames: Math.max(1, picture.toOutput(end) - picture.toOutput(event.frame)) };
    });
    return { picture, zooms, cuts, count, fps, reported };
}

function validateVoiceoverBounds(recordings, { picture, fps }) {
    if (recordings.some(({ frame, retimeOffset, duration }) =>
        picture.toOutput(frame, retimeOffset) + Math.ceil(duration * fps) > picture.duration)) {
        throw new ResolveError('timeline-voiceover-overflow');
    }
}

async function sequencePicture(data, sources) {
    const entries = [];
    for (const [index, { clip, properties }] of sources.entries()) {
        const { clipKey } = data.clips[index];
        const events = data.events.filter((event) => (event.clipKey ?? originalClip) === clipKey);
        const markers = data.markers.filter((marker) => (marker.clipKey ?? originalClip) === clipKey);
        const starts = await readSourceStarts(properties);
        const source = sourcePicture({ events, markers }, properties, starts);
        const { picture, zooms } = source;
        const error = validateZoomSequence(zooms, picture);
        if (error) throw new ResolveError(error);
        if (outputZooms(zooms, picture).some(({ end }) => end > picture.duration)) {
            throw new ResolveError('timeline-event-outside-source');
        }
        entries.push({ ...source, clipKey, clip, properties, events, markers, count: starts?.length || source.count });
    }
    const [{ fps, reported }] = entries;
    const picture = clipSequence(entries, fps);
    const clips = picture.clips;
    const zooms = clips.flatMap((clip) => outputZooms(clip.zooms, clip.picture).map(({ event, start, end }) => ({
        ...picture.toTimeline(event, clip), durationFrames: Math.max(1, clip.mapOutput(end) - clip.mapOutput(start)),
    })));
    const events = clips.flatMap((clip) => clip.events.map((event) => picture.toTimeline(event, clip)));
    const markers = clips.flatMap((clip) => clip.markers.map((marker) => picture.toTimeline(marker, clip)));
    return { sequence: true, picture, zooms, fps, reported, count: picture.count, cuts: events.filter(isCut),
        data: { ...data, events, markers } };
}

function planTimelines(data, recordings, properties, base, mode, starts, source = sourcePicture(data, properties, starts)) {
    const { picture, zooms, cuts, count, fps, reported } = source;
    const effects = [...zooms, ...data.events.filter(({ type }) => type === 'click').map((event) => ({
        ...event, style: resolveClickStyle(event, data.clickStyle), appearance: resolveClickAppearance(event, data.clickAppearance),
    }))];
    const validation = validateZoomSequence(zooms, picture);
    if (validation) throw new ResolveError(validation);
    if ((source.sequence || !cuts.length) && outputZooms(zooms, picture).some(({ end }) => end > picture.duration)) {
        throw new ResolveError('timeline-event-outside-source');
    }
    validateVoiceoverBounds(recordings, source);
    const names = outputNames(base, data.languages, mode);
    const languageAudio = data.languages.map((language) => ({ language, lanes: audioLanes(recordings, language, picture, fps) }));
    const frame = normalizeDeviceFrame(data.frame);
    const projectOutput = normalizeProjectOutput(data.output);
    function output(name, video, tracks) {
        return { picture, fps, rate: reported, effects, cursor: normalizeCursor(data.cursor), frame: video ? frame : null,
            output: projectOutput, markers: data.markers,
            count, duration: picture.duration, name, video, tracks, hasCuts: !source.sequence && cuts.length > 0 };
    }
    if (mode === 'multitrack') return [output(names[0], true, languageAudio)];
    return languageAudio.map((track, i) => output(names[i], mode === 'separate' || i === 0, [track]));
}

module.exports = { planTimelines, picturePlan, sourcePicture, sequencePicture, readSourceStarts, validateVoiceoverBounds };
