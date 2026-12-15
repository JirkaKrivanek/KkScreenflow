const trackHeights = {
    recordingTrackHeight: { min: 48, max: 240, initial: 126, step: 8 },
    eventLaneHeight: { min: 30, max: 94, initial: 46, step: 4 },
};

function trackHeight(field, value) {
    const { min, max, initial } = trackHeights[field];
    return Number.isSafeInteger(value) ? Math.max(min, Math.min(max, value)) : initial;
}

function normalizeEditorLayout(layout) {
    const dimension = (value) => Number.isSafeInteger(value) && value > 0 ? value : null;
    return {
        eventWidth: dimension(layout?.eventWidth),
        inspectorWidth: dimension(layout?.inspectorWidth),
        compactEventWidth: dimension(layout?.compactEventWidth),
        timelineHeight: dimension(layout?.timelineHeight),
        recordingTrackHeight: trackHeight('recordingTrackHeight', layout?.recordingTrackHeight),
        eventLaneHeight: trackHeight('eventLaneHeight', layout?.eventLaneHeight),
    };
}

module.exports = { normalizeEditorLayout, trackHeight, trackHeights };
