import sequence from '../../src/clip-sequence.cjs';
import eventsModel from '../../src/project-event.cjs';
import retime from '../../src/retime.cjs';
import retimeEvents from '../../src/retime-event.cjs';
import zoomEvents from '../../src/zoom-event.cjs';
import { sourceClock } from './source-time.mjs';
import { rasterSize } from './event-layout.mjs';

const { originalClip } = eventsModel;
const { isRetime, retimeSourceEnd } = retimeEvents;
const { isZoom, usesOutputZooms } = zoomEvents;

export function sequenceSources(clips, mediaById) {
    let frame = 0;
    let time = 0;
    const sources = [];
    for (const clip of clips) {
        const resource = mediaById.get(clip.id);
        const media = resource?.media;
        if (!media || !media.frames || !media.fps) return null;
        const index = resource.index;
        const duration = index?.starts?.length
            ? Math.max(index.end || 0, index.starts.at(-1) + 1e-6) : media.frames / media.fps;
        const clock = sourceClock(media, index, duration);
        if (!clock) return null;
        sources.push({ ...clip, media, clock, raster: rasterSize(clip.resolution, {}), source: frame, time,
            count: clock.count, fps: retime.normalFrameRate(media.fps) });
        frame += clock.count;
        time += clock.duration;
    }
    if (!sources.length) return null;
    const count = frame;
    const duration = time;
    const fps = sources[0].fps;
    const clampFrame = (target) => Math.max(0, Math.min(count - 1, target));
    const byFrame = (target) => sources.find((source) => target < source.source + source.count) ?? sources.at(-1);
    const byTime = (target) => sources.find((source) => target < source.time + source.clock.duration) ?? sources.at(-1);
    const locally = (target, method) => {
        const clip = byFrame(clampFrame(target));
        return clip.clock[method](target - clip.source);
    };
    const at = (target, method) => {
        const clip = byTime(target);
        return clip.source + clip.clock[method](target - clip.time);
    };
    const position = (target) => byFrame(clampFrame(target)).time + locally(target, 'position');
    return { clips: sources, count, duration, fps, clampFrame, byFrame, position,
        indexed: sources.every(({ clock }) => clock.indexed), boundary: (target) => target >= count ? duration : position(target),
        frameAt: (target) => at(target, 'frameAt'), nearestFrame: (target) => at(target, 'nearestFrame'),
        mediaTime: (target) => locally(target, 'mediaTime'), seekTime: (target) => locally(target, 'seekTime'),
    };
}

function nativePicture(clip, items) {
    return retime.indexedPicturePlan(items, clip.clock.gridCount, clip.fps, clip.clock.starts);
}

export function sequenceTiming(source, storedEvents, storedMarkers) {
    if (!source) return null;
    const entries = source.clips.map((clip) => {
        const events = storedEvents.filter((item) => (item.clipKey ?? originalClip) === clip.clipKey);
        return { ...clip, events, picture: nativePicture(clip, events) };
    });
    const unreliable = entries.find(({ picture }) => picture.error);
    if (unreliable) return { error: unreliable.picture.error };
    const picture = sequence.clipSequence(entries, source.fps);
    const events = picture.clips.flatMap((clip) => clip.events.map((event) => {
        const item = picture.toTimeline(event, clip);
        if (!isZoom(event)) return item;
        const start = clip.picture.toOutput(event.frame, event.retimeOffset);
        const end = usesOutputZooms(clip.events) ? start + event.durationFrames
            : clip.picture.toOutput(event.frame + event.durationFrames);
        return { ...item, outputDuration: true, durationFrames: Math.max(1, clip.mapOutput(end) - clip.mapOutput(start)) };
    }));
    const markers = storedMarkers.map((marker) => {
        const clip = picture.byKey.get(marker.clipKey ?? originalClip);
        return clip && picture.toTimeline(marker, clip);
    }).filter(Boolean).sort((a, b) => a.frame - b.frame);
    return { picture, events, markers };
}

export function sequencePlayback(source, picture) {
    const { fps } = source;
    const duration = picture.duration / fps;
    const position = (frame, offset) => picture.toOutput(frame, offset) / fps;
    const anchorAt = (time) => picture.fromOutput(Math.floor(time * fps + 1e-8));
    const nearestAnchor = (time) => picture.fromOutput(Math.round(time * fps));
    const start = (event) => picture.ranges.get(event.id)?.start ?? picture.toOutput(event.frame, event.retimeOffset);
    return { ...source, picture, retimed: true, duration, position, anchorAt, nearestAnchor,
        frameAt: (time) => anchorAt(time).frame, nearestFrame: (time) => nearestAnchor(time).frame,
        boundary: position, afterHolds: (frame) => picture.afterHolds(frame) / fps,
        eventPosition: (event) => start(event) / fps,
        eventEnd: (event) => (isZoom(event) ? start(event) + event.durationFrames
            : picture.ranges.get(event.id)?.end ?? picture.toOutput(event.frame + event.durationFrames)) / fps,
    };
}

export function storeSequenceItem(item, picture, fps, previous, displayed) {
    if (!item) return null;
    const clip = picture?.byFrame(item.frame);
    if (!clip || item.frame < 0 || (isRetime(item) && retimeSourceEnd(item) > clip.sourceEnd)) return null;
    const sameStart = displayed?.frame === item.frame && displayed.retimeOffset === item.retimeOffset;
    const local = { ...item, clipKey: clip.clipKey, frame: item.frame - clip.source };
    const nativeStart = clip.picture.toOutput(local.frame);
    const start = picture.toOutput(item.frame, item.retimeOffset);
    const offset = sameStart ? previous?.retimeOffset : Math.round((start - picture.toOutput(item.frame)) * clip.fps / fps);
    delete local.retimeOffset;
    if (offset > 0) local.retimeOffset = clip.picture.toOutput(local.frame, offset) - nativeStart || undefined;
    if (isZoom(item)) {
        if (start + item.durationFrames > clip.end) return null;
        if (sameStart && displayed.durationFrames === item.durationFrames) {
            local.durationFrames = previous.durationFrames;
            local.outputDuration = previous.outputDuration;
        } else {
            local.durationFrames = Math.max(1, Math.round(item.durationFrames * clip.fps / fps));
            local.outputDuration = true;
        }
    }
    if (item.point && previous && (previous.clipKey ?? originalClip) !== clip.clipKey) {
        const origin = picture.byKey.get(previous.clipKey ?? originalClip)?.raster;
        if (origin && clip.raster) {
            const point = (axis, dimension) => Math.min(clip.raster[dimension] - 1,
                Math.floor((item.point[axis] + .5) * clip.raster[dimension] / origin[dimension]));
            local.point = { x: point('x', 'width'), y: point('y', 'height') };
        }
    }
    delete local.clipKey;
    if (clip.clipKey !== originalClip) local.clipKey = clip.clipKey;
    return local;
}

export function sequenceRetimePicture(source, items) {
    const entries = source.clips.map((clip) => {
        const retimes = items.filter((event) => event.frame >= clip.source && event.frame < clip.source + clip.count)
            .map((event) => ({ ...event, frame: event.frame - clip.source }));
        return { ...clip, picture: nativePicture(clip, retimes) };
    });
    if (entries.some(({ picture }) => picture.error)) return null;
    return sequence.clipSequence(entries, source.fps);
}
