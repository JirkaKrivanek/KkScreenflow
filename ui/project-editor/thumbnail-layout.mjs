export const filmGap = 4;

export function thumbnailSlots(clock, pixels, scrollLeft, width, tileWidth) {
    if (!clock || !(pixels > 0) || !(width > 0) || !(tileWidth > 0)) return [];
    const stride = tileWidth + filmGap;
    const available = Math.max(0, pixels - filmGap);
    const full = Math.floor(available / stride);
    const remainder = available - full * stride;
    const tailWidth = remainder - filmGap;
    const total = full + Number(tailWidth >= 1);
    const first = Math.max(0, Math.floor(scrollLeft / stride) - 1);
    const last = Math.min(total, Math.ceil((scrollLeft + width) / stride) + 1);
    return Array.from({ length: Math.max(0, last - first) }, (_, index) => {
        const slot = first + index;
        const start = slot * stride;
        const left = start + filmGap;
        const frame = clock.frameAt(start / pixels * clock.duration);
        return { left, width: slot < full ? tileWidth : tailWidth, frame, time: clock.seekTime(frame) };
    });
}
