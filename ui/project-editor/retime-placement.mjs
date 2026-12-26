import { firstFrame, nearestFrameBetween } from './source-time.mjs';
import retimeEvent from '../../src/retime-event.cjs';

const { isRetime, isCut, isFreeze, compareRetimes, retimeSourceEnd, retimeSourceLimits, freezeLimits } = retimeEvent;

function holdOrder(event, frame, previous, next) {
    const left = isFreeze(previous) && previous.frame === frame ? previous.holdOrder ?? 0 : -Infinity;
    const right = isFreeze(next) && next.frame === frame ? next.holdOrder ?? 0 : Infinity;
    const current = event.holdOrder ?? 0;
    if (left < current && current < right) return current;
    if (!Number.isFinite(left)) return right - 1;
    if (!Number.isFinite(right)) return left + 1;
    return left + (right - left) / 2;
}

export function createRetimePlacement(clock, events, event) {
    if (!clock || clock.retimeError) return [];
    const others = events.filter((other) => other.id !== event.id && isRetime(other) && isCut(other) === isCut(event)).sort(compareRetimes);
    const length = retimeSourceEnd(event) - event.frame;
    const gaps = [];
    for (let i = 0; i <= others.length; i++) {
        const previous = others[i - 1];
        const next = others[i];
        let first = previous ? retimeSourceEnd(previous) : 0;
        let last = Math.min(clock.count - Math.max(1, length), (next?.frame ?? clock.count) - length);
        if (first > last) continue;
        const start = (frame) => {
            if (next?.frame === frame && !length) return clock.eventPosition(next);
            if (isFreeze(previous) && previous.frame === frame) return clock.eventEnd(previous);
            return clock.boundary(frame);
        };
        if (isCut(event)) {
            gaps.push({ first, last, start, end: (frame) => clock.boundary(frame + length), previous, next });
            continue;
        }
        first = firstFrame(first, last, (frame) => start(frame) >= 0);
        const endAt = length ? (frame) => clock.boundary(frame + length) : start;
        last = firstFrame(first, last, (frame) => length ? endAt(frame) > clock.duration : start(frame) >= clock.duration) - 1;
        if (first > last) continue;
        const end = length ? (frame) => {
            const at = start(frame);
            const outputFrames = Math.round((endAt(frame) - at) * clock.fps * 100 / event.speed);
            return at + Math.max(1, outputFrames) / clock.fps;
        } : (frame) => start(frame) + Math.max(1, Math.round(event.durationMs * clock.fps / 1000)) / clock.fps;
        gaps.push({ first, last, start, end, previous, next });
    }
    const clips = clock.picture?.clips;
    return clips ? gaps.flatMap((gap) => clips.flatMap(({ source, sourceEnd }) => {
        const first = Math.max(gap.first, source);
        const last = Math.min(gap.last, sourceEnd - Math.max(1, length));
        return first <= last ? [{ ...gap, first, last }] : [];
    })) : gaps;
}

export function placeRetime(gaps, time, event, previousGap, hysteresis = 0, edge = 'start') {
    let best;
    let distance = Infinity;
    for (const gap of gaps) {
        const frame = nearestFrameBetween(gap.first, gap.last, time, gap[edge]);
        const score = Math.abs(gap[edge](frame) - time) - (gap === previousGap ? hysteresis : 0);
        if (score >= distance) continue;
        distance = score;
        const order = isFreeze(event) ? holdOrder(event, frame, gap.previous, gap.next) : event.holdOrder;
        best = { gap, edit: { frame, holdOrder: order || undefined } };
    }
    return best;
}

export function trimRetime(clock, base, events, event, edge, time, snapToSeconds) {
    const start = clock.eventPosition(event);
    const end = clock.eventEnd(event);
    const seconds = (value) => snapToSeconds ? Math.max(1, Math.round(value)) : value;
    if (isFreeze(event)) {
        const frames = Math.round(seconds(time - start) * clock.fps);
        const length = Math.round(frames * 1000 / clock.fps);
        return { durationMs: Math.max(freezeLimits.min, Math.min(freezeLimits.max, length)) };
    }
    const clip = clock.picture?.byFrame?.(event.frame);
    const limits = retimeSourceLimits(event, events, clip?.sourceEnd ?? clock.count, clip?.source);
    const sourceEnd = retimeSourceEnd(event);
    if (edge === 'start') {
        const target = end - seconds(end - time);
        const first = firstFrame(limits.first, event.frame, (frame) => base.afterHolds(frame) >= 0);
        const frame = nearestFrameBetween(Math.min(first, event.frame), sourceEnd - 1, target, base.afterHolds);
        return { frame, durationFrames: sourceEnd - frame };
    }
    const sourceTarget = base.afterHolds(event.frame) + seconds(time - start) * event.speed / 100;
    const first = event.frame + 1;
    const max = firstFrame(sourceEnd, event.frame + limits.maxDuration, (frame) => base.boundary(frame) > base.duration) - 1;
    const frame = nearestFrameBetween(first, Math.max(sourceEnd, max), sourceTarget, base.boundary);
    return { durationFrames: frame - event.frame };
}
