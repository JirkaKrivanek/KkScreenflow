import retime from '../../src/retime-event.cjs';
import projectEvents from '../../src/project-event.cjs';
import { formatFrameDuration, voiceoverEndTime } from './source-time.mjs';
const { isRetime, isFreeze, compareRetimes, retimeMode } = retime;
const { trackOf, trackOrder, sourceSpan, hasSourceRange } = projectEvents;

export const draftVoiceoverWidth = 42;
export const diamondMarkerWidth = 26;

export function compareEvents(left, right) {
    if (isRetime(left) && isRetime(right)) return compareRetimes(left, right);
    return left.frame - right.frame || (left.retimeOffset ?? 0) - (right.retimeOffset ?? 0) || left.id.localeCompare(right.id);
}

export function neighboringEvents(events, selected) {
    if (!selected) return {};
    const siblings = events.filter((event) => trackOf(event) === trackOf(selected)).sort(compareEvents);
    const position = siblings.findIndex(({ id }) => id === selected.id);
    return position < 0 ? {} : { previous: siblings[position - 1], next: siblings[position + 1] };
}

export function markerBox(position, span, trackWidth, type, compactStart = false, compactEnd = false) {
    const start = position * trackWidth;
    if (type === 'voiceover' && span === 0) {
        return { left: start, width: Math.min(draftVoiceoverWidth, Math.max(0, trackWidth - start)) };
    }
    if ((type === 'zoom' || type === 'voiceover') && span > 0) return { left: start, width: span };
    if (type === 'click') return { left: start - diamondMarkerWidth / 2, width: diamondMarkerWidth };
    const padding = 7;
    const minWidth = ['slowdown', 'freeze'].includes(type) && span > 0 ? 0 : 42;
    const width = Math.min(trackWidth, Math.max(minWidth, span + padding * 2));
    const left = Math.max(0, Math.min(trackWidth - width, start - (span ? padding : width / 2)));
    const hitLeft = compactStart ? start : left;
    const hitRight = compactEnd ? start + span : left + width;
    return { left: hitLeft, width: Math.max(0, hitRight - hitLeft) };
}

export function rasterSize(resolution, display) {
    if (!display) return null;
    const recorded = /^(\d+)\s*[x×]\s*(\d+)$/iu.exec(resolution?.trim() ?? '');
    const width = Number(recorded?.[1]) || display.width;
    const height = Number(recorded?.[2]) || display.height;
    return width > 0 && height > 0 ? { width, height } : null;
}

export function fitPicture(width, height, display) {
    if (!display?.width || !display.height || !width || !height) return null;
    const scale = Math.min(width / display.width, height / display.height);
    const videoWidth = display.width * scale;
    const videoHeight = display.height * scale;
    return { left: (width - videoWidth) / 2, top: (height - videoHeight) / 2, width: videoWidth, height: videoHeight };
}

export function videoPoint(bounds, raster, x, y) {
    const pixel = (offset, displayed, source) => Math.max(0, Math.min(source - 1, Math.floor(offset * source / displayed)));
    return { x: pixel(x - bounds.left, bounds.width, raster.width), y: pixel(y - bounds.top, bounds.height, raster.height) };
}

export function displayPoint(point, bounds, raster, transform) {
    const factor = transform?.factor ?? 1;
    return {
        x: (point.x + .5) * bounds.width / raster.width * factor + (transform?.x ?? 0),
        y: (point.y + .5) * bounds.height / raster.height * factor + (transform?.y ?? 0),
    };
}

export function previewTarget(selected, playing, unreadable) {
    return playing || unreadable ? null : selected?.point ?? null;
}

export function reticlePosition(point, bounds, raster, transform) {
    const { x, y } = displayPoint(point, bounds, raster, transform);
    if (x >= 0 && x < bounds.width && y >= 0 && y < bounds.height) return { x, y, angle: null };

    // Keep the indicator inside the crop without changing the saved target.
    const inset = Math.min(20, bounds.width / 2, bounds.height / 2);
    const left = Math.max(inset, Math.min(bounds.width - inset, x));
    const top = Math.max(inset, Math.min(bounds.height - inset, y));
    return { x: left, y: top, angle: Math.atan2(y - top, x - left) };
}

export function longestVoiceovers(recordings, languages) {
    const enabled = new Set(languages);
    const durations = new Map();
    for (const [key, { duration, current }] of Object.entries(recordings)) {
        const [id, language] = key.split('/');
        if (current !== false && enabled.has(language) && Number.isFinite(duration) && duration > (durations.get(id) ?? 0)) {
            durations.set(id, duration);
        }
    }
    return durations;
}

export function eventDurationLabel(event, clock, fps, voiceoverDuration) {
    if (isFreeze(event)) return formatFrameDuration(Math.max(1, Math.round(event.durationMs * fps / 1000)) / fps, fps);
    if (event.type === 'voiceover') return formatFrameDuration(voiceoverDuration, fps);
    if (!clock || !hasSourceRange(event) || event.frame >= clock.count) return '';
    if (event.type === 'zoom' && clock.retimed) return formatFrameDuration(event.durationFrames / clock.fps, clock.fps);
    const duration = clock.boundary(event.frame + sourceSpan(event)) - clock.position(event.frame);
    return formatFrameDuration(duration, fps);
}

