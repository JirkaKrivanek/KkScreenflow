const { isRetime } = require('./retime-event.cjs');
const { zoomOutputRange } = require('./zoom-event.cjs');

const emptyTrim = { start: null, end: null };

function readTrim(value) {
    if (!value) return null;
    const valid = (anchor) => anchor === null || (Number.isSafeInteger(anchor?.frame) && anchor.frame >= 0
        && Number.isSafeInteger(anchor.retimeOffset) && anchor.retimeOffset >= 0);
    if (!valid(value.start) || !valid(value.end)) return null;
    const copy = (anchor) => anchor && { frame: anchor.frame, retimeOffset: anchor.retimeOffset };
    return { start: copy(value.start), end: copy(value.end) };
}

function trimBounds(picture, trim) {
    const at = (anchor, fallback) => anchor ? picture.toOutput(anchor.frame, anchor.retimeOffset) : fallback;
    return { start: at(trim?.start, 0), end: at(trim?.end, picture.duration) };
}

function outputEventRange(event, picture, fps, retimed, voiceoverDuration) {
    const range = picture.ranges.get(event.id);
    if (range) return range;
    const start = picture.toOutput(event.frame, event.retimeOffset);
    if (event.type === 'zoom') {
        return retimed ? zoomOutputRange(event, picture)
            : { start, end: Math.max(start + 1, picture.toOutput(event.frame + event.durationFrames)) };
    }
    return event.type === 'voiceover' ? voiceoverRange(start, voiceoverDuration, fps) : { start, end: start };
}

function voiceoverRange(start, duration, fps) {
    return { start, end: start + (duration > 0 ? Math.ceil(duration * fps) : 0) };
}

function voiceoverOverflow(range, bounds) {
    return insideRange(bounds.start, range) || insideRange(bounds.end, range);
}

function insideRange(frame, { start, end }) {
    return start < frame && frame < end;
}

function visibleAt(frame, { start, end }) {
    return frame >= start && frame < end;
}

function rangesFor(events, picture, fps, durations) {
    const retimed = events.some(isRetime);
    return new Map(events.map((event) => [event.id, outputEventRange(event, picture, fps, retimed, durations.get(event.id))]));
}

function fitsTrim(before, after, trim, durations, changes) {
    const movedVoiceovers = new Set(changes.filter(({ expected, event }) => expected?.type === 'voiceover'
        && event.type === 'voiceover').map(({ event }) => event.id));
    const previous = rangesFor(before.events, before.full, before.fps, durations);
    const updated = rangesFor(after.events, after.full, after.fps, durations);
    return [...updated].every(([id, range]) => {
        const original = previous.get(id);
        if (movedVoiceovers.has(id) && (visibleAt(original.start, before.bounds) || voiceoverOverflow(original, before.bounds))) {
            return visibleAt(range.start, after.bounds);
        }
        if (!original && !visibleAt(range.start, after.bounds)) return false;
        if (original && ((original.start < before.bounds.start) !== (range.start < after.bounds.start)
            || (original.start >= before.bounds.end) !== (range.start >= after.bounds.end))) return false;
        return ['start', 'end'].every((side) => {
            const boundary = after.bounds[side];
            const oldBoundary = before.bounds[side];
            return !trim[side] || !insideRange(boundary, range)
                || (original && insideRange(oldBoundary, original) && range.end - boundary <= original.end - oldBoundary
                    && boundary - range.start <= oldBoundary - original.start);
        });
    });
}

function trimPicture(picture, { start, end }) {
    const segments = picture.segments.flatMap((segment) => {
        const first = Math.max(start, segment.start);
        const last = Math.min(end, segment.end);
        if (last <= first) return [];
        const sourceAt = (frame) => segment.source + Math.round((frame - segment.start)
            * (segment.sourceEnd - segment.source) / (segment.end - segment.start));
        return [{
            ...segment, start: first - start, end: last - start,
            source: segment.speed ? sourceAt(first) : segment.source,
            sourceEnd: segment.speed ? sourceAt(last) : segment.sourceEnd,
        }];
    });
    const ranges = new Map([...picture.ranges].map(([id, range]) =>
        [id, { start: range.start - start, end: range.end - start }]));
    return {
        segments, ranges, duration: end - start,
        toOutput: (frame, offset) => picture.toOutput(frame, offset) - start,
        afterHolds: (frame) => picture.afterHolds(frame) - start,
        fromOutput: (frame) => picture.fromOutput(Math.max(start, Math.min(end - 1, start + frame))),
    };
}

module.exports = { emptyTrim, readTrim, trimBounds, outputEventRange, insideRange, visibleAt, voiceoverRange, voiceoverOverflow, rangesFor, fitsTrim, trimPicture };
