import retime from '../../src/retime-event.cjs';
import projectEvents from '../../src/project-event.cjs';
import { firstFrame, voiceoverEndTime } from './source-time.mjs';
import { draftVoiceoverWidth } from './event-layout.mjs';

const { hasSourceRange } = projectEvents;
const capturePixels = 8;
const releasePixels = 13;

// A draft occupies display time only, even across an expanded cut.
export function draftVoiceoverSpan(event, durations, pixelsPerSecond) {
    return event.type === 'voiceover' && !(durations.get(event.id) > 0) && pixelsPerSecond > 0
        ? draftVoiceoverWidth / pixelsPerSecond : 0;
}

export function draftVoiceoverEndAnchor(clock, target, span) {
    if (target < span) return null;
    const anchor = clock.nearestAnchor(target - span);
    const end = clock.position(anchor.frame, anchor.retimeOffset) + span;
    return Math.abs(end - target) <= .51 / clock.fps ? anchor : null;
}

export function sourceSnapPoints(clock, markers, events, voiceoverDurations, pixelsPerSecond) {
    if (!clock) return [];
    const points = markers.filter(({ frame }) => frame < clock.count).map(({ id, frame }) => ({ time: clock.position(frame), itemId: id }));
    for (const event of events) {
        if (event.frame >= clock.count) continue;
        const start = clock.eventPosition?.(event) ?? clock.position(event.frame);
        const voiceDuration = event.type === 'voiceover' ? voiceoverDurations.get(event.id) : 0;
        points.push(voiceDuration > 0 ? { time: start, itemId: event.id, voiceEdge: 'start' } : { time: start, itemId: event.id });
        if (voiceDuration > 0) {
            const end = voiceoverEndTime(clock, event, start, voiceDuration);
            if (end <= clock.duration) points.push({ time: end, itemId: event.id, voiceEdge: 'end' });
        } else if (event.type === 'voiceover') {
            const span = draftVoiceoverSpan(event, voiceoverDurations, pixelsPerSecond);
            if (span) points.push({ time: Math.min(clock.duration, start + span), itemId: event.id, visualOnly: true });
        } else if ((event.type === 'zoom' && clock.picture) || (hasSourceRange(event) && event.frame + event.durationFrames <= clock.count)
            || (retime.isFreeze(event) && clock.picture)) {
            points.push({ time: clock.eventEnd?.(event) ?? clock.boundary(event.frame + event.durationFrames), itemId: event.id });
        }
    }
    return points.sort((left, right) => left.time - right.time);
}

export function snapPointsWithPlayhead(points, clock, playhead) {
    if (!playhead || playhead.frame < 0 || playhead.frame >= clock.count) return points;
    const time = clock.position(playhead.frame, playhead.retimeOffset);
    if (!Number.isFinite(time) || time < 0 || time >= clock.duration) return points;
    const point = { time, playhead: true };
    const index = points.findIndex((other) => other.time > time);
    return index < 0 ? [...points, point] : [...points.slice(0, index), point, ...points.slice(index)];
}

// A recording can end between frames. Search in playback time so an expanded
// cut never counts towards its duration. Keep exact joins stable despite float noise.
export function voiceoverJoinAnchor(clock, edge, target, duration) {
    const playback = clock.playback ?? clock;
    const time = clock.outputTime?.(target) ?? target;
    const after = edge === 'start';
    const start = after ? time : time - duration;
    const epsilon = 1e-8;
    const { picture, fps, count, position } = playback;
    if (picture) {
        const index = after ? Math.ceil((start - epsilon) * fps) : Math.floor((start + epsilon) * fps);
        return index < 0 || index >= picture.duration ? null : picture.fromOutput(index);
    }
    const frame = after
        ? firstFrame(0, count - 1, (i) => position(i) >= start - epsilon)
        : firstFrame(0, count - 1, (i) => position(i) > start + epsilon) - 1;
    return frame < 0 || frame >= count ? null : { frame, retimeOffset: 0 };
}

export function nearestBoundary(clock, time) {
    const frame = clock.nearestFrame(time);
    return Math.abs(clock.boundary(clock.count) - time) < Math.abs(clock.position(frame) - time) ? clock.count : frame;
}

export function pickSnap(points, anchors, pixelsPerSecond, previous, itemId, resolve, movingVoice = false) {
    if (!(pixelsPerSecond > 0)) return null;
    if (previous) {
        const anchor = anchors.find(({ edge }) => edge === previous.edge);
        const point = previous.point.playhead ? points.find((entry) => entry.playhead) : previous.point;
        if (anchor && point && Math.abs(anchor.time - point.time) * pixelsPerSecond <= releasePixels) {
            const value = resolve(anchor.edge, point.time, point);
            if (value) return { ...previous, time: point.time, point, value };
        }
    }
    let best = null;
    let bestDistance = capturePixels / pixelsPerSecond;
    for (const anchor of anchors) {
        for (const point of points) {
            const delta = point.time - anchor.time;
            if (delta > bestDistance) break;
            if (Math.abs(delta) > bestDistance || (itemId && point.itemId === itemId)) continue;
            // A coincident playhead or marker must not undo the directional rounding.
            if (movingVoice && best?.time === point.time && best.edge === anchor.edge
                && best.point.voiceEdge && best.point.voiceEdge !== anchor.edge) continue;
            const value = resolve(anchor.edge, point.time, point);
            if (!value) continue;
            bestDistance = Math.abs(delta);
            best = { time: point.time, edge: anchor.edge, point, value };
        }
    }
    return best;
}
