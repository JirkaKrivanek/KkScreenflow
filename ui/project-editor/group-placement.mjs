import projectEvents from '../../src/project-event.cjs';
import retimeEvents from '../../src/retime-event.cjs';
import zoomEvents from '../../src/zoom-event.cjs';
import { firstFrame } from './source-time.mjs';
import cutPlacement from '../../src/cut-placement.cjs';
import { createRetimePlacement, placeRetime } from './retime-placement.mjs';
import { nearestBoundary, voiceoverJoinAnchor } from './timeline-snapping.mjs';

const { hasSourceRange, sameEvent } = projectEvents;
const { isCut, isRetime, retimeSourceEnd } = retimeEvents;
const { isZoom, validateZoomSequence } = zoomEvents;
const epsilon = 1e-8;

export function eventTimeRange(clock, event, durations) {
    const start = clock.eventPosition(event);
    const voice = event.type === 'voiceover' ? durations.get(event.id) : 0;
    const end = voice > 0 ? start + voice
        : hasSourceRange(event) || isRetime(event) ? clock.eventEnd(event) : start;
    return { start, end };
}

function collisionRange({ start, end }) {
    // A point occupies its instant, including when it lands on the start of an interval.
    return { start, end: end > start ? end : start + 2 * epsilon };
}

function occupiedTimes(events, clock, durations) {
    const ranges = events.filter((event) => !isCut(event) && event.frame < clock.count)
        .map((event) => collisionRange(eventTimeRange(clock, event, durations)))
        .sort((a, b) => a.start - b.start);
    const merged = [];
    for (const range of ranges) {
        const last = merged.at(-1);
        if (last && last.end >= range.start) last.end = Math.max(last.end, range.end);
        else merged.push(range);
    }
    return merged;
}

function conflict(range, occupied) {
    const { start, end } = collisionRange(range);
    const index = firstFrame(0, occupied.length - 1, (i) => occupied[i].end > start + epsilon);
    const obstacle = occupied[index];
    return obstacle?.start < end - epsilon ? obstacle : null;
}

function fits(range, duration) {
    return range.start >= -epsilon && range.start < duration - epsilon && range.end <= duration + epsilon;
}

