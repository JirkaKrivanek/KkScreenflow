export const meterFloor = -60;

export function pcmLevel(chunk) {
    const samples = new DataView(chunk.buffer, chunk.byteOffset, chunk.byteLength);
    if (!samples.byteLength) return meterFloor;
    let squares = 0;
    for (let index = 0; index < samples.byteLength; index += 2) {
        const sample = samples.getInt16(index, true) / 32768;
        squares += sample * sample;
    }
    return Math.max(meterFloor, 10 * Math.log10(squares / (samples.byteLength / 2)));
}

export function speakerTestSignal(sampleRate) {
    const duration = .42;
    const fade = .025;
    const frames = Math.round(sampleRate * duration);
    const bytes = new DataView(new ArrayBuffer(frames * 2));
    for (let index = 0; index < frames; index++) {
        const seconds = index / sampleRate;
        const envelope = Math.max(0, Math.min(1, seconds / fade, (duration - seconds) / fade));
        const signal = Math.sin(2 * Math.PI * 660 * seconds) * envelope * .25;
        bytes.setInt16(index * 2, Math.round(signal * 32767), true);
    }
    return new Uint8Array(bytes.buffer);
}
