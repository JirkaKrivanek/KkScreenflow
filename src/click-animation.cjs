const { normalizeClickStyle } = require('./click-event.cjs');

const clickScale = 1 / 1900;
const ink = Object.freeze([21, 28, 40]);
const clamp = (x) => Math.min(1, Math.max(0, x));
const smooth = (x) => {
    const t = clamp(x);
    return t * t * (3 - 2 * t);
};
const expand = (x) => 1 - (1 - clamp(x)) ** 3;
const fade = (time, start, end) => 1 - smooth((time - start) / (end - start));

function clickTiming(variant, fps) {
    return {
        offsets: variant === 'double' ? [0, Math.max(1, Math.round(.19 * fps))] : [0],
        length: Math.max(2, Math.round((variant === 'long' ? .9 : .6) * fps)),
    };
}

function disk(name, radius, alpha, x = 0, y = 0, edge = 2) {
    return { name, x, y, width: radius * 2, height: radius * 2, alpha, edge };
}

function wave(t) {
    const gain = smooth((t + .03) / .08);
    return disk('Disk', 19 + 87 * expand(t / .44), .47 * gain * fade(t, .04, .48), 0, 0, 3.5);
}

const styles = {
    expand: (t) => [wave(t)],
    pulse: (t) => [
        wave(t),
        disk('Core', 23 + 13 * expand(t / .14), .98 * smooth((t + .03) / .08) * fade(t, .075, .22), 0, 0, 2.5),
    ],
    ring(t) {
        const growth = expand(t / .48);
        const outer = 26 + 74 * growth;
        const inner = Math.max(0, outer - (32 - 16 * growth)) * smooth((t - .034) / .11);
        const alpha = smooth((t + .029) / .077) * fade(t, .12, .48);
        return [{ ...disk('Ring', outer, .99 * alpha, 0, 0, 2.7), hole: 2 * inner }];
    },
    spark(t) {
        const distance = 25 + 72 * expand(t / .40);
        const alpha = smooth((t - .027) / .075) * fade(t, .13, .43);
        const length = 13 + 19 * Math.sin(Math.PI * clamp((t - .025) / .42));
        const rays = [[1, 0], [0, 1], [-1, 0], [0, -1]].map(([x, y], i) => ({
            name: `Ray${i + 1}`, x: x * distance, y: y * distance,
            width: x ? length : 11, height: y ? length : 11, alpha, edge: 2, rectangle: true, rounded: true,
        }));
        const side = Math.SQRT2 * (18 + 15 * expand(t / .11));
        const center = smooth((t + .028) / .075) * fade(t, .068, .25);
        return [...rays, { ...disk('Diamond', side / 2, center, 0, 0, 2.1), rectangle: true, angle: 45 }];
    },
    burst(t) {
        const center = smooth((t + .025) / .065) * fade(t, .035, .16);
        const distance = 20 + 83 * expand((t - .025) / .40);
        const gain = smooth((t - .023) / .075);
        const drops = Array.from({ length: 7 }, (_, i) => {
            const angle = 2 * Math.PI * i / 7 - Math.PI / 2;
            const stagger = (i % 3) * .025;
            const radius = (8 + 5.5 * Math.sin(Math.PI * clamp((t - .025) / .41))) * (i % 2 ? .7 : 1);
            return disk(`Drop${i + 1}`, radius, gain * fade(t, .1 + stagger, .385 + stagger),
                Math.cos(angle) * distance, Math.sin(angle) * distance, 1.8);
        });
        return [disk('Core', 19 + 14 * expand(t / .12), center, 0, 0, 2.5), ...drops];
    },
};

function clickLayers(style, variant, progress, color) {
    const rgb = color.slice(1).match(/../gu).map((part) => parseInt(part, 16));
    const elapsed = clamp(progress) * (variant === 'long' ? .9 : .6);
    // Pause on the contact pose for a long press, then play the same release.
    const time = variant === 'long' ? Math.min(elapsed, .05) + Math.max(0, elapsed - .35) : elapsed;
    return styles[normalizeClickStyle(style)](time).flatMap(({ edge, ...shape }) => [{
        ...shape, name: `${shape.name}Edge`, width: shape.width + 2 * edge, height: shape.height + 2 * edge,
        alpha: .78 * shape.alpha, color: ink,
        ...(shape.hole === undefined ? {} : { hole: Math.max(0, shape.hole - 2 * edge) }),
    }, { ...shape, color: rgb }]);
}

module.exports = { clickScale, clickTiming, clickLayers };
