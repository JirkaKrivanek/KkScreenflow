export const sceneWidth = 96;
export const sceneHeight = 54;
export const sampleInterval = 0.2;

function frameDistance(left, right, shift = 0, stride = 1) {
    let total = 0;
    let changed = 0;
    let stronglyChanged = 0;
    let comparisons = 0;
    for (let y = Math.max(0, -shift); y < Math.min(sceneHeight, sceneHeight - shift); y += stride) {
        for (let x = 0; x < sceneWidth; x += stride) {
            const a = (y * sceneWidth + x) * 4;
            const b = a + shift * sceneWidth * 4;
            const delta = Math.abs(left[a] - right[b]) + Math.abs(left[a + 1] - right[b + 1])
                + Math.abs(left[a + 2] - right[b + 2]);
            total += delta;
            if (delta >= 30) changed += 1;
            if (delta >= 78) stronglyChanged += 1;
            comparisons += 1;
        }
    }
    // Broad changes in dark interfaces can move controls with little change in brightness.
    return 0.55 * total / (comparisons * 765) + (0.15 * changed + 0.3 * stronglyChanged) / comparisons;
}

function looksLikeScroll(left, right, change) {
    const limit = Math.min(0.055, change * 0.4);
    for (let offset = 1; offset <= sceneHeight / 3; offset += 1) {
        if (frameDistance(left, right, offset, 2) < limit || frameDistance(left, right, -offset, 2) < limit) return true;
    }
    return false;
}

export function collectTransitions() {
    const window = [];
    const candidates = [];
    let last;

    function inspect(sample) {
        window.push(sample);
        if (window.length < 5) return;
        const [before, left, , right, after] = window;
        window.shift();
        if (right.time <= left.time) return;
        const change = frameDistance(left.pixels, right.pixels);
        if (change < 0.028) return;
        const stability = Math.min(0.075, change * 0.45);
        if (frameDistance(before.pixels, left.pixels) > stability
            || frameDistance(right.pixels, after.pixels) > stability
            || looksLikeScroll(left.pixels, right.pixels, change)) return;
        const previous = candidates.at(-1);
        if (previous && left.time <= previous.to) previous.to = right.time;
        else candidates.push({ from: left.time, to: right.time });
    }

    return {
        add(sample) {
            if (last?.time === sample.time) return;
            if (!last) window.push(sample, sample);
            last = sample;
            inspect(sample);
        },
        finish() {
            if (last) {
                inspect(last);
                inspect(last);
            }
            return candidates;
        },
    };
}

export async function locateTransition(samples) {
    let previous;
    let strongest = 0;
    let time;
    for await (const sample of samples) {
        if (previous) {
            const score = frameDistance(previous.pixels, sample.pixels);
            if (score > strongest) {
                strongest = score;
                time = sample.time;
            }
        }
        previous = sample;
    }
    return time;
}
