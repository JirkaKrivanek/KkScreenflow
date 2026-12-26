const { isEventId } = require('./click-event.cjs');

const retimeType = 'retime';
const freezeLimits = { min: 1, max: 3_600_000, initial: 1_000 };
const clipSpeed = { min: 1, max: 1600, initial: 100 };

function retimeMode(event) {
    return event?.type === retimeType ? event.mode
        : event?.type === 'freeze' || event?.type === 'slowdown' ? event.type : undefined;
}

const isRetime = (event) => Boolean(retimeMode(event));
const isCut = (event) => retimeMode(event) === 'cut';
const isFreeze = (event) => retimeMode(event) === 'freeze';
const isSpeedChange = (event) => retimeMode(event) === 'slowdown';
const retimeSourceEnd = (event) => isFreeze(event) ? event.frame : event.frame + event.durationFrames;
const compareRetimes = (a, b) => a.frame - b.frame || Number(isFreeze(b)) - Number(isFreeze(a))
    || (a.holdOrder ?? 0) - (b.holdOrder ?? 0);

function inRange(value, { min, max }) {
    return Number.isSafeInteger(value) && value >= min && value <= max;
}

function readRetimeEvent(value) {
    const mode = retimeMode(value);
    if (mode !== 'freeze' && mode !== 'slowdown' && mode !== 'cut') return null;
    const { id, frame } = value;
    const legacy = value.type !== retimeType;
    const durationMs = legacy && mode === 'slowdown' ? freezeLimits.initial : value.durationMs;
    const durationFrames = legacy && mode === 'freeze' ? 1 : value.durationFrames;
    const speed = legacy && mode === 'freeze' ? clipSpeed.initial : value.speed;
    const holdOrder = value.holdOrder ?? 0;
    if (!isEventId(id) || !Number.isSafeInteger(frame) || frame < 0
        || !inRange(durationMs, freezeLimits) || !inRange(speed, clipSpeed)
        || !Number.isSafeInteger(durationFrames) || durationFrames < 1
        || !Number.isSafeInteger(frame + durationFrames) || !Number.isFinite(holdOrder)) return null;
    return { id, type: retimeType, mode, frame, durationMs, durationFrames, speed, ...(holdOrder ? { holdOrder } : {}) };
}

function sameRetimeEvent(a, b) {
    return a.id === b.id && a.mode === b.mode && a.frame === b.frame && a.durationMs === b.durationMs
        && a.durationFrames === b.durationFrames && a.speed === b.speed && (a.holdOrder ?? 0) === (b.holdOrder ?? 0);
}

function validateRetimeSequence(events, count = Infinity) {
    for (const group of [events.filter(isCut), events.filter((event) => isRetime(event) && !isCut(event))]) {
        let end = 0;
        for (const event of group.sort(compareRetimes)) {
            const last = retimeSourceEnd(event);
            if (event.frame >= count || last > count) return 'timeline-event-outside-source';
            if (event.frame < end) return isCut(event) ? 'timeline-cut-overlap' : 'timeline-retime-overlap';
            end = last;
        }
    }
    if (events.filter(isCut).reduce((total, event) => total + event.durationFrames, 0) >= count) {
        return 'timeline-cut-empty';
    }
}

function retimeNeighbors(event, events) {
    const neighbors = events.filter((other) => other.id !== event.id && isRetime(other) && isCut(other) === isCut(event)).sort(compareRetimes);
    const index = neighbors.findIndex((other) => compareRetimes(event, other) < 0);
    return index === -1 ? { previous: neighbors.at(-1) } : { previous: neighbors[index - 1], next: neighbors[index] };
}

function retimeSourceLimits(event, events, count = Infinity, start) {
    const local = start === undefined ? events : events.filter(({ frame }) => frame >= start && frame < count);
    start ??= 0;
    const { previous, next } = retimeNeighbors(event, local);
    const first = previous ? retimeSourceEnd(previous) : start;
    const end = next?.frame ?? count;
    const length = retimeSourceEnd(event) - event.frame;
    const cutCapacity = isCut(event) ? count - start - 1 - local.filter((other) => other.id !== event.id && isCut(other))
        .reduce((length, cut) => length + cut.durationFrames, 0) : Infinity;
    return {
        first,
        last: Math.min(count - Math.max(1, length), end - length),
        maxDuration: Math.min(end - event.frame, cutCapacity),
        ...(isCut(event) ? { earliestStart: Math.max(first, retimeSourceEnd(event) - cutCapacity) } : {}),
    };
}

module.exports = {
    retimeType, freezeLimits, clipSpeed, retimeMode, isRetime, isCut, isFreeze, isSpeedChange,
    retimeSourceEnd, compareRetimes, readRetimeEvent, sameRetimeEvent, validateRetimeSequence, retimeSourceLimits,
};