export function createGroupPlacement({ clock, allEvents, group, grabbed, durations, makeClock, validateRetime }) {
    const selected = new Set(group.map(({ id }) => id));
    const stationary = allEvents.filter(({ id }) => !selected.has(id));
    const ranges = new Map(group.map((event) => [event.id, eventTimeRange(clock, event, durations)]));
    const movingRetimes = group.filter(isRetime).sort((a, b) => ranges.get(a.id).start - ranges.get(b.id).start);
    const base = movingRetimes.length ? makeClock(stationary) : clock;
    if (!base || clock.retimeError || !(clock.fps > 0)) return null;

    const origin = ranges.get(grabbed.id).start;
    const originIndex = clock.picture ? Math.round(origin * clock.fps) : grabbed.frame;
    const timeAt = clock.picture ? (index) => index / clock.fps : clock.position;
    const indexAt = clock.picture ? (time) => Math.round(time * clock.fps) : clock.nearestFrame;
    const occupied = movingRetimes.length ? null : occupiedTimes(stationary, clock, durations);
    const last = clock.picture ? clock.picture.duration - Number(!isCut(grabbed)) : clock.count - 1;
    const earliest = Math.min(...Array.from(ranges.values(), ({ start }) => start));
    const first = firstFrame(0, last, (index) => earliest + timeAt(index) - origin >= -epsilon);
    if (first > last) return null;
    const failed = new Set();

    function zoomEndTarget(event, active, delta) {
        // On an indexed source, moving only the start can change the visible length.
        if (isZoom(event) && active.indexed && !active.picture && event.frame + event.durationFrames <= active.count) {
            return ranges.get(event.id).end + delta;
        }
    }

    function moveEvent(event, active, start, end) {
        const { frame, retimeOffset } = active.nearestAnchor(start);
        const next = { ...event, frame, retimeOffset: retimeOffset || undefined };
        if (end !== undefined) next.durationFrames = Math.max(1, nearestBoundary(active, end) - frame);
        return next;
    }

    function placedRange(event, active, end) {
        const range = eventTimeRange(active, event, durations);
        if (end > active.duration + epsilon
            || (isZoom(event) && !active.picture && event.frame + event.durationFrames > active.count)) range.end = Infinity;
        return range;
    }

    function rangeAt(event, index) {
        const delta = timeAt(index) - origin;
        const end = zoomEndTarget(event, clock, delta);
        const next = moveEvent(event, clock, ranges.get(event.id).start + delta, end);
        return placedRange(next, clock, end);
    }

    function fixedLimit(event, side, edge) {
        // With a fixed time map, moving starts and ends are monotonic even on a variable-frame-rate source.
        if (side < 0) {
            return firstFrame(first, last, (index) => collisionRange(rangeAt(event, index)).end > edge + epsilon) - 1;
        }
        return firstFrame(first, last, (index) => rangeAt(event, index).start >= edge - epsilon);
    }

    function draft(index, side = 0) {
        if (index < first || index > last || index === originIndex || failed.has(index)) return { next: index + side };
        const delta = timeAt(index) - origin;
        let active = base;
        let retimes = stationary;
        const moved = new Map();
        for (const event of movingRetimes) {
            const ideal = ranges.get(event.id).start + delta;
            const placement = placeRetime(createRetimePlacement(active, retimes, event), ideal, event);
            if (!placement) return { next: index + side };
            const next = { ...event, ...placement.edit };
            moved.set(event.id, next);
            retimes = [...retimes, next];
            active = makeClock(retimes);
            if (!active) return { next: index + side };
        }

        const blocked = occupied ?? occupiedTimes(stationary, active, durations);
        for (const event of group) {
            const ideal = ranges.get(event.id).start + delta;
            const end = zoomEndTarget(event, active, delta);
            const next = moved.get(event.id) ?? moveEvent(event, active, ideal, end);
            const range = placedRange(next, active, end);
            const obstacle = !isCut(next) && conflict(range, blocked);
            const clip = active.picture?.byFrame?.(next.frame);
            if (clip && ((isZoom(next) && active.picture.toOutput(next.frame, next.retimeOffset) + next.durationFrames > clip.end)
                || (isRetime(next) && retimeSourceEnd(next) > clip.sourceEnd))) return { next: index + side };
            const outside = (!isCut(next) && !fits(range, active.duration))
                || (isRetime(next) && retimeSourceEnd(next) > active.count);
            // A clamped anchor must never squeeze the group against an edge.
            const offTarget = ideal < -epsilon || (isCut(next) ? ideal > active.duration : ideal >= active.duration)
                || (active.picture && Math.abs(range.start - ideal) > 1 / active.fps + epsilon);
            if (obstacle || outside || offTarget) {
                if (!occupied || !side) return { next: index + side };
                let limit = index + side;
                if (ideal < -epsilon) limit = side < 0 ? first - 1 : first;
                else if (range.end > active.duration + epsilon || ideal >= active.duration) {
                    if (side > 0) return { next: last + 1 };
                    limit = firstFrame(first, index, (candidate) => rangeAt(event, candidate).end > active.duration + epsilon
                        || ranges.get(event.id).start + timeAt(candidate) - origin >= active.duration) - 1;
                } else if (obstacle) limit = fixedLimit(event, side, side < 0 ? obstacle.start : obstacle.end);
                return { next: side < 0 ? Math.min(index - 1, limit) : Math.max(index + 1, limit) };
            }
            moved.set(event.id, next);
        }

        const changes = group.filter((event) => !sameEvent(event, moved.get(event.id)))
            .map((expected) => ({ id: expected.id, expected, event: moved.get(expected.id) }));
        if (!changes.length) return { next: index + side };
        if (movingRetimes.length || changes.some(({ event }) => isZoom(event))) {
            const items = allEvents.map((event) => moved.get(event.id) ?? event);
            const cuts = items.filter(isCut);
            const covered = (event) => !isCut(event) && cutPlacement.cutAt(cuts, event.frame);
            if (changes.some(({ event }) => covered(event))
                || validateZoomSequence(items.filter((event) => !covered(event)), active.retimed ? active.picture : undefined)
                || (movingRetimes.length && validateRetime && !validateRetime(items, active, changes))) return { next: index + side };
        }
        return { value: { index, clock: active, moved, changes, item: moved.get(grabbed.id) } };
    }

    function exact(target, edge, voiceEdge) {
        const duration = grabbed.type === 'voiceover' && durations.get(grabbed.id);
        if (duration > 0 && voiceEdge && voiceEdge !== edge) {
            const anchor = voiceoverJoinAnchor(clock, edge, target, duration);
            if (!anchor) return null;
            const start = clock.position(anchor.frame, anchor.retimeOffset);
            const result = probe(indexAt(start)).value;
            return result && Math.abs(result.clock.eventPosition(result.item) - start) <= epsilon ? result : null;
        }
        const offset = edge === 'end' ? ranges.get(grabbed.id).end - origin : 0;
        const result = probe(indexAt(target - offset)).value;
        if (!result) return null;
        const range = eventTimeRange(result.clock, result.item, durations);
        return Math.abs(range[edge] - target) <= .51 / result.clock.fps + epsilon ? result : null;
    }

    function probe(index, side = 0) {
        const attempt = draft(index, side);
        if (movingRetimes.length && !attempt.value) failed.add(index);
        return attempt;
    }

    // Work outwards in time so a wide obstacle can be crossed without ever previewing an overlap.
    // The iterator lets the timeline continue the search on later animation frames for moving retimes.
    function* nearest(target, previous, hysteresis = 0) {
        const near = Math.max(first, Math.min(last, indexAt(target)));
        const starts = [near, near + 1];
        if (timeAt(near) > target) {
            starts[0] = near - 1;
            starts[1] = near;
        }
        const distance = (index) => index < first || index > last ? Infinity : Math.abs(timeAt(index) - target);
        const originDistance = Math.abs(origin - target);
        const previousDistance = previous ? distance(previous.index) - hysteresis : Infinity;
        const fallback = Math.min(previousDistance, originDistance);
        for (;;) {
            const direction = distance(starts[0]) <= distance(starts[1]) ? 0 : 1;
            const index = starts[direction];
            if (!Number.isFinite(distance(index)) || distance(index) > fallback) {
                return previousDistance <= originDistance ? previous : null;
            }
            const { value, next } = probe(index, direction === 0 ? -1 : 1);
            if (value) return value;
            starts[direction] = next;
            yield;
        }
    }

    return { origin, ranges, exact, nearest };
}
