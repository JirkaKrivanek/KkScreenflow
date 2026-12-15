// Take the loudest sample in each time slice, including every channel.
export function peakEnvelope(channels, count) {
    const peaks = new Float32Array(count);
    let maximum = 0;
    for (const samples of channels) {
        for (let i = 0; i < count; i++) {
            const end = Math.floor((i + 1) * samples.length / count);
            for (let j = Math.floor(i * samples.length / count); j < end; j++) {
                peaks[i] = Math.max(peaks[i], Math.abs(samples[j]));
            }
            maximum = Math.max(maximum, peaks[i]);
        }
    }
    if (maximum) for (let i = 0; i < count; i++) peaks[i] /= maximum;
    return peaks;
}

export async function decodeEnvelope(bytes) {
    const context = new OfflineAudioContext(1, 1, 24000);
    const audio = await context.decodeAudioData(new Uint8Array(bytes).slice().buffer);
    return peakEnvelope(Array.from({ length: audio.numberOfChannels }, (_, i) => audio.getChannelData(i)), 96);
}
