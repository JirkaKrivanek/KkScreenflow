const { isRetime, isCut, isFreeze, compareRetimes, retimeSourceEnd, validateRetimeSequence } = require('./retime-event.cjs');

function normalFrameRate(reported) {
    const rate = [23.976, 29.97, 47.952, 59.94, 119.88].find((fps) => Math.abs(reported - fps) < .001);
    return rate ? Math.round(rate) * 1000 / 1001 : reported;
}

function picturePlan(events, count, fps) {
    if (events.some(({ frame }) => frame >= count)) return { error: 'timeline-event-outside-source' };
    const error = validateRetimeSequence(events, count);
    if (error) return { error };
    const boundaries = new Map([[0, {}], [count, {}]]);
    const at = (frame) => {
        if (!boundaries.has(frame)) boundaries.set(frame, {});
        return boundaries.get(frame);
    };
    for (const event of events.filter(isRetime).sort(compareRetimes)) {
        const boundary = at(event.frame);
        if (isCut(event)) {
            boundary.cut = event;
            at(retimeSourceEnd(event)).cutEnd = event;
        } else if (isFreeze(event)) {
            (boundary.holds ??= []).push(event);
        } else {
            boundary.speedChange = event;
            at(retimeSourceEnd(event)).speedEnd = event;
        }
    }
    let sourceFrame = 0;
    let outputFrame = 0;
    let activeSpeed;
    let activeCut;
    let exactOutput = 0;
    const segments = [];
    const holds = new Map();
    const afterHolds = new Map();
    const ranges = new Map();
    for (const [frame, boundary] of [...boundaries].sort(([a], [b]) => a - b)) {
        if (frame > sourceFrame) {
            if (!activeCut) {
                const speed = activeSpeed ?? 100;
                exactOutput += (frame - sourceFrame) * 100 / speed;
                // Keep each nonempty retained span on the output grid.
                if (Math.round(exactOutput) <= outputFrame) exactOutput = outputFrame + 1;
                const end = Math.round(exactOutput);
                segments.push({ source: sourceFrame, sourceEnd: frame, start: outputFrame, end, speed });
                outputFrame = end;
            }
            sourceFrame = frame;
        }
        if (boundary.cutEnd) {
            ranges.get(boundary.cutEnd.id).end = outputFrame;
            activeCut = undefined;
        }
        if (boundary.cut) {
            activeCut = boundary.cut;
            ranges.set(activeCut.id, { start: outputFrame, end: outputFrame });
        }
        if (boundary.speedEnd) {
            activeSpeed = undefined;
            ranges.get(boundary.speedEnd.id).end = outputFrame;
        }
        if (!activeCut && boundary.holds?.length) {
            const start = outputFrame;
            holds.set(frame, start);
            for (const event of boundary.holds) {
                const length = Math.max(1, Math.round(event.durationMs * fps / 1000));
                ranges.set(event.id, { start: outputFrame, end: outputFrame + length });
                outputFrame += length;
                exactOutput += length;
            }
            segments.push({ source: frame, sourceEnd: frame + 1, start, end: outputFrame, speed: 0 });
            afterHolds.set(frame, outputFrame);
        }
        if (boundary.speedChange) {
            activeSpeed = boundary.speedChange.speed;
            ranges.set(boundary.speedChange.id, { start: outputFrame, end: outputFrame });
        }
    }

    function sourceStart(frame) {
        if (holds.has(frame)) return holds.get(frame);
        if (frame >= count) return outputFrame;
        const segment = segments.find(({ source, sourceEnd, speed }) => speed && frame >= source && frame < sourceEnd);
        if (!segment) return segments.find(({ source }) => source > frame)?.start ?? outputFrame;
        const start = segment.start + Math.round((frame - segment.source) * (segment.end - segment.start) / (segment.sourceEnd - segment.source));
        return Math.min(start, segment.end - 1);
    }

    function toOutput(frame, offset = 0) {
        if (frame >= count) return outputFrame;
        const start = sourceStart(frame);
        return offset > 0 ? Math.max(start, Math.min(start + offset, sourceStart(frame + 1) - 1)) : start;
    }

    function fromOutput(output) {
        const target = Math.max(0, Math.min(outputFrame - 1, output));
        const segment = segments.find(({ start, end }) => start <= target && target < end);
        if (!segment.speed) return { frame: segment.source, retimeOffset: target - segment.start };
        if (segment.speed > 100) {
            const frame = segment.source + Math.round((target - segment.start)
                * (segment.sourceEnd - segment.source) / (segment.end - segment.start));
            const retimeOffset = target - sourceStart(frame);
            if (frame < segment.sourceEnd && retimeOffset >= 0 && toOutput(frame, retimeOffset) === target) return { frame, retimeOffset };
        }
        let low = segment.source;
        let high = segment.sourceEnd;
        while (low + 1 < high) {
            const middle = Math.floor((low + high) / 2);
            if (sourceStart(middle) <= target) low = middle;
            else high = middle;
        }
        return { frame: low, retimeOffset: target - sourceStart(low) };
    }

    const after = (frame) => afterHolds.get(frame) ?? toOutput(frame);
    return { segments, ranges, duration: outputFrame, toOutput, afterHolds: after, fromOutput };
}

