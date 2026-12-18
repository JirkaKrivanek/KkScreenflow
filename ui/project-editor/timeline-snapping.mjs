import retime from '../../src/retime-event.cjs';
import projectEvents from '../../src/project-event.cjs';

const { hasSourceRange } = projectEvents;
const capturePixels = 8;
const releasePixels = 13;

export function sourceSnapPoints(clock, markers, events, voiceoverDurations) {
    if (!clock) return [];
    const points = markers.filter(({ frame }) => frame < clock.count).map(({ id, frame }) => ({ time: clock.position(frame), itemId: id }));
    for (const event of events) {
        if (event.frame >= clock.count) continue;
        const start = clock.eventPosition?.(event) ?? clock.position(event.frame);
        points.push({ time: start, itemId: event.id });
        const voiceDuration = event.type === 'voiceover' ? voiceoverDurations.get(event.id) : 0;
        if (voiceDuration && start + voiceDuration <= clock.duration) {
            points.push({ time: start + voiceDuration, itemId: event.id });
        } else if ((event.type === 'zoom' && clock.picture) || (hasSourceRange(event) && event.frame + event.durationFrames <= clock.count)
            || (retime.isFreeze(event) && clock.picture)) {
            points.push({ time: clock.eventEnd?.(event) ?? clock.boundary(event.frame + event.durationFrames), itemId: event.id });
        }
    }
    return points.sort((left, right) => left.time - right.time);
}

export function nearestBoundary(clock, time) {
    const frame = clock.nearestFrame(time);
    return Math.abs(clock.boundary(clock.count) - time) < Math.abs(clock.position(frame) - time) ? clock.count : frame;
}

export function pickSnap(points, anchors, pixelsPerSecond, previous, itemId, resolve) {
    if (!(pixelsPerSecond > 0)) return null;
    if (previous) {
        const anchor = anchors.find(({ edge }) => edge === previous.edge);
        if (anchor && Math.abs(anchor.time - previous.time) * pixelsPerSecond <= releasePixels) {
            const value = resolve(anchor.edge, previous.time);
            if (value) return { ...previous, value };
        }
    }
    let best = null;
    let bestDistance = capturePixels / pixelsPerSecond;
    for (const anchor of anchors) {
        for (const point of points) {
            const delta = point.time - anchor.time;
            if (delta > bestDistance) break;
            if (Math.abs(delta) > bestDistance || (itemId && point.itemId === itemId)) continue;
            const value = resolve(anchor.edge, point.time);
            if (!value) continue;
            bestDistance = Math.abs(delta);
            best = { time: point.time, edge: anchor.edge, value };
        }
    }
    return best;
}
