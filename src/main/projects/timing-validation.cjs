const { isCut, isRetime, validateRetimeSequence } = require('../../retime-event.cjs');
const { isZoom, usesOutputZooms, validateZoomSequence, outputZooms } = require('../../zoom-event.cjs');
const { cutAt, relocateCutStarts } = require('../../cut-placement.cjs');
const { normalFrameRate } = require('../../retime.cjs');
const { ProjectError } = require('./files.cjs');
const { ResolveError } = require('../resolve/bridge.cjs');
const { sourcePicture, readSourceStarts } = require('../resolve/timeline-plan.cjs');
const { clipFor } = require('./source-clips.cjs');

const timingChanged = ({ expected, event }) => event && (!expected
    || ['frame', 'retimeOffset', 'mode', 'durationFrames', 'durationMs', 'speed', 'holdOrder'].some((key) => expected[key] !== event[key]));

function createTimingValidation(sourceProperties) {
    async function validate(before, after, applied) {
        if (!after.source) return;
        const edits = applied.kind === 'events' ? applied.changes.filter(timingChanged) : [];
        const changedStarts = edits.filter(({ expected, event }) => !expected || expected.frame !== event.frame
            || (isCut(expected) && !isCut(event)) || expected.retimeOffset !== event.retimeOffset);
        const retimeChanged = edits.some(({ event, expected }) => isRetime(event) || isRetime(expected))
            || applied.changes?.some(({ expected, event }) => !event && isRetime(expected));
        const cuts = after.events.filter(isCut);
        const changedMarkers = applied.kind === 'markers' ? after.markers.filter((marker) =>
            !before.markers.some(({ id, frame }) => id === marker.id && frame === marker.frame)) : [];
        if (changedStarts.some(({ event }) => !isCut(event) && cutAt(cuts, event.frame))
            || changedMarkers.some(({ frame }) => cutAt(cuts, frame))) throw new ProjectError('timeline-cut-start');
        const sourceChanged = applied.kind === 'source' && cuts.length;
        const sequenceChanged = after.clipSequence && (changedStarts.length || changedMarkers.length);
        if (!sourceChanged && !sequenceChanged && !retimeChanged && !edits.some(({ event }) => isZoom(event))) return;
        try {
            const properties = await sourceProperties(after.source.poolId, after.source.id);
            const starts = await readSourceStarts(properties);
            const count = Number(properties.Frames);
            const sourceCount = starts?.length || count;
            const error = validateRetimeSequence(after.events, sourceCount);
            if (error) throw new ProjectError(error);
            if ([...changedStarts.map(({ event }) => event), ...changedMarkers].some(({ frame }) => frame >= sourceCount)) {
                throw new ProjectError('timeline-event-outside-source');
            }
            const adjustments = new Map();
            const apply = (changes) => {
                for (const change of changes) {
                    const prior = adjustments.get(change.id);
                    adjustments.set(change.id, prior ? { ...change, expected: prior.expected } : change);
                }
                after = { ...after, events: after.events.map((event) => adjustments.get(event.id)?.event ?? event) };
            };
            // Store zoom lengths in output frames once a cut makes decoded-frame
            // lengths ambiguous. Keep that unit if the last cut is later removed.
            const usedOutput = usesOutputZooms(before.events);
            const usesOutput = usesOutputZooms(after.events);
            const changingZoomUnits = after.clipSequence && usedOutput !== usesOutput;
            if ((changingZoomUnits || (cuts.length && starts?.length))
                && after.events.some((event) => isZoom(event) && !event.outputDuration)) {
                const previousZooms = usedOutput ? [] : sourcePicture(before, properties, starts).zooms;
                apply(after.events.filter((event) => isZoom(event) && !event.outputDuration).map((expected) => {
                    const previous = previousZooms.find(({ id }) => id === expected.id);
                    return { id: expected.id, expected, event: {
                        ...expected, outputDuration: true, durationFrames: previous?.durationFrames ?? expected.durationFrames,
                    } };
                }));
            }
            const changedCuts = edits.filter(({ event }) => isCut(event)).map(({ event }) => event);
            const covered = (event) => !isCut(event) && Boolean(cutAt(changedCuts, event.frame));
            let markers = after.markers;
            if (changedCuts.length && (after.events.some(covered) || after.markers.some(covered))) {
                const relocated = relocateCutStarts(after.events, after.markers, covered, {
                    count, starts, fps: normalFrameRate(Number.parseFloat(properties.FPS)),
                });
                if (!relocated) throw new ProjectError('timeline-cut-placement');
                apply(relocated.changes);
                markers = relocated.markers;
                after = { ...after, markers };
            }
            const { picture, zooms } = sourcePicture(after, properties, starts);
            const zoomError = validateZoomSequence(zooms, picture);
            if (zoomError) throw new ProjectError(zoomError);
            if ((after.clipSequence || !cuts.length) && outputZooms(zooms, picture).some(({ end }) => end > picture.duration)) {
                throw new ProjectError('timeline-event-outside-source');
            }
            return { changes: [...adjustments.values()], markers };
        } catch (error) {
            if (error instanceof ResolveError) throw new ProjectError(error.code);
            throw error;
        }
    }

    return async (before, after, applied) => {
        if (!after.clipSequence) return validate(before, after, applied);
        if (!['events', 'markers'].includes(applied.kind)) return;
        const changes = [];
        const relocated = new Map();
        for (const clip of after.clips) {
            const belongs = (event) => event && clipFor(event, [clip]);
            const project = (data) => ({ ...data, source: clip, events: data.events.filter(belongs), markers: data.markers.filter(belongs) });
            const edits = applied.changes?.filter(({ expected, event }) => belongs(expected) || belongs(event))
                .map(({ id, expected, event }) => ({
                    id, expected: belongs(expected) ? expected : null, event: belongs(event) ? event : null,
                }));
            if (applied.kind === 'events' && !edits.length) continue;
            const outcome = await validate(project(before), project(after), { ...applied, changes: edits });
            if (!outcome) continue;
            changes.push(...outcome.changes);
            for (const marker of outcome.markers) relocated.set(marker.id, marker);
        }
        return { changes, markers: after.markers.map((marker) => relocated.get(marker.id) ?? marker) };
    };
}

module.exports = { createTimingValidation };
