const { isEventId } = require('./click-event.cjs');
const { originalClip, isClipKey } = require('./project-event.cjs');

const markerNoteLimit = 200;
const validFrame = (frame) => Number.isSafeInteger(frame) && frame >= 0;

function makeMarker(id, frame) {
    return { id, frame, note: '', highlighted: false };
}

function readMarkers(value) {
    if (!Array.isArray(value)) return null;
    const markers = [];
    const ids = new Set();
    const frames = new Set();
    for (const entry of value) {
        const marker = validFrame(entry) ? makeMarker(`frame-${entry}`, entry) : entry;
        const clipKey = marker?.clipKey ?? originalClip;
        const position = `${clipKey}:${marker?.frame}`;
        if (!marker || !isClipKey(clipKey) || !validFrame(marker.frame)
            || !(isEventId(marker.id) || (typeof marker.id === 'string' && /^frame-\d{1,16}$/u.test(marker.id)))
            || typeof marker.note !== 'string' || marker.note.length > markerNoteLimit || /[\r\n]/u.test(marker.note)
            || typeof marker.highlighted !== 'boolean' || ids.has(marker.id) || frames.has(position)) return null;
        const { id, frame, note, highlighted } = marker;
        markers.push({ id, frame, note, highlighted, ...(clipKey === originalClip ? {} : { clipKey }) });
        ids.add(id);
        frames.add(position);
    }
    return markers.sort((left, right) => left.frame - right.frame);
}

function shiftedMarkerFrame(marker, frame, count, markers, direction = Math.sign(frame - marker.frame)) {
    const occupied = new Set(markers.filter(({ id }) => id !== marker.id).map((other) => other.frame));
    const requested = Math.min(count - 1, Math.max(0, frame));
    if (!occupied.has(requested)) return requested;
    for (const step of [direction, -direction]) {
        if (!step) break;
        let target = requested;
        while (target >= 0 && target < count && occupied.has(target)) target += step;
        if (target >= 0 && target < count) return target;
    }
    return marker.frame;
}

module.exports = { makeMarker, readMarkers, markerNoteLimit, shiftedMarkerFrame };
