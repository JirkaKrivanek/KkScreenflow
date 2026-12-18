import retimeEvent from '../../src/retime-event.cjs';
import retime from '../../src/retime.cjs';
import zoomEvents from '../../src/zoom-event.cjs';
import timelineTrim from '../../src/timeline-trim.cjs';
import { minuteTime } from '../minute-time.mjs';

const { isRetime, retimeSourceEnd } = retimeEvent;

export function sourceClock(media, index, mediaDuration) {
    if (!media || !Number.isFinite(mediaDuration) || mediaDuration <= 0) return null;
    const indexed = index?.starts;
    let indexedCount = indexed?.length ?? 0;
    while (indexedCount > 0 && indexed[indexedCount - 1] >= mediaDuration) indexedCount -= 1;
    const starts = indexedCount ? indexed : null;
    const fps = media.fps;
    if (!starts && !(Number.isFinite(fps) && fps > 0)) return null;
    const count = indexedCount || Math.max(1, Math.min(media.frames || Infinity, Math.ceil(mediaDuration * fps)));
    const start = starts?.[0] ?? 0;
    const end = starts ? Math.min(mediaDuration, Math.max(starts[count - 1], index.end)) : mediaDuration;
    const duration = Math.max(end - start, Number.EPSILON);
    const clampFrame = (frame) => Math.max(0, Math.min(count - 1, frame));
    const timestamp = (frame) => starts?.[clampFrame(frame)] ?? clampFrame(frame) / fps;

    function atTime(time) {
        let low = 0;
        let high = count;
        while (low < high) {
            const mid = Math.floor((low + high) / 2);
            if (timestamp(mid) <= time) low = mid + 1;
            else high = mid;
        }
        return clampFrame(low - 1);
    }

    function nearest(time) {
        const previous = atTime(time);
        const next = clampFrame(previous + 1);
        return time - timestamp(previous) <= timestamp(next) - time ? previous : next;
    }

    return {
        duration, count, fps, indexed: Boolean(starts), clampFrame,
        starts: starts?.length === count ? starts : starts?.slice(0, count),
        gridCount: media.frames || count,
        position: (frame) => timestamp(frame) - start,
        mediaTime: timestamp,
        boundary: (frame) => frame >= count ? duration : timestamp(frame) - start,
        mediaFrame: atTime,
        frameAt: (sourceTime) => atTime(sourceTime + start),
        nearestFrame: (sourceTime) => nearest(sourceTime + start),
        seekTime(frame) {
            const from = timestamp(frame);
            const to = frame === count - 1 ? mediaDuration : Math.min(timestamp(frame + 1), mediaDuration);
            return Math.min(mediaDuration - 0.000001, from + Math.max(0, Math.min(0.005, (to - from) / 2)));
        },
    };
}

export function outputGrid(source, events, rate) {
    if (!source) return null;
    const fps = retime.normalFrameRate(rate);
    if (!(Number.isFinite(fps) && fps > 0)) return null;
    return retime.indexedPicturePlan(events, source.gridCount, fps, source.starts);
}

