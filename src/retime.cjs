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
    let speed = 100;
    let exactOutput = 0;
    const segments = [];
    const holds = new Map();
    const ranges = new Map();
    for (const [frame, boundary] of [...boundaries].sort(([a], [b]) => a - b)) {
        if (frame > sourceFrame) {
            exactOutput += (frame - sourceFrame) * 100 / speed;
            const end = Math.round(exactOutput);
            segments.push({ source: sourceFrame, sourceEnd: frame, start: outputFrame, end, speed });
            outputFrame = end;
            sourceFrame = frame;
        }
        if (boundary.normal) speed = 100;
        if (boundary.speed !== undefined) {
            if (speed !== 100) return { error: 'timeline-overlapping-slowdowns' };
            speed = boundary.speed;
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
        return segment.start + Math.round((frame - segment.source) * (segment.end - segment.start) / (segment.sourceEnd - segment.source));
    }

    function toOutput(frame, offset = 0) {
        if (frame >= count) return outputFrame;
        const start = sourceStart(frame);
        return offset > 0 ? Math.min(start + offset, sourceStart(frame + 1) - 1) : start;
    }

    function fromOutput(output) {
        const target = Math.max(0, Math.min(outputFrame - 1, output));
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

module.exports = { normalFrameRate, picturePlan };
