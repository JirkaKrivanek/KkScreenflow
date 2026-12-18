const { isEventId } = require('./click-event.cjs');

const retimeType = 'retime';
const freezeLimits = { min: 1, max: 3_600_000, initial: 1_000 };
const clipSpeed = { min: 1, max: 1600, initial: 100 };

function retimeMode(event) {
    return event?.type === retimeType ? event.mode
        : event?.type === 'freeze' || event?.type === 'slowdown' ? event.type : undefined;
}

const isRetime = (event) => Boolean(retimeMode(event));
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
    if (mode !== 'freeze' && mode !== 'slowdown') return null;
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
    let end = 0;
    for (const event of events.filter(isRetime).sort(compareRetimes)) {
        const last = retimeSourceEnd(event);
        if (event.frame >= count || last > count) return 'timeline-event-outside-source';
        if (event.frame < end) return 'timeline-retime-overlap';
        end = last;
    }
}

function retimeNeighbors(event, events) {
    const neighbors = events.filter((other) => other.id !== event.id && isRetime(other)).sort(compareRetimes);
    const index = neighbors.findIndex((other) => compareRetimes(event, other) < 0);
    return index === -1 ? { previous: neighbors.at(-1) } : { previous: neighbors[index - 1], next: neighbors[index] };
}

function retimeSourceLimits(event, events, count = Infinity) {
    const { previous, next } = retimeNeighbors(event, events);
    const end = next?.frame ?? count;
    const length = retimeSourceEnd(event) - event.frame;
    return {
        first: previous ? retimeSourceEnd(previous) : 0,
        last: Math.min(count - Math.max(1, length), end - length),
        maxDuration: end - event.frame,
    };
}

module.exports = {
    retimeType, freezeLimits, clipSpeed, retimeMode, isRetime, isFreeze, isSpeedChange,
    retimeSourceEnd, compareRetimes, readRetimeEvent, sameRetimeEvent, validateRetimeSequence, retimeSourceLimits,
};
