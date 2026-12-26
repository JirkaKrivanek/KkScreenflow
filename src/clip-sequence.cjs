// The editor uses consecutive decoded-frame indices for navigation.
// Each Resolve segment retains its media-local frame indices.
function clipSequence(entries, fps) {
    let count = 0;
    let duration = 0;
    const segments = [];
    const ranges = new Map();
    const clips = entries.map((entry) => {
        const { picture, clipKey } = entry;
        const source = count;
        const start = duration;
        const localSegments = picture.segments.map((segment) => {
            const end = Math.max(duration + 1, start + Math.round(segment.end * fps / entry.fps));
            const global = { ...segment, start: duration, end, clipKey };
            const pair = { native: segment, global };
            segments.push(global);
            duration = end;
            return pair;
        });
        const end = duration;
        count += entry.count;

        function mapOutput(output) {
            if (output >= picture.duration) return end + Math.round((output - picture.duration) * fps / entry.fps);
            const { native, global } = localSegments.find(({ native }) => output < native.end);
            const position = global.start + Math.round((output - native.start) * (global.end - global.start) / (native.end - native.start));
            return Math.min(global.end - 1, position);
        }

        for (const [id, range] of picture.ranges) {
            ranges.set(id, { start: mapOutput(range.start), end: mapOutput(range.end) });
        }
        return { ...entry, source, sourceEnd: count, start, end, mapOutput, localSegments };
    });

    const byFrame = (frame) => clips.find((clip) => frame < clip.sourceEnd);
    const byKey = new Map(clips.map((clip) => [clip.clipKey, clip]));

    function toOutput(frame, offset = 0) {
        const clip = byFrame(frame);
        if (!clip) return duration;
        const local = frame - clip.source;
        const start = clip.mapOutput(clip.picture.toOutput(local));
        return Math.max(start, Math.min(start + offset, toBoundary(clip, local + 1) - 1));
    }

    function toBoundary(clip, local) {
        return clip.mapOutput(clip.picture.toOutput(local));
    }

    function fromOutput(output) {
        const target = Math.max(0, Math.min(duration - 1, output));
        const clip = clips.find(({ end }) => target < end);
        const { native, global } = clip.localSegments.find(({ global }) => target < global.end);
        const nativeOutput = native.start + Math.floor((target - global.start) * (native.end - native.start)
            / (global.end - global.start));
        const anchor = clip.picture.fromOutput(nativeOutput);
        let frame = clip.source + anchor.frame;
        while (frame > clip.source && toOutput(frame) > target) frame--;
        while (frame + 1 < clip.sourceEnd && toOutput(frame + 1) <= target) frame++;
        return { frame, retimeOffset: Math.max(0, target - toOutput(frame)) };
    }

    function afterHolds(frame) {
        const clip = byFrame(frame);
        return clip ? clip.mapOutput(clip.picture.afterHolds(frame - clip.source)) : duration;
    }

    function toTimeline(item, clip) {
        const frame = clip.source + item.frame;
        const retimeOffset = item.retimeOffset
            ? clip.mapOutput(clip.picture.toOutput(item.frame, item.retimeOffset)) - toOutput(frame) : 0;
        return { ...item, clipKey: clip.clipKey, frame, ...(retimeOffset || item.retimeOffset ? { retimeOffset } : {}) };
    }

    return { clips, byFrame, byKey, count, duration, segments, ranges, toOutput, fromOutput, afterHolds, toTimeline };
}

module.exports = { clipSequence };
