const { resolveClickAppearance } = require('../../click-appearance.cjs');
const { resolveClickStyle } = require('../../click-event.cjs');
const { ResolveError } = require('./bridge.cjs');
const { outputNames } = require('../../timeline-output.cjs');
const { normalizeDeviceFrame } = require('../../device-frame.cjs');
const { normalizeProjectOutput } = require('../../project-output.cjs');
const { validateZoomSequence, outputZooms } = require('../../zoom-event.cjs');

const { normalFrameRate, picturePlan, indexedPicturePlan } = require('../../retime.cjs');

function audioLanes(recordings, language, picture, fps) {
    const lanes = [[]];
    const ordered = recordings.filter((row) => row.language === language)
        .map((row) => ({ ...row, start: picture.toOutput(row.frame, row.retimeOffset) })).sort((a, b) => a.start - b.start);
    for (const recording of ordered) {
        const { start } = recording;
        const end = start + Math.max(1, Math.ceil(recording.duration * fps));
        const item = { ...recording, start, end };
        const lane = lanes.find((entries) => !entries.length || entries.at(-1).end <= start);
        if (lane) lane.push(item);
        else lanes.push([item]);
    }
    return lanes;
}

function planTimelines(data, recordings, properties, base, mode, starts) {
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
    // Without retiming the editor measures zoom spans in original frames.
    // Once retimed, durationFrames is already expressed in output frames.
    const retimed = data.events.some(({ type }) => type === 'freeze' || type === 'slowdown');
    const effects = data.events.filter(({ type }) => type === 'zoom' || type === 'click').map((event) => {
        if (event.type === 'click') {
            return { ...event, style: resolveClickStyle(event, data.clickStyle), appearance: resolveClickAppearance(event, data.clickAppearance) };
        }
        if (!starts?.length || retimed) return event;
        const end = event.frame + event.durationFrames;
        if (end > starts.length) throw new ResolveError('timeline-event-outside-source');
        return { ...event, durationFrames: Math.max(1, picture.toOutput(end) - picture.toOutput(event.frame)) };
    });
    const validation = validateZoomSequence(effects, picture);
    if (validation) throw new ResolveError(validation);
    if (outputZooms(effects, picture).some(({ end }) => end > picture.duration)) throw new ResolveError('timeline-event-outside-source');
    const names = outputNames(base, data.languages, mode);
    const languageAudio = data.languages.map((language) => ({ language, lanes: audioLanes(recordings, language, picture, fps) }));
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
            output: projectOutput, markers: data.markers, count, duration, name, video, tracks };
    }
    if (mode === 'multitrack') return [output(names[0], commonEnd, true, languageAudio)];
    return languageAudio.map((track, i) => output(names[i], mode === 'separate' ? languageEnd(track) : commonEnd,
        mode === 'separate' || i === 0, [track]));
}

module.exports = { planTimelines, picturePlan };
