// The pointer stays on the original pixel grid even when the edited output
// gets shorter than the viewport or the committed clock changes during save.
export function timelineAxis(clock, draft, width, scale, trim) {
    const shown = draft ?? clock;
    const pixelsPerSecond = trim?.pixelsPerSecond ?? (clock ? width * scale / clock.duration : 0);
    const pixels = draft ? draft.duration * pixelsPerSecond : width * scale;
    return { shown, pixelsPerSecond, pixels };
}

export function trimPointerTime(trim, x, left) {
    return Math.max(0, trim.time + (x - trim.x + left - trim.left) / trim.pixelsPerSecond);
}

export function trimScrollSpace(trim, pixels, width, left, shift, fps) {
    // Preserve the viewport when shrinking. Allow scrolling through a snap
    // release or a rounded frame/second before the next width update.
    const extra = trim.extend ? 32 + trim.pixelsPerSecond * (shift ? 1 : 1 / fps) : 0;
    return Math.max(0, left + width - pixels, extra);
}

export function committedScale(pixels, width) {
    return width > 0 ? Math.max(1, Math.min(32, pixels / width)) : 1;
}
