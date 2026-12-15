export const pcmFormat = Object.freeze({ encoding: 'pcm16le', channels: 1, sampleRate: 24000 });

export class AudioUnitError extends Error {
    constructor(code, options) {
        super(code, options);
        this.name = 'AudioUnitError';
        this.code = code;
    }
}

/**
 * Capture and playback are independent. Audio uses aligned PCM16LE bytes in pcmFormat.
 * The stream has one reader. Cancelling it stops capture. Await writes for playback
 * backpressure. A write completes when queued. Flushing discards audio waiting to play.
 *
 * @typedef {{
 *   readonly format: typeof pcmFormat,
 *   startCapture: () => Promise<{ stream: ReadableStream<Uint8Array>, deviceId: string }>,
 *   stopCapture: () => Promise<void>,
 *   startPlayback: () => Promise<{ deviceId: string }>,
 *   writePlayback: (chunk: Uint8Array) => Promise<void>,
 *   drainPlayback: () => Promise<void>,
 *   flushPlayback: () => Promise<void>,
 *   stopPlayback: () => Promise<void>,
 *   configure: (settings: object) => object,
 *   setMuted: (muted: boolean) => void,
 *   close: () => Promise<void>,
 * }} AudioUnit
 */

export function checkedPcmBytes(chunk) {
    if (!(chunk instanceof Uint8Array) || chunk.byteLength % 2 !== 0) {
        throw new AudioUnitError('invalid-pcm');
    }
    return chunk;
}
