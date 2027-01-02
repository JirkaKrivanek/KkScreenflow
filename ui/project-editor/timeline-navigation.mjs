// Compare reachable playhead positions. Audio can end between frames and
// several events or clip edges can resolve to the same output frame.
export function timelineStops(clock, points) {
    if (!clock) return [];
    const times = [0, clock.duration, ...points.filter((point) => !point.visualOnly).map(({ time }) => time)];
    for (const clip of clock.clips ?? []) times.push(clock.position(clip.source));
    const stops = new Map();
    for (const time of times) {
        const anchor = clock.nearestAnchor(time);
        stops.set(clock.position(anchor.frame, anchor.retimeOffset), anchor);
    }
    return [...stops].sort(([left], [right]) => left - right);
}

export function neighboringStop(stops, current, direction) {
    const stop = direction < 0
        ? stops.findLast(([time]) => time < current)
        : stops.find(([time]) => time > current);
    return stop?.[1];
}
