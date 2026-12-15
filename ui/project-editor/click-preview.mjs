const timings = {
    single: { offsets: [0], duration: .42 },
    double: { offsets: [0, .18], duration: .4 },
    long: { offsets: [0], duration: .85 },
};

export function clickPulsesAtFrame(clicks, clock, frame, retimeOffset = 0) {
    if (!clock || !clicks.length) return [];
    const time = clock.position(frame, retimeOffset);
    const pulses = [];
    for (const click of clicks) {
        if (click.frame > frame) continue;
        const { offsets, duration } = timings[click.variant];
        const elapsed = time - (clock.eventPosition?.(click) ?? clock.position(click.frame));
        for (const offset of offsets) {
            const progress = (elapsed - offset) / duration;
            if (progress >= 0 && progress < 1) {
                pulses.push({ id: `${click.id}/${offset}`, point: click.point, long: click.variant === 'long', progress });
            }
        }
    }
    return pulses;
}
