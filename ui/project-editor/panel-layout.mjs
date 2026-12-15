export const dividerSize = 10;

const compactThreshold = 620;
const minEvents = 140;
const minInspector = 156;
const minPreview = 200;
const minTimeline = 116;

export function clampSize(value, minimum, maximum) {
    return Math.max(minimum, Math.min(maximum, value));
}

export function measureEditorLayout(width, height, preferences) {
    const compact = width < compactThreshold;
    const usableWidth = Math.max(0, width - dividerSize * (compact ? 1 : 2));
    const workspaceMinimum = compact ? 134 : 106;
    const usableHeight = Math.max(0, height - dividerSize);
    const timelineMax = Math.max(0, usableHeight - workspaceMinimum);
    const timelineMin = Math.min(minTimeline, timelineMax);
    const timeline = clampSize(preferences.timelineHeight ?? Math.round(usableHeight * .58), timelineMin, timelineMax);
    const eventMinimum = Math.min(minEvents, Math.floor(usableWidth / 2));
    const inspectorMinimum = Math.min(minInspector, usableWidth - eventMinimum);
    const room = Math.max(0, usableWidth - (compact ? 0 : minPreview) - eventMinimum - inspectorMinimum);
    const eventExtra = Math.max(0, (preferences.eventWidth ?? 174) - eventMinimum);
    const inspectorExtra = Math.max(0, (preferences.inspectorWidth ?? 198) - inspectorMinimum);
    const factor = Math.min(1, room / Math.max(1, eventExtra + inspectorExtra));
    const events = compact
        ? clampSize(preferences.compactEventWidth ?? Math.round(usableWidth / 2), eventMinimum, usableWidth - inspectorMinimum)
        : eventMinimum + Math.round(eventExtra * factor);
    const inspector = compact ? usableWidth - events
        : inspectorMinimum + Math.min(Math.round(inspectorExtra * factor), room - (events - eventMinimum));
    return {
        compact, timeline, events, inspector,
        timelineMin, timelineMax,
        eventsMin: eventMinimum, eventsMax: Math.max(events, usableWidth - inspector - minPreview),
        inspectorMin: inspectorMinimum, inspectorMax: Math.max(inspector, usableWidth - events - minPreview),
        compactEventsMax: usableWidth - inspectorMinimum,
    };
}