export function outputClock(source, events, rate, trim, grid, forceGrid = false) {
    if (!source) return null;
    const fps = retime.normalFrameRate(rate);
    const changes = events.filter((event) => isRetime(event) && event.frame < source.count && retimeSourceEnd(event) <= source.count);
    const complete = (source.starts || source.count === source.gridCount) && events.filter(isRetime).length === changes.length;
    const displayGrid = grid && !grid.error && complete ? grid : null;
    const picture = (changes.length || forceGrid) && Number.isFinite(fps) && fps > 0
        ? displayGrid ?? retime.indexedPicturePlan(changes, source.starts ? source.gridCount : source.count, fps, source.starts)
        : null;
    const retimed = changes.length > 0;
    if ((trim?.start || trim?.end) && grid && !grid.error) {
        const bounds = timelineTrim.trimBounds(grid, trim);
        if (bounds.end > bounds.start) {
            const cropped = timelineTrim.trimPicture(grid, bounds);
            const position = (frame, offset) => cropped.toOutput(frame, offset) / fps;
            const anchorAt = (time) => cropped.fromOutput(Math.floor(time * fps + 1e-8));
            const nearestAnchor = (time) => cropped.fromOutput(Math.round(time * fps));
            const range = (event) => timelineTrim.outputEventRange(event, grid, fps, retimed);
            return { ...source, picture: cropped, retimed, fps, duration: cropped.duration / fps,
                position, boundary: position, anchorAt, nearestAnchor,
                afterHolds: (frame) => cropped.afterHolds(frame) / fps,
                frameAt: (time) => anchorAt(time).frame, nearestFrame: (time) => nearestAnchor(time).frame,
                eventPosition: (event) => (range(event).start - bounds.start) / fps,
                eventEnd: (event) => (range(event).end - bounds.start) / fps,
            };
        }
    }
    if (!picture || picture.error) {
        return { ...source, fps: Number.isFinite(fps) && fps > 0 ? fps : source.fps, retimeError: picture?.error,
            anchorAt: (time) => ({ frame: source.frameAt(time), retimeOffset: 0 }),
            nearestAnchor: (time) => ({ frame: source.nearestFrame(time), retimeOffset: 0 }),
            afterHolds: source.boundary,
            eventPosition: (event) => source.position(event.frame),
            eventEnd: (event) => source.boundary(event.frame + event.durationFrames),
        };
    }
    const position = (frame, offset) => picture.toOutput(source.clampFrame(frame), offset) / fps;
    const boundary = (frame) => picture.toOutput(Math.max(0, Math.min(source.count, frame))) / fps;
    const anchorAt = (time) => picture.fromOutput(Math.floor(time * fps + 1e-8));
    const nearestAnchor = (time) => picture.fromOutput(Math.round(time * fps));
    return { ...source, picture, retimed, fps, duration: picture.duration / fps, position, boundary, anchorAt, nearestAnchor,
        afterHolds: (frame) => picture.afterHolds(frame) / fps,
        frameAt: (time) => anchorAt(time).frame, nearestFrame: (time) => nearestAnchor(time).frame,
        eventPosition: (event) => (picture.ranges.get(event.id)?.start ?? picture.toOutput(event.frame, event.retimeOffset)) / fps,
        eventEnd: (event) => (zoomEvents.isZoom(event) ? zoomEvents.zoomOutputRange(event, picture).end
            : picture.ranges.get(event.id)?.end ?? picture.toOutput(event.frame + event.durationFrames)) / fps,
    };
}

export function draggedPlayheadAnchor(clock, eventTime, playhead, previous) {
    const time = playhead.offset === null ? playhead.time : eventTime + playhead.offset;
    return clock.position(previous.frame, previous.retimeOffset) === time ? previous : clock.nearestAnchor(time);
}

export function editOutputZoom(clock, events, event, time, edge) {
    const { picture, fps } = clock;
    const limits = zoomEvents.zoomOutputLimits(event, events, picture);
    limits.first = Math.max(0, limits.first);
    limits.end = Math.min(picture.duration, limits.end);
    const anchor = Math.round(time * fps);
    const currentEnd = Math.min(limits.end, limits.start + event.durationFrames);
    let start = limits.start;
    let length = event.durationFrames;
    if (edge === 'start') {
        start = Math.max(limits.first, Math.min(currentEnd - 1, anchor));
        length = Math.max(1, currentEnd - start);
    } else if (edge === 'end') {
        length = Math.max(1, Math.min(limits.end, anchor) - start);
    } else {
        start = Math.max(limits.first, Math.min(limits.end - length, anchor));
    }
    return { ...picture.fromOutput(start), durationFrames: length };
}

