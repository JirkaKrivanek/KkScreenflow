import clickAnimation from '../../src/click-animation.cjs';
import clickEvents from '../../src/click-event.cjs';
import clickAppearance from '../../src/click-appearance.cjs';

export function clickPulsesAtFrame(clicks, clock, frame, retimeOffset, projectStyle, projectAppearance, reduceMotion = false) {
    if (!clock || !clicks.length) return [];
    const fps = clock.fps || 30;
    const time = clock.position(frame, retimeOffset);
    const pulses = [];
    for (const click of clicks) {
        if (click.showClick === false || click.frame > frame) continue;
        const { offsets, length } = clickAnimation.clickTiming(click.variant, fps);
        const elapsed = (time - (clock.eventPosition?.(click) ?? clock.position(click.frame))) * fps;
        const appearance = clickAppearance.resolveClickAppearance(click, projectAppearance);
        for (const offset of offsets) {
            const progress = (elapsed - offset) / length;
            if (progress >= 0 && progress < 1) {
                const style = clickEvents.resolveClickStyle(click, projectStyle);
                const layers = clickAnimation.clickLayers(style, click.variant, progress, appearance.color);
                const pose = reduceMotion ? clickAnimation.clickLayers(style, 'single', .2, appearance.color) : layers;
                pulses.push({ id: `${click.id}/${offset / fps}`, eventId: click.id, point: click.point, progress, appearance,
                    layers: reduceMotion ? pose.map((layer, i) => ({ ...layer, alpha: layers[i].alpha })) : layers });
            }
        }
    }
    return pulses;
}
