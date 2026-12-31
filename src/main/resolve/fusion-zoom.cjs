function coordinate(event, raster, size, screenScale) {
    const center = (axis, dimension) => {
        const offset = (.5 - (event.point[axis] + .5) / dimension) * screenScale[axis];
        return Math.min(size / 2, Math.max(1 - size / 2, .5 + size * offset));
    };
    return { x: center('x', raster.width), y: 1 - center('y', raster.height), size };
}

function zoomSamples(zooms, raster, screenScale, clipEnd) {
    let previous = { x: .5, y: .5, size: 1 };
    const samples = [[Math.min(0, zooms[0].start), previous]];
    for (const { event, start, end: boundary } of zooms) {
        const end = Math.max(start + 1, Math.min(clipEnd - 1, boundary));
        const target = coordinate(event, raster, event.scale / 100, screenScale);
        const steps = Math.min(16, end - start);
        for (let i = 0; i <= steps; i += 1) {
            const t = i / steps;
            const mix = t * t * (3 - 2 * t);
            const values = Object.fromEntries(['x', 'y', 'size'].map((key) => [key, previous[key] + (target[key] - previous[key]) * mix]));
            samples.push([start + Math.round((end - start) * t), values]);
        }
        previous = target;
    }
    return samples;
}

module.exports = { coordinate, zoomSamples };