export function eventEndTime(event, clock, start, voiceoverDuration) {
    if (event.type === 'voiceover' && voiceoverDuration > 0) {
        return Math.min(clock.duration, voiceoverEndTime(clock, event, start, voiceoverDuration));
    }
    if (hasSourceRange(event) || (isFreeze(event) && clock.picture)) {
        return clock.eventEnd?.(event) ?? clock.boundary(event.frame + sourceSpan(event));
    }
    return start;
}

export function nextEventAtPlayhead(events, clock, frame, retimeOffset, voiceoverDurations, selected) {
    if (!clock) return;
    // Keep the cycle stable when selecting a cut expands its seam.
    if (clock.playback && !projectEvents.containsFrame(selected, frame)) clock = clock.playback;
    const time = clock.position(frame, retimeOffset);
    const matches = events.filter((event) => {
        if (event.frame >= clock.count || (isRetime(event) && !clock.picture?.ranges.has(event.id))) return false;
        const start = clock.eventPosition(event);
        const end = eventEndTime(event, clock, start, voiceoverDurations?.get(event.id));
        if (end > start) return start <= time && time < end;
        const anchor = clock.nearestAnchor(start);
        return time === clock.position(anchor.frame, anchor.retimeOffset);
    }).sort((a, b) => trackOrder.indexOf(trackOf(a)) - trackOrder.indexOf(trackOf(b)) || compareEvents(a, b));
    const index = matches.findIndex(({ id }) => id === selected?.id);
    return matches[index + 1] ?? matches[0];
}

export function eventJumpAnchor(event, clock, frame, retimeOffset, voiceoverDuration) {
    if (!event || !clock || event.frame >= clock.count) return null;
    const position = (anchor) => clock.position(anchor.frame, anchor.retimeOffset);
    const current = clock.position(frame, retimeOffset);
    const start = clock.eventPosition(event);
    const first = clock.nearestAnchor(start);
    const firstTime = position(first);
    const end = Math.min(clock.duration, eventEndTime(event, clock, start, voiceoverDuration));
    if (!(end > start)) return current === firstTime ? null : first;

    const last = clock.nearestAnchor(end);
    const lastTime = position(last);
    if (current === firstTime) return firstTime === lastTime ? null : last;
    if (current === lastTime) return first;
    return Math.abs(current - start) <= Math.abs(current - end) + 1e-8 ? first : last;
}

export function eventLanes(events, clock, width, voiceoverDurations) {
    if (!clock || !width) return { markers: [], lanes: 1 };
    const sorted = events.filter((event) => event.frame < clock.count)
        .sort(compareEvents);
    const laneEnds = [];
    const markers = sorted.map((event) => {
        const start = clock.eventPosition?.(event) ?? clock.position(event.frame);
        const position = Math.max(0, start / clock.duration);
        const voiceoverDuration = event.type === 'voiceover' ? voiceoverDurations?.get(event.id) ?? 0 : 0;
        const end = eventEndTime(event, clock, start, voiceoverDuration);
        const span = Math.max(0, (end / clock.duration - position) * width);
        const box = markerBox(position, span, width, eventAppearance(event));
        const hasRoom = (previous) => box.left - previous.right >= 3;
        const follows = (previous) => span > 0 && previous.marker.span > 0 && start >= previous.end - 1e-8;
        let lane = laneEnds.findIndex((previous) => follows(previous) && Math.abs(start - previous.end) < 1e-8);
        if (lane === -1) lane = laneEnds.findIndex((previous) => follows(previous) || hasRoom(previous));
        const previous = laneEnds[lane];
        const compactStart = Boolean(previous && !hasRoom(previous));
        if (compactStart) previous.marker.compactEnd = true;
        if (lane === -1) lane = laneEnds.length;
        const marker = { event, position, lane, span, voiceoverDuration, compactStart, compactEnd: false };
        laneEnds[lane] = { end, right: box.left + box.width, marker };
        return marker;
    });
    return { markers, lanes: Math.max(1, laneEnds.length) };
}
export function eventTracks(events, clock, width, voiceoverDurations) {
    const groups = new Map();
    for (const event of events) {
        const track = trackOf(event);
        if (!groups.has(track)) groups.set(track, []);
        groups.get(track).push(event);
    }
    return [...new Set([...trackOrder, ...groups.keys()])]
        .filter((track) => groups.has(track))
        .map((track) => ({ track, ...eventLanes(groups.get(track), clock, width, voiceoverDurations) }));
}

export const eventAppearance = (event) => retimeMode(event) ?? event.type;

export function eventLabel(event, text) {
    return event.type === 'click'
        ? text.clickVariants[event.variant]
        : text.eventTypes[eventAppearance(event)] ?? event.type;
}
