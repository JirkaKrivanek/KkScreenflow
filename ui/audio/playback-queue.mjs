import { AudioUnitError, checkedPcmBytes, pcmFormat } from './audio-unit.mjs';

const maxBytes = pcmFormat.sampleRate * 2 * 2;

export function createPlaybackQueue(port) {
    let closed = false;
    let generation = 0;
    let bufferedBytes = 0;
    let waitingBytes = 0;
    const waiting = [];
    const drains = [];
    const flushes = new Map();

    function pump() {
        while (waiting.length) {
            const request = waiting[0];
            const length = request.bytes.byteLength;
            if (bufferedBytes + length > maxBytes) break;
            waiting.shift();
            waitingBytes -= length;
            try {
                port.postMessage({ type: 'append', generation, buffer: request.bytes.buffer }, [request.bytes.buffer]);
                bufferedBytes += length;
                request.resolve();
            } catch (error) {
                request.reject(new AudioUnitError('playback-write-failed', { cause: error }));
            }
        }
    }

    port.onmessage = ({ data }) => {
        if (data.type === 'consumed' && data.generation === generation) {
            bufferedBytes = Math.max(0, bufferedBytes - data.bytes);
            pump();
            if (!bufferedBytes && !waiting.length) {
                for (const request of drains.splice(0)) request.resolve();
            }
        } else if (data.type === 'flushed') {
            flushes.get(data.generation)?.resolve();
            flushes.delete(data.generation);
        }
    };

    function discard(code) {
        for (const request of waiting.splice(0)) request.reject(new AudioUnitError(code));
        for (const request of drains.splice(0)) request.reject(new AudioUnitError(code));
        waitingBytes = 0;
        bufferedBytes = 0;
    }

    return {
        async write(chunk) {
            const bytes = checkedPcmBytes(chunk);
            if (closed) throw new AudioUnitError('playback-closed');
            if (!bytes.byteLength) return;
            if (bytes.byteLength + waitingBytes > maxBytes) throw new AudioUnitError('playback-backpressure');
            return new Promise((resolve, reject) => {
                waiting.push({ bytes: new Uint8Array(bytes), resolve, reject });
                waitingBytes += bytes.byteLength;
                pump();
            });
        },

        async drain() {
            if (closed) throw new AudioUnitError('playback-closed');
            if (!bufferedBytes && !waiting.length) return;
            return new Promise((resolve, reject) => drains.push({ resolve, reject }));
        },

        async flush() {
            if (closed) throw new AudioUnitError('playback-closed');
            discard('playback-flushed');
            generation += 1;
            const current = generation;
            return new Promise((resolve, reject) => {
                flushes.set(current, { resolve, reject });
                try {
                    port.postMessage({ type: 'flush', generation: current });
                } catch (error) {
                    flushes.delete(current);
                    reject(new AudioUnitError('playback-write-failed', { cause: error }));
                }
            });
        },

        close(code = 'playback-closed') {
            if (closed) return;
            closed = true;
            discard(code);
            for (const request of flushes.values()) request.reject(new AudioUnitError(code));
            flushes.clear();
            port.onmessage = null;
            port.close();
        },
    };
}
