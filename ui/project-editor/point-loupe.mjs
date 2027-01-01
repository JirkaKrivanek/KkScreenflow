export const magnification = 4;

export function loupeLayout(width, height, x, y) {
    const margin = 10;
    const clearance = 24;
    const size = Math.max(0, Math.floor(Math.min(200, height - 2 * margin, width / 2 - margin - clearance)));
    const right = width - margin - size;
    const nearRight = x >= right - clearance && y <= margin + size + clearance;
    return { size, left: nearRight ? margin : right, top: margin };
}

export function paintLoupe(canvas, video, size, bounds, x, y, transform) {
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!size || video.readyState < 2) return;

    // Clip to the visible preview before applying its pan and zoom.
    ctx.save();
    const scale = magnification * canvas.width / size;
    ctx.setTransform(scale, 0, 0, scale, canvas.width / 2 - x * scale, canvas.height / 2 - y * scale);
    ctx.beginPath();
    ctx.rect(0, 0, bounds.width, bounds.height);
    ctx.clip();
    const factor = transform?.factor ?? 1;
    ctx.drawImage(video, transform?.x ?? 0, transform?.y ?? 0, bounds.width * factor, bounds.height * factor);
    ctx.restore();
}
