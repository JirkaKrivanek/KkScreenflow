export function recordingStatus(recordings, eventId, language) {
    const recording = recordings[`${eventId}/${language}`];
    if (!recording) return 'missing';
    return recording.current ? 'current' : 'needsGeneration';
}
