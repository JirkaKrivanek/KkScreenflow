import zoomEvents from '../../src/zoom-event.cjs';

const { isZoom, minZoomScale } = zoomEvents;
const identity = { factor: 1, x: 0, y: 0 };

export function zoomAtFrame(events, clock, frame, retimeOffset = 0) {
    if (!clock) return null;
    let previous;
    const time = clock.position(frame, retimeOffset);
    const startOf = (event) => clock.eventPosition?.(event) ?? clock.position(event.frame);
    for (const event of events.filter(isZoom).sort((a, b) => startOf(a) - startOf(b))) {
        const start = startOf(event);
        if (start > time) break;
        const endFrame = event.frame + event.durationFrames;
        // A transition at the clip's end must finish on the last displayed frame.
        const end = clock.picture ? Math.min(clock.eventEnd(event), clock.duration - 1 / clock.fps)
            : endFrame >= clock.count ? clock.position(clock.count - 1) : clock.boundary(endFrame);
        const length = end - start;
        if (length > 0 && time < end) {
            const progress = (time - start) / length;
            return { from: previous, to: event, ease: progress * progress * (3 - 2 * progress) };
        }
        previous = event;
    }
    return previous ? { to: previous } : null;
}

function targetTransform(picture, raster, zoom) {
    if (!zoom || zoom.scale <= minZoomScale) return identity;
    const factor = zoom.scale / minZoomScale;
    const offset = (length, pixels, focus) => Math.min(0, Math.max(length * (1 - factor), length * (.5 - factor * (focus + .5) / pixels)));
    return {
        factor, x: offset(picture.width, raster.width, zoom.point.x),
        y: offset(picture.height, raster.height, zoom.point.y),
    };
}

export function zoomTransform(picture, raster, view) {
    if (!picture || !raster || !view) return null;
    const to = targetTransform(picture, raster, view.to);
    if (view.ease === undefined) return to === identity ? null : to;

    // Interpolate the bounded image transforms so a return to 100% cannot pan toward a new point.
    const from = targetTransform(picture, raster, view.from);
    if (from === identity && (to === identity || view.ease === 0)) return null;
    const lerp = (start, end) => start + (end - start) * view.ease;
    return { factor: lerp(from.factor, to.factor), x: lerp(from.x, to.x), y: lerp(from.y, to.y) };
}
