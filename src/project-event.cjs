const { readClickEvent, sameClickEvent, isEventId } = require('./click-event.cjs');
const { zoomType, isLegacyZoom, readZoomEvent, sameZoomEvent, zoomLimits, validateZoomSequence } = require('./zoom-event.cjs');
const { readNarrationEvent, sameNarrationEvent } = require('./narration-events.cjs');

const { retimeType, readRetimeEvent, sameRetimeEvent, isRetime, isCut, isSpeedChange, retimeSourceLimits } = require('./retime-event.cjs');

const narration = { read: readNarrationEvent, same: sameNarrationEvent };

const models = new Map([
    ['click', { read: readClickEvent, same: sameClickEvent }],
    [zoomType, { read: readZoomEvent, same: sameZoomEvent, sourceSpan: (event) => event.durationFrames, moveBounds: zoomLimits }],
    ['voiceover', narration],
    [retimeType, { read: readRetimeEvent, same: sameRetimeEvent, moveBounds: retimeSourceLimits }],
]);

const tracks = new Map([
    ['click', 'clicks'],
    [zoomType, 'zooms'],
    ['voiceover', 'voiceovers'],
    [retimeType, 'retimes'],
]);

const trackOrder = [...new Set(tracks.values())];
const originalClip = 'original';
const isClipKey = (key) => key === originalClip || isEventId(key);

function readEvent(value) {
    const type = isLegacyZoom(value) ? zoomType : isRetime(value) ? retimeType : value?.type;
    let event = models.get(type)?.read(value);
    if (event && value.clipKey !== undefined) {
        if (!isClipKey(value.clipKey)) return null;
        if (value.clipKey !== originalClip) event = { ...event, clipKey: value.clipKey };
    }
    if (!event || !canOffsetEvent(event) || value.retimeOffset === undefined) return event ?? null;
    const { retimeOffset } = value;
    if (!Number.isSafeInteger(retimeOffset) || retimeOffset < 0) return null;
    return retimeOffset ? { ...event, retimeOffset } : event;
}

function sameEvent(left, right) {
    if (!left || !right) return left === right;
    return left.type === right.type && (left.clipKey ?? originalClip) === (right.clipKey ?? originalClip)
        && (left.retimeOffset ?? 0) === (right.retimeOffset ?? 0)
        && models.get(left.type)?.same(left, right) === true;
}

function canOffsetEvent(event) {
    return event.type === 'click' || event.type === 'voiceover' || event.type === zoomType;
}

function trackOf(event) {
    return tracks.get(isRetime(event) ? retimeType : event.type) ?? event.type;
}

function sourceSpan(event) {
    return isCut(event) || isSpeedChange(event) ? event.durationFrames : models.get(event.type)?.sourceSpan?.(event) ?? 1;
}

function hasSourceRange(event) {
    return isCut(event) || isSpeedChange(event) || Boolean(models.get(event.type)?.sourceSpan);
}

function sourceRangeLimits(event, events, count = Infinity) {
    return models.get(isRetime(event) ? retimeType : event.type)?.moveBounds?.(event, events, count) ?? {
        first: 0,
        last: count - sourceSpan(event),
        maxDuration: count - event.frame,
    };
}

function containsFrame(event, frame) {
    return event && frame >= event.frame && frame < event.frame + sourceSpan(event);
}

function shiftedFrame(event, target, totalFrames, events) {
    if (!Number.isSafeInteger(target) || !Number.isSafeInteger(totalFrames) || totalFrames < 1) return event.frame;
    const { first, last } = sourceRangeLimits(event, events, totalFrames);
    return first <= last ? Math.min(last, Math.max(first, target)) : event.frame;
}

module.exports = {
    readEvent, sameEvent, trackOf, trackOrder, sourceSpan, hasSourceRange, sourceRangeLimits,
    shiftedFrame, containsFrame, validateZoomSequence, canOffsetEvent, originalClip, isClipKey,
};
