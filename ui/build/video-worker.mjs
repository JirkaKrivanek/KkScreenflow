import { ALL_FORMATS, CanvasSink, Input, UrlSource } from 'mediabunny';
import { scanScenes } from './scan-scenes.mjs';

let input;
let track;
let sink;
let sinkHeight;

self.onmessage = async ({ data: { url, frames, height, sceneRange } }) => {
    try {
        if (!track) {
            input = new Input({ formats: ALL_FORMATS, source: new UrlSource(url, {
                maxCacheSize: 16 * 1024 * 1024, getRetryDelay: () => null,
            }) });
            track = await input.getPrimaryVideoTrack();
            if (!track || !await track.canDecode()) {
                input.dispose();
                self.postMessage({ unavailable: true });
                return;
            }
        }
        if (sceneRange) {
            const times = await scanScenes(track, sceneRange.start, sceneRange.end,
                (stage, value) => self.postMessage({ stage, value }));
            self.postMessage({ times });
            input.dispose();
            return;
        }
        if (sinkHeight !== height) {
            sink = new CanvasSink(track, { height, poolSize: 1 });
            sinkHeight = height;
        }
        let index = 0;
        for await (const sample of sink.canvasesAtTimestamps(frames.map(({ time }) => time))) {
            const blob = sample ? await sample.canvas.convertToBlob({ type: 'image/webp', quality: .72 }) : null;
            self.postMessage({ frame: frames[index++].frame, height, blob });
        }
        self.postMessage({ done: true });
    } catch (error) {
        console.warn('Screenflow video worker could not read the clip:', error.message);
        self.postMessage({ unavailable: true });
    }
};
