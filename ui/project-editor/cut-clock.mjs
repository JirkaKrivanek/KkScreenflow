import retime from '../../src/retime-event.cjs';

const { isCut, retimeSourceEnd } = retime;

export function expandCut(playback, source, cut) {
    if (!playback?.picture || !cut) return playback;
    const sourceStart = source.boundary(cut.frame);
    const sourceEnd = retimeSourceEnd(cut);
    const length = source.boundary(sourceEnd) - sourceStart;
    const seam = playback.eventPosition(cut);
    const end = seam + length;
    const displayTime = (time, edge) => time < seam || (time === seam && edge !== 'start') ? time : time + length;
    const outputTime = (time) => time <= seam ? time : Math.max(seam, time - length);
    const position = (frame, offset) => {
        if (frame < cut.frame) return playback.position(frame, offset);
        if (frame >= sourceEnd) return playback.position(frame, offset) + length;
        return seam + source.boundary(frame) - sourceStart;
    };
    const boundary = (frame) => frame >= source.count ? playback.duration + length : position(frame);
    const anchor = (time, nearest) => {
        if (seam <= time && time < end) {
            const frame = source[nearest ? 'nearestFrame' : 'frameAt'](sourceStart + time - seam);
            return { frame: Math.max(cut.frame, Math.min(sourceEnd - 1, frame)), retimeOffset: 0 };
        }
        // Rounding just before a splice must not jump past the expanded source.
        let result = playback[nearest ? 'nearestAnchor' : 'anchorAt'](outputTime(time));
        if (time < seam && result.frame >= cut.frame) {
            result = playback.anchorAt(seam - 1 / playback.fps);
        }
        return result;
    };
    const eventPosition = (event) => playback.eventPosition(event) + (event.frame >= sourceEnd ? length : 0);
    const eventEnd = (event) => {
        if (event.id === cut.id) return end;
        const outputEnd = playback.eventEnd(event);
        if (isCut(event)) return eventPosition(event);
        return (event.frame >= sourceEnd ? outputEnd + length : displayTime(outputEnd));
    };
    return {
        ...playback, playback, expandedCutId: cut.id, displayTime, outputTime,
        duration: playback.duration + length,
        position, boundary, eventPosition, eventEnd,
        afterHolds: (frame) => frame < cut.frame ? playback.afterHolds(frame)
            : frame >= sourceEnd ? playback.afterHolds(frame) + length : position(frame),
        anchorAt: (time) => anchor(time, false),
        nearestAnchor: (time) => anchor(time, true),
        frameAt: (time) => anchor(time, false).frame,
        nearestFrame: (time) => anchor(time, true).frame,
        voiceoverEnd: (event, seconds) => {
            const outputEnd = playback.eventPosition(event) + seconds;
            return event.frame >= sourceEnd ? outputEnd + length : displayTime(outputEnd);
        },
    };
}
