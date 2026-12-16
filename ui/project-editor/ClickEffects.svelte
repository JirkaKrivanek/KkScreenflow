<script>
    import clickAnimation from '../../src/click-animation.cjs';
    import { displayPoint } from './event-layout.mjs';

    let { pulses, bounds, raster, transform } = $props();
    const displayedWidth = $derived(bounds.width * (transform?.factor ?? 1));
    const scale = $derived(Math.min(raster.width, raster.height) * clickAnimation.clickScale * displayedWidth / raster.width);
    const groups = $derived.by(() => {
        const byEvent = new Map();
        for (const pulse of pulses) {
            if (!byEvent.has(pulse.eventId)) byEvent.set(pulse.eventId, []);
            byEvent.get(pulse.eventId).push(pulse);
        }
        return [...byEvent.values()];
    });

    function fill(layer, size) {
        const color = `rgb(${layer.color.join(' ')})`;
        if (!layer.hole) return color;
        const radius = layer.hole * size / 2;
        return `radial-gradient(circle, transparent ${Math.max(0, radius - .5)}px, ${color} ${radius + .5}px)`;
    }
</script>

{#each groups as group (group[0].eventId)}
    {@const { point, appearance } = group[0]}
    {#if point.x < raster.width && point.y < raster.height && appearance.alpha > 0}
        {@const center = displayPoint(point, bounds, raster, transform)}
        {@const size = scale * appearance.size / 100}
        {@const blur = appearance.softEdge ? `blur(${appearance.softEdge * displayedWidth / 2}px)` : undefined}
        <div class="click-group" aria-hidden="true" style:opacity={appearance.alpha / 100}>
            {#each group as pulse (pulse.id)}
                {#each pulse.layers as layer (layer.name)}
                    {#if layer.alpha > 0}
                        <span class="click-effect"
                            style:left={`${center.x + layer.x * size}px`} style:top={`${center.y + layer.y * size}px`}
                            style:width={`${layer.width * size}px`} style:height={`${layer.height * size}px`}
                            style:opacity={layer.alpha} style:background={fill(layer, size)} style:filter={blur}
                            style:border-radius={layer.rectangle && !layer.rounded ? '0' : '999px'}
                            style:rotate={`${layer.angle ?? 0}deg`}></span>
                    {/if}
                {/each}
            {/each}
        </div>
    {/if}
{/each}

<style>
    .click-group, .click-effect { position: absolute; pointer-events: none; }
    .click-group { inset: 0; }
    .click-effect { translate: -50% -50%; }
</style>
