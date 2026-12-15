import { ALL_FORMATS, EncodedPacketSink, FilePathSource, Input } from 'mediabunny';

export async function readFrameIndex(filename) {
    const input = new Input({ formats: ALL_FORMATS, source: new FilePathSource(filename) });
    try {
        const track = await input.getPrimaryVideoTrack();
        if (!track) return null;
        const timestamps = [];
        let lastStart = -Infinity;
        let end = 0;
        for await (const packet of new EncodedPacketSink(track).packets(undefined, undefined, { metadataOnly: true })) {
            if (!Number.isFinite(packet.timestamp) || packet.timestamp < 0) continue;
            timestamps.push(packet.timestamp);
            if (packet.timestamp >= lastStart) {
                lastStart = packet.timestamp;
                end = lastStart + Math.max(0, packet.duration);
            }
        }
        if (!timestamps.length) return null;
        timestamps.sort((left, right) => left - right);
        const starts = Float64Array.from(timestamps.filter((time, index) => time !== timestamps[index - 1]));
        return { starts, end };
    } finally {
        input.dispose();
    }
}