// Editor events address decoded frames. Resolve addresses a constant-rate grid,
// even for a screen recording with irregular presentation timestamps.
function indexedPicturePlan(events, count, fps, starts) {
    if (!starts?.length) return picturePlan(events, count, fps);
    if (events.some(({ frame }) => frame >= starts.length)) return { error: 'timeline-event-outside-source' };
    const error = validateRetimeSequence(events, starts.length);
    if (error) return { error };
    const origin = starts[0];
    const nominal = (frame) => frame >= starts.length ? count
        : Math.min(count - 1, Math.round((starts[frame] - origin) * fps));
    const retimes = events.filter(isRetime);
    // Keep distinct retime boundaries distinct when irregular samples round to the same Resolve frame.
    const boundaries = [...new Set([
        ...(retimes.some(isCut) ? [0, starts.length] : []),
        ...retimes.flatMap((event) => [event.frame, retimeSourceEnd(event)]),
    ])].sort((a, b) => a - b);
    if (boundaries.length > count + Number(boundaries.at(-1) === starts.length)) {
        return { error: 'timeline-retime-grid' };
    }
    const cells = boundaries.map((frame, i) => {
        const remaining = boundaries.length - i - Number(boundaries.at(-1) === starts.length);
        return Math.min(count - remaining, nominal(frame));
    });
    for (let i = 1; i < cells.length; i++) cells[i] = Math.max(cells[i], cells[i - 1] + 1);
    const cutEdges = new Set(retimes.filter(isCut).flatMap((event) => [event.frame, retimeSourceEnd(event)]));
    function project(frame) {
        let low = 0;
        let high = boundaries.length;
        while (low < high) {
            const middle = Math.floor((low + high) / 2);
            if (boundaries[middle] < frame) low = middle + 1;
            else high = middle;
        }
        if (boundaries[low] === frame) return cells[low];
        const nextIsCut = cutEdges.has(boundaries[low]);
        return Math.max(cells[low - 1] ?? 0, Math.min((cells[low] ?? count) - Number(nextIsCut), nominal(frame)));
    }

    const freezes = new Map();
    const changes = retimes.map((event) => {
        const frame = project(event.frame);
        if (isFreeze(event)) {
            freezes.set(frame, event.frame);
            return { ...event, frame };
        }
        return { ...event, frame, durationFrames: project(retimeSourceEnd(event)) - frame };
    });
    const cutStarts = new Set(retimes.filter(isCut).map(({ frame }) => frame));
    const spliceFrames = new Map(retimes.filter(isCut).map(retimeSourceEnd)
        .filter((frame) => frame < starts.length && !cutStarts.has(frame)).map((frame) => [project(frame), frame]));
    const grid = picturePlan(changes, count, fps);
    if (grid.error) return grid;
    function toOutput(frame, offset = 0) {
        const cell = project(frame);
        const hold = freezes.get(cell);
        // A later source sample can round to the same grid cell as a hold.
        const start = hold !== undefined && frame > hold ? grid.toOutput(cell, Infinity) : grid.toOutput(cell);
        if (!offset || cell >= count) return start;
        const next = grid.toOutput(project(frame + 1));
        const limit = hold === frame ? Math.max(next, grid.toOutput(cell + 1)) : next;
        return start + Math.min(offset, Math.max(0, limit - start - 1));
    }
    function fromOutput(output) {
        const anchor = grid.fromOutput(output);
        const hold = freezes.get(anchor.frame);
        if (hold !== undefined) return { ...anchor, frame: hold };
        const splice = spliceFrames.get(anchor.frame);
        if (splice !== undefined) return { ...anchor, frame: splice };
        let low = 0;
        let high = starts.length;
        while (low + 1 < high) {
            const middle = Math.floor((low + high) / 2);
            if (project(middle) <= anchor.frame) low = middle;
            else high = middle;
        }
        // Keep sub-frame offsets when a single source sample spans multiple grid cells.
        return { frame: low, retimeOffset: Math.max(0, output - toOutput(low)) };
    }
    return { ...grid, toOutput, afterHolds: (frame) => grid.afterHolds(project(frame)), fromOutput };
}

module.exports = { normalFrameRate, picturePlan, indexedPicturePlan };
