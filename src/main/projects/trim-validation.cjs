const { ProjectError } = require('./files.cjs');
const { ResolveError } = require('../resolve/bridge.cjs');
const { sourcePicture, readSourceStarts } = require('../resolve/timeline-plan.cjs');
const { emptyTrim, rangesFor, fitsTrim, insideRange, visibleAt } = require('../../timeline-trim.cjs');

const timingChanged = ({ expected, event }) => event && (!expected
    || ['frame', 'retimeOffset', 'durationFrames', 'durationMs', 'speed'].some((key) => expected[key] !== event[key]));

function createTrimValidation(sourceProperties) {
    async function timing(source) {
        try {
            const properties = await sourceProperties(source.poolId, source.id);
            return [properties, await readSourceStarts(properties)];
        } catch (error) {
            if (error instanceof ResolveError) throw new ProjectError(error.code);
            throw error;
        }
    }

    function project(data, [properties, starts]) {
        try {
            return sourcePicture(data, properties, starts);
        } catch (error) {
            if (error instanceof ResolveError) throw new ProjectError(error.code);
            throw error;
        }
    }

    return {
        async edit(before, after, applied, recordings) {
            const trim = after.trim ?? emptyTrim;
            if (!trim.start && !trim.end) return;
            if (applied.kind === 'events' && !applied.changes.some(timingChanged)
                && !applied.changes.some(({ expected, event }) => !event && ['freeze', 'slowdown'].includes(expected?.type))) return;
            const changedMarkers = applied.kind === 'markers' ? after.markers.filter((marker) =>
                !before.markers.some(({ id, frame }) => id === marker.id && frame === marker.frame)) : [];
            if (!['trim', 'events'].includes(applied.kind) && !changedMarkers.length) return;
            const source = await timing(after.source);
            const next = project(after, source);
            if (applied.kind === 'markers') {
                if (changedMarkers.some(({ frame }) => !visibleAt(next.full.toOutput(frame), next.bounds))) {
                    throw new ProjectError('invalid-timeline-trim');
                }
                return;
            }
            const durations = await recordings();
            if (applied.kind === 'trim') {
                const ranges = rangesFor(after.events, next.full, next.fps, durations);
                const blocked = ['start', 'end'].some((side) => trim[side] &&
                    JSON.stringify(trim[side]) !== JSON.stringify(before.trim?.[side])
                    && [...ranges.values()].some((range) => insideRange(next.bounds[side], range)));
                if (blocked) throw new ProjectError('invalid-timeline-trim');
            } else if (!fitsTrim(project(before, source), next, trim, durations)) {
                throw new ProjectError('invalid-timeline-trim');
            }
        },
        async recording(data, id, duration) {
            if (!data.trim?.start && !data.trim?.end) return;
            const { full, fps, bounds } = project(data, await timing(data.source));
            const range = rangesFor(data.events, full, fps, new Map([[id, duration]])).get(id);
            if (data.trim.end && range && visibleAt(range.start, bounds) && range.end > bounds.end) {
                throw new ProjectError('invalid-timeline-trim');
            }
        },
    };
}

module.exports = { createTrimValidation };
