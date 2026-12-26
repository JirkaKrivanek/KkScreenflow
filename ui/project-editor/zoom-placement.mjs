import zoomEvents from '../../src/zoom-event.cjs';
import { firstFrame, nearestFrameBetween } from './source-time.mjs';

const { isZoom, minZoomScale } = zoomEvents;

export function zoomPlacementAxis(clock, events) {
    if (!clock || clock.retimeError) return null;
    const playback = clock.playback ?? clock;
    const output = playback.retimed && playback.picture;
    const at = output ? (index, edge) => clock.displayTime?.(index / playback.fps, edge) ?? index / playback.fps
        : playback.boundary;
    const edit = output ? (index) => playback.picture.fromOutput(index) : (frame) => ({ frame, retimeOffset: 0 });
    const first = output ? 0 : firstFrame(0, clock.count, (frame) => at(frame) >= 0);
    const end = output ? playback.picture.duration : firstFrame(first, clock.count, (frame) => at(frame) > clock.duration + 1e-8) - 1;
    const ranges = events.filter(isZoom).map((event) => {
        const start = output ? Math.round(playback.eventPosition(event) * playback.fps) : event.frame;
        return { event, start, end: start + event.durationFrames };
    }).sort((a, b) => a.start - b.start);
    const clips = output ? playback.picture.clips : undefined;
    return { at, edit, first, end, ranges, output, clips };
}

function withinClip(axis, index) {
    const clip = axis.clips?.find(({ start, end }) => start <= index && index < end);
    if (!clip) return axis;
    return { ...axis, first: clip.start, end: clip.end,
        ranges: axis.ranges.filter(({ start }) => start >= clip.start && start < clip.end) };
}

export function zoomInsertionAt(clock, axis, frame, retimeOffset) {
    if (!axis || axis.first >= axis.end) return null;
    const { at, edit, output } = axis;
    const head = output ? Math.round(clock.position(frame, retimeOffset) * clock.fps) : frame;
    const { first, end, ranges } = withinClip(axis, head);
    if (head < first || head >= end || ranges.some((range) => range.start <= head && head < range.end)) return null;
    const previous = ranges.findLast((range) => range.end <= head);
    const next = ranges.find((range) => range.start > head);
    const left = Math.max(first, previous?.end ?? first);
    const right = Math.min(end, next?.start ?? end);
    if (left >= right) return null;

    const returning = previous?.event.scale > minZoomScale;
    const duration = Math.min(1, at(right) - at(left));
    const desired = at(head) - (returning ? duration : 0);
    const target = Math.max(at(left), Math.min(at(right) - duration, desired));
    const start = nearestFrameBetween(left, right - 1, target, at);
    const finish = nearestFrameBetween(start + 1, right, target + duration, at);
    return {
        ...edit(start), durationFrames: finish - start,
        scale: returning ? minZoomScale : 200,
        point: returning ? previous.event.point : undefined,
    };
}

export function zoomMoveGaps(axis, event) {
    if (axis.clips) {
        return axis.clips.flatMap(({ start, end }) => zoomMoveGaps({
            ...withinClip(axis, start), clips: undefined, first: start, end,
        }, event));
    }
    const gaps = [];
    let first = axis.first;
    for (const range of axis.ranges) {
        if (range.event.id === event.id || range.end <= axis.first) continue;
        if (range.start >= axis.end) break;
        const last = range.start - event.durationFrames;
        if (last >= first) gaps.push({ first, last });
        first = Math.max(first, range.end);
    }
    const last = axis.end - event.durationFrames;
    if (last >= first) gaps.push({ first, last });
    return gaps;
}

export function placeZoom(axis, gaps, event, time, edge = 'start', previous, hysteresis = 0) {
    const length = event.durationFrames;
    const at = (start) => edge === 'end' ? axis.at(start + length, 'end') : axis.at(start, 'start');
    let best;
    let distance = Infinity;
    for (const gap of gaps) {
        const start = nearestFrameBetween(gap.first, gap.last, time, at);
        const boundary = at(start);
        const score = Math.abs(boundary - time) - (gap === previous ? hysteresis : 0);
        if (score >= distance) continue;
        distance = score;
        best = { gap, boundary, edit: { ...axis.edit(start), durationFrames: length } };
    }
    return best;
}

export function trimZoom(axis, event, edge, time) {
    const target = axis.ranges.find((range) => range.event.id === event.id);
    if (!target) return null;
    axis = withinClip(axis, target.start);
    const index = axis.ranges.findIndex((range) => range.event.id === event.id);
    if (index < 0) return null;
    const range = axis.ranges[index];
    const first = Math.max(axis.first, axis.ranges[index - 1]?.end ?? axis.first);
    const last = Math.min(axis.end, axis.ranges[index + 1]?.start ?? axis.end);
    if (first >= range.end || range.start >= last) return null;
    const start = edge === 'start'
        ? nearestFrameBetween(first, range.end - 1, time, (frame) => axis.at(frame, 'start')) : range.start;
    const end = edge === 'end'
        ? nearestFrameBetween(range.start + 1, last, time, (frame) => axis.at(frame, 'end')) : range.end;
    return { boundary: axis.at(edge === 'start' ? start : end, edge),
        edit: { ...axis.edit(start), durationFrames: end - start } };
}
