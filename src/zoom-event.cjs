const { isEventId } = require('./click-event.cjs');

const zoomType = 'zoom';
const zoomEasing = 'ease-in-out';
const minZoomScale = 100;
const maxGestureScale = 1600;

function isZoom(event) {
    return event?.type === zoomType;
}

function isLegacyZoom(event) {
    return event?.type === 'zoom-in' || event?.type === 'zoom-out';
}

function readZoomEvent(event) {
    if ((!isZoom(event) && !isLegacyZoom(event)) || !isEventId(event.id) || event.easing !== zoomEasing) return null;
    const { id, frame, point, scale, durationFrames } = event;
    if (![frame, point?.x, point?.y, scale, durationFrames].every(Number.isSafeInteger)
        || frame < 0 || point.x < 0 || point.y < 0 || scale < minZoomScale || durationFrames < 1
        || !Number.isSafeInteger(frame + durationFrames)) return null;
    return { id, type: zoomType, frame, point: { x: point.x, y: point.y }, scale, durationFrames, easing: zoomEasing };
}

function upgradeStoredZoom(event) {
    if (!isLegacyZoom(event) || !readZoomEvent(event)) return event;
    const { zoomInId, ...fields } = event;
    return { ...fields, type: zoomType };
}

function sameZoomEvent(left, right) {
    return left.id === right.id && left.frame === right.frame && left.scale === right.scale
        && left.durationFrames === right.durationFrames
        && left.point.x === right.point.x && left.point.y === right.point.y;
}

function sortedZooms(events) {
    return events.filter(isZoom).sort((left, right) => left.frame - right.frame || left.id.localeCompare(right.id));
}

function zoomNeighbourhood(event, events) {
    const zooms = sortedZooms(events);
    const index = zooms.findIndex((other) => other.id === event.id);
    return { previous: zooms[index - 1], following: index >= 0 ? zooms[index + 1] : undefined };
}

function zoomLimits(event, events, count = Infinity) {
    const { previous, following } = zoomNeighbourhood(event, events);
    const end = Math.min(following?.frame ?? Infinity, count);
    return {
        first: previous ? previous.frame + previous.durationFrames : 0,
        last: end - event.durationFrames,
        maxDuration: end - event.frame,
        from: previous?.scale ?? minZoomScale,
    };
}

function validateZoomSequence(events, picture) {
    let previous;
    const zooms = picture ? outputZooms(events, picture) : sortedZooms(events).map((event) => ({
        start: event.frame, end: event.frame + event.durationFrames,
    }));
    for (const zoom of zooms) {
        if (previous && previous.end > zoom.start) return 'zoom-overlap';
        previous = zoom;
    }
}

function zoomOutputRange(event, picture) {
    const start = picture.toOutput(event.frame, event.retimeOffset);
    return { start, end: start + event.durationFrames };
}

function outputZooms(events, picture) {
    return events.filter(isZoom).map((event) => ({ event, ...zoomOutputRange(event, picture) }))
        .sort((left, right) => left.start - right.start || left.event.id.localeCompare(right.event.id));
}

function zoomOutputLimits(event, events, picture) {
    const start = picture.toOutput(event.frame, event.retimeOffset);
    const zooms = outputZooms(events, picture);
    const index = zooms.findIndex((zoom) => zoom.event.id === event.id);
    const next = index >= 0 ? index + 1 : zooms.findIndex((zoom) => zoom.start >= start);
    const previous = zooms[(index >= 0 ? index : next < 0 ? zooms.length : next) - 1];
    return { start, first: previous?.end ?? 0, end: zooms[next]?.start ?? picture.duration,
        previous: previous?.event };
}

function zoomInsertion(frame, events, count) {
    const zooms = sortedZooms(events);
    const index = zooms.findIndex((event) => event.frame >= frame);
    const previous = index < 0 ? zooms.at(-1) : zooms[index - 1];
    const following = index < 0 ? undefined : zooms[index];
    const available = Math.min(count, following?.frame ?? Infinity) - frame;
    if (available < 1 || (previous && frame < previous.frame + previous.durationFrames)) return { error: 'zoom-overlap' };
    return { previous, available };
}

module.exports = {
    zoomType, zoomEasing, minZoomScale, maxGestureScale, isZoom, isLegacyZoom, readZoomEvent, upgradeStoredZoom,
    sameZoomEvent, zoomLimits, validateZoomSequence, zoomInsertion, zoomOutputRange, zoomOutputLimits, outputZooms,
};