export function firstFrame(first, last, matches) {
    let high = last + 1;
    while (first < high) {
        const middle = Math.floor((first + high) / 2);
        if (matches(middle)) high = middle;
        else first = middle + 1;
    }
    return first;
}

export function nearestFrameBetween(first, last, time, at) {
    const near = firstFrame(first, last, (frame) => at(frame) >= time);
    if (near > last) return last;
    return near > first && Math.abs(at(near - 1) - time) < Math.abs(at(near) - time) ? near - 1 : near;
}

export function framesForDuration(clock, start, seconds, maxDuration) {
    let low = start + 1;
    let high = start + maxDuration;
    const target = clock.position(start) + seconds;
    while (low < high) {
        const mid = Math.floor((low + high) / 2);
        if (clock.boundary(mid) < target) low = mid + 1;
        else high = mid;
    }
    if (low > start + 1 && Math.abs(clock.boundary(low - 1) - target) < Math.abs(clock.boundary(low) - target)) low -= 1;
    return low - start;
}

export function trimSourceRange(clock, event, edge, time, snapToSeconds, limits) {
    const end = Math.min(clock.count, event.frame + event.durationFrames);
    const rounding = (seconds) => snapToSeconds ? Math.max(1, Math.round(seconds)) : seconds;
    if (edge === 'start') {
        const endTime = clock.boundary(end);
        const target = endTime - rounding(endTime - time);
        const frame = Math.max(limits.first, Math.min(end - 1, clock.nearestFrame(target)));
        return { frame, durationFrames: end - frame };
    }
    const duration = rounding(time - clock.position(event.frame));
    return { frame: event.frame, durationFrames: framesForDuration(clock, event.frame, duration, limits.maxDuration) };
}

export function formatSourceTime(seconds, precision = 0) {
    const factor = 10 ** precision;
    const units = Math.max(0, Math.round(seconds * factor));
    const whole = Math.floor(units / factor);
    const pad = (part) => String(part).padStart(2, '0');
    const time = [Math.floor(whole / 3600), Math.floor(whole / 60) % 60, whole % 60].map(pad).join(':');
    return precision ? `${time}.${String(units % factor).padStart(precision, '0')}` : time;
}

export function rulerTicks(duration, pixels, from = 0, to = duration) {
    if (!duration || pixels <= 0) return [];
    const density = pixels / duration;
    const interval = Math.max(1, 60 / density);
    const magnitude = 10 ** Math.floor(Math.log10(interval));
    const step = ([1, 2, 5, 10].find((number) => number * magnitude >= interval) ?? 10) * magnitude;
    const divisions = [100, 50, 20, 10, 5, 2].find((value) => density / value >= 4) ?? 1;
    const first = Math.max(0, Math.floor(from * divisions));
    const last = Math.min(Math.floor(duration * divisions), Math.ceil(to * divisions));
    return Array.from({ length: Math.max(0, last - first + 1) }, (_value, index) => {
        const time = (first + index) / divisions;
        const second = Number.isInteger(time);
        return { time, second, label: second && time % step === 0 ? minuteTime(time) : '' };
    });
}

export function formatFrameDuration(duration, fps) {
    if (!(Number.isFinite(duration) && duration > 0 && Number.isFinite(fps) && fps >= 1)) return '';
    let seconds = Math.floor(duration);
    let frames = Math.round((duration - seconds) * fps);
    if (frames >= Math.round(fps)) {
        seconds += 1;
        frames = 0;
    }
    return `${minuteTime(seconds)}.${String(frames).padStart(3, '0')}`;
}

export function formatFrameTime(clock, frame) {
    if (!clock) return '00:00.000';
    const current = clock.clampFrame(frame);
    const tolerance = 1e-8;
    const second = Math.floor(clock.position(current) + tolerance);
    const first = second ? clock.frameAt(second - tolerance) + 1 : 0;
    return `${minuteTime(second)}.${String(current - first).padStart(3, '0')}`;
}
