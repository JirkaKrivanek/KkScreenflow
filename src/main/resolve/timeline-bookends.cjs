const { ResolveError } = require('./bridge.cjs');

async function append(pool, media, trackIndex, recordFrame, mediaType, field) {
    const [item] = await pool.AppendToTimeline([{ mediaPoolItem: media.item, trackIndex, recordFrame, mediaType }]) ?? [];
    if (!item || Number(await item.GetStart()) !== recordFrame) throw new ResolveError(`timeline-${field}-failed`);
    const end = Number(await item.GetEnd());
    if (!Number.isSafeInteger(end) || end <= recordFrame) throw new ResolveError(`timeline-${field}-failed`);
    return { item, end };
}

async function writeBookendVideo(pool, media, track, start, field) {
    if (!media) return 0;
    const { end } = await append(pool, media, track, start, 1, field);
    return end - start;
}

async function writeBookendAudio(pool, media, track, start, duration, field) {
    const { item, end } = await append(pool, media, track, start, 2, field);
    const limit = start + duration;
    if (end > limit && (!await item.SetEnd?.(limit, false, false) || Number(await item.GetEnd()) !== limit)) {
        throw new ResolveError(`timeline-${field}-failed`);
    }
}

module.exports = { writeBookendVideo, writeBookendAudio };
