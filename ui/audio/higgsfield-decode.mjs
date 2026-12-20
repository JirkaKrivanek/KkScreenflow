const sampleRate = 24_000;
const maxSamples = 300 * sampleRate;

export async function decodeHiggsfieldAudio(bytes) {
    const context = new OfflineAudioContext(1, 1, sampleRate);
    const audio = await context.decodeAudioData(Uint8Array.from(bytes).buffer);
    if (!audio.length || audio.length > maxSamples) throw new Error('Unsupported audio duration');
    const pcm = new Uint8Array(audio.length * 2);
    const view = new DataView(pcm.buffer);
    const channels = Array.from({ length: audio.numberOfChannels }, (_, index) => audio.getChannelData(index));
    for (let frame = 0; frame < audio.length; frame += 1) {
        let sum = 0;
        for (const channel of channels) sum += channel[frame];
        const sample = Math.max(-1, Math.min(1, sum / channels.length));
        view.setInt16(frame * 2, sample * (sample < 0 ? 32768 : 32767), true);
    }
    return pcm;
}
