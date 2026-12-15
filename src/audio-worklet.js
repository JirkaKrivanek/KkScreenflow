class ScreenflowCaptureProcessor extends AudioWorkletProcessor {
    constructor() {
        super();
        this.offset = 0;
        this.allocate();
    }

    allocate() {
        this.bytes = new DataView(new ArrayBuffer(sampleRate / 50 * 2));
    }

    process(inputs, outputs) {
        const microphone = inputs[0][0];
        const frames = outputs[0][0].length;
        for (let frame = 0; frame < frames; frame++) {
            const sample = Math.max(-1, Math.min(1, microphone?.[frame] || 0));
            this.bytes.setInt16(this.offset, Math.round(sample * (sample < 0 ? 32768 : 32767)), true);
            this.offset += 2;
            if (this.offset === this.bytes.byteLength) {
                this.port.postMessage(this.bytes.buffer, [this.bytes.buffer]);
                this.offset = 0;
                this.allocate();
            }
        }
        // The downstream connection keeps capture running. Its output stays silent.
        return true;
    }
}

class ScreenflowPlaybackProcessor extends AudioWorkletProcessor {
    constructor() {
        super();
        this.chunks = [];
        this.offset = 0;
        this.generation = 0;
        this.port.onmessage = ({ data }) => {
            if (data.type === 'flush') {
                this.chunks.length = 0;
                this.offset = 0;
                this.generation = data.generation;
                this.port.postMessage({ type: 'flushed', generation: this.generation });
            } else if (data.type === 'append' && data.generation === this.generation) {
                this.chunks.push(new DataView(data.buffer));
            }
        };
    }

    process(_inputs, outputs) {
        const speaker = outputs[0][0];
        let consumed = 0;
        for (let frame = 0; frame < speaker.length && this.chunks.length; frame++) {
            const chunk = this.chunks[0];
            const sample = chunk.getInt16(this.offset, true);
            speaker[frame] = sample / (sample < 0 ? 32768 : 32767);
            this.offset += 2;
            if (this.offset === chunk.byteLength) {
                consumed += chunk.byteLength;
                this.chunks.shift();
                this.offset = 0;
            }
        }
        if (consumed) this.port.postMessage({ type: 'consumed', generation: this.generation, bytes: consumed });
        return true;
    }
}

registerProcessor('screenflow-capture', ScreenflowCaptureProcessor);
registerProcessor('screenflow-playback', ScreenflowPlaybackProcessor);
