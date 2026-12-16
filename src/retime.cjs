function normalFrameRate(reported) {
    const rate = [23.976, 29.97, 47.952, 59.94, 119.88].find((fps) => Math.abs(reported - fps) < .001);
    return rate ? Math.round(rate) * 1000 / 1001 : reported;
}

function picturePlan(events, count, fps) {
    const boundaries = new Map([[0, {}], [count, {}]]);
    const at = (frame) => {
        if (!boundaries.has(frame)) boundaries.set(frame, {});
        return boundaries.get(frame);
    };
    for (const event of events) {
        if (event.frame >= count || (event.type === 'slowdown' && event.frame + event.durationFrames > count)) {
            return { error: 'timeline-event-outside-source' };
        }
        if (event.type === 'freeze') {
            const boundary = at(event.frame);
            (boundary.holds ??= []).push(event);
        }
        if (event.type === 'slowdown') {
            const section = at(event.frame);
            if (section.speed !== undefined) return { error: 'timeline-overlapping-slowdowns' };
            section.speed = event.speed;
            at(event.frame + event.durationFrames).normal = true;
        }
    }
    let sourceFrame = 0;
    let outputFrame = 0;
    let activeSpeed;
    let exactOutput = 0;
    const segments = [];
    const holds = new Map();
    const ranges = new Map();
    for (const [frame, boundary] of [...boundaries].sort(([a], [b]) => a - b)) {
        if (frame > sourceFrame) {
            const speed = activeSpeed ?? 100;
            exactOutput += (frame - sourceFrame) * 100 / speed;
            // A nonempty source span must survive on the output grid, even next to a freeze.
            if (Math.round(exactOutput) <= outputFrame) exactOutput = outputFrame + 1;
            const end = Math.round(exactOutput);
            segments.push({ source: sourceFrame, sourceEnd: frame, start: outputFrame, end, speed });
            outputFrame = end;
            sourceFrame = frame;
        }
        if (boundary.normal) activeSpeed = undefined;
        if (boundary.speed !== undefined) {
            if (activeSpeed !== undefined) return { error: 'timeline-overlapping-slowdowns' };
            activeSpeed = boundary.speed;
        }
        if (boundary.holds?.length) {
            const start = outputFrame;
            holds.set(frame, start);
            for (const event of boundary.holds) {
                const length = Math.max(1, Math.round(event.durationMs * fps / 1000));
                ranges.set(event.id, { start: outputFrame, end: outputFrame + length });
                outputFrame += length;
                exactOutput += length;
            }
            segments.push({ source: frame, sourceEnd: frame + 1, start, end: outputFrame, speed: 0 });
        }
    }

    function sourceStart(frame) {
        if (holds.has(frame)) return holds.get(frame);
        if (frame >= count) return outputFrame;
        const segment = segments.find(({ source, sourceEnd, speed }) => speed && frame >= source && frame < sourceEnd);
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
        const segment = segments.find(({ start, end, speed }) => speed > 100 && start <= target && target < end);
        if (segment) {
            const frame = segment.source + Math.round((target - segment.start)
                * (segment.sourceEnd - segment.source) / (segment.end - segment.start));
            const retimeOffset = target - sourceStart(frame);
            if (retimeOffset >= 0 && toOutput(frame, retimeOffset) === target) return { frame, retimeOffset };
        }
        let low = 0;
        let high = count;
        while (low + 1 < high) {
            const middle = Math.floor((low + high) / 2);
            if (sourceStart(middle) <= target) low = middle;
            else high = middle;
        }
        return { frame: low, retimeOffset: target - sourceStart(low) };
    }

    for (const event of events) {
        if (event.type === 'slowdown') ranges.set(event.id, { start: toOutput(event.frame), end: toOutput(event.frame + event.durationFrames) });
    }
    return { segments, ranges, duration: outputFrame, toOutput, fromOutput };
}

// Editor events address decoded frames. Resolve addresses a constant-rate grid,
// even for a screen recording with irregular presentation timestamps.
function indexedPicturePlan(events, count, fps, starts) {
    if (!starts?.length) return picturePlan(events, count, fps);
    const origin = starts[0];
    const project = (frame) => frame >= starts.length ? count
        : Math.min(count - 1, Math.round((starts[frame] - origin) * fps));
    const freezes = new Map();
    const changes = [];
    for (const event of events) {
        if (event.frame >= starts.length) return { error: 'timeline-event-outside-source' };
        const frame = project(event.frame);
        if (event.type === 'freeze') {
            freezes.set(frame, event.frame);
            changes.push({ ...event, frame });
        } else if (event.type === 'slowdown') {
            const end = event.frame + event.durationFrames;
            if (end > starts.length) return { error: 'timeline-event-outside-source' };
            changes.push({ ...event, frame, durationFrames: Math.max(1, project(end) - frame) });
        }
    }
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
    return { ...grid, toOutput, fromOutput };
}

module.exports = { normalFrameRate, picturePlan, indexedPicturePlan };
