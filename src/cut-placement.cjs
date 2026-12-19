const { indexedPicturePlan } = require('./retime.cjs');
const { isCut, isRetime, retimeSourceEnd, validateRetimeSequence } = require('./retime-event.cjs');
const { validateZoomSequence, outputZooms } = require('./zoom-event.cjs');

const cutAt = (cuts, frame) => cuts.find((cut) => cut.frame <= frame && frame < retimeSourceEnd(cut));

function* nearestKeptFrames(cuts, frame, count) {
    const kept = (target, direction) => {
        let cut = cutAt(cuts, target);
        while (cut) {
            target = direction < 0 ? cut.frame - 1 : retimeSourceEnd(cut);
            cut = cutAt(cuts, target);
        }
        return target;
    };
    let left = kept(frame, -1);
    let right = kept(frame + 1, 1);
    while (left >= 0 || right < count) {
        if (right >= count || (left >= 0 && frame - left <= right - frame)) {
            yield left;
            left = kept(left - 1, -1);
        } else {
            yield right;
            right = kept(right + 1, 1);
        }
    }
}

function relocateCutStarts(events, markers, affected, { count, fps, starts }) {
    const cuts = events.filter(isCut);
    const sourceCount = starts?.length || count;
    const displaced = events.filter((event) => affected(event))
        .sort((a, b) => Number(isRetime(b)) - Number(isRetime(a)) || a.frame - b.frame || a.id.localeCompare(b.id));
    const stationary = events.filter((event) => !affected(event));
    const placed = [...stationary];
    const markerFrames = new Set(markers.filter((marker) => !affected(marker)).map(({ frame }) => frame));
    const nextMarkers = [];
    for (const marker of markers) {
        if (!affected(marker)) {
            nextMarkers.push(marker);
            continue;
        }
        let frame;
        for (const candidate of nearestKeptFrames(cuts, marker.frame, sourceCount)) {
            if (markerFrames.has(candidate)) continue;
            frame = candidate;
            break;
        }
        if (frame === undefined) return null;
        markerFrames.add(frame);
        nextMarkers.push({ ...marker, frame });
    }

    // Try starts in distance order. If a placement blocks a later event,
    // retry earlier choices before rejecting the entire edit.
    function place(index, picture) {
        if (index === displaced.length) {
            const plan = picture ?? indexedPicturePlan(placed, count, fps, starts);
            return !plan.error && !validateZoomSequence(placed, plan);
        }
        const event = displaced[index];
        const retime = isRetime(event);
        const plan = retime ? undefined : picture ?? indexedPicturePlan(placed, count, fps, starts);
        if (plan?.error) return false;
        const zooms = event.type === 'zoom' ? outputZooms(placed, plan) : [];
        for (const frame of nearestKeptFrames(cuts, event.frame, sourceCount)) {
            const next = { ...event, frame };
            delete next.retimeOffset;
            if (zooms.length) {
                const start = plan.toOutput(frame);
                if (zooms.some((zoom) => start < zoom.end && start + event.durationFrames > zoom.start)) continue;
            }
            placed.push(next);
            if ((!retime || !validateRetimeSequence(placed, sourceCount)) && place(index + 1, plan)) return true;
            placed.pop();
        }
        return false;
    }
    if (!place(0)) return null;
    return {
        changes: displaced.map((expected, index) => ({ id: expected.id, expected, event: placed[stationary.length + index] })),
        markers: nextMarkers,
    };
}

module.exports = { cutAt, relocateCutStarts };
