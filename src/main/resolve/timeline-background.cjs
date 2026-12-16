const { ResolveError } = require('./bridge.cjs');

const scaleToFill = 3; // Resolve.SCALE_FILL

function backgroundKind(properties) {
    const type = String(properties?.Type ?? '').trim().toLowerCase();
    if (type === 'still' || type === 'timeline' || type === 'compound') return type;
    const codec = properties?.['Video Codec'];
    if (type === 'video' || (codec && codec !== 'None' && properties['File Path'] && Number(properties.Frames) > 1)) return 'video';
}

function requireBackground(value) {
    if (!value) throw new ResolveError('timeline-background-failed');
    return value;
}

async function writeBackground(pool, timeline, { item: media, kind }, start, duration, checkCurrent) {
    const limit = start + duration;
    let position = start;
    while (position < limit) {
        await checkCurrent(timeline);
        const [item] = await pool.AppendToTimeline([{ mediaPoolItem: media, trackIndex: 1, recordFrame: position, mediaType: 1 }]) ?? [];
        requireBackground(item);
        const end = Number(await item.GetEnd());
        requireBackground(Number(await item.GetStart()) === position && Number.isSafeInteger(end) && end > position);
        const requiredEnd = kind === 'still' ? limit : Math.min(end, limit);
        if (end !== requiredEnd) {
            requireBackground(await item.SetEnd?.(requiredEnd, false, false));
            requireBackground(Number(await item.GetEnd()) === requiredEnd);
        }
        requireBackground(await item.SetProperty('Scaling', scaleToFill));
        position = requiredEnd;
    }
}

module.exports = { backgroundKind, writeBackground };
