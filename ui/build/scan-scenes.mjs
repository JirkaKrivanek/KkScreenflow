import { CanvasSink } from 'mediabunny';
import { collectTransitions, locateTransition, sampleInterval, sceneHeight, sceneWidth } from './scene-detection.mjs';

function* scanTimes(start, end) {
    for (let step = 0; start + step * sampleInterval < end; step += 1) {
        yield start + step * sampleInterval;
    }
    yield end;
}

async function* scaledFrames(samples) {
    for await (const sample of samples) {
        if (sample) {
            const context = sample.canvas.getContext('2d');
            const { data: pixels } = context.getImageData(0, 0, sceneWidth, sceneHeight);
            yield { time: sample.timestamp, pixels };
        }
    }
}

export async function scanScenes(track, start, end, onProgress) {
    const sink = new CanvasSink(track, { width: sceneWidth, height: sceneHeight, fit: 'fill', poolSize: 1 });
    const detector = collectTransitions();
    let previousPercent = -1;
    let decoded = false;
    for await (const sample of scaledFrames(sink.canvasesAtTimestamps(scanTimes(start, end)))) {
        detector.add(sample);
        decoded = true;
        const value = Math.max(0, Math.min(85, Math.floor(85 * (sample.time - start) / (end - start))));
        if (value > previousPercent) {
            previousPercent = value;
            onProgress('scan', value);
        }
    }
    if (!decoded) throw new Error('No video frames available');
    const candidates = detector.finish();
    const times = [];
    for (const [index, { from, to }] of candidates.entries()) {
        onProgress('refine', 85 + Math.floor(14 * index / candidates.length));
        const time = await locateTransition(scaledFrames(sink.canvases(from - 1e-8, to + 1e-8)));
        if (time !== undefined) times.push(time);
    }
    return times;
}
