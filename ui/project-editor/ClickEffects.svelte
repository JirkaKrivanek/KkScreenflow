<script>
    import { displayPoint } from './event-layout.mjs';

    let { pulses, bounds, raster, transform } = $props();
</script>

{#each pulses as pulse (pulse.id)}
    {#if pulse.point.x < raster.width && pulse.point.y < raster.height}
        {@const point = displayPoint(pulse.point, bounds, raster, transform)}
        <span class="click-effect" class:long={pulse.long} aria-hidden="true"
            style:left={`${point.x}px`} style:top={`${point.y}px`} style:opacity={1 - pulse.progress}
            style:--pulse-scale={.8 + pulse.progress * (pulse.long ? .8 : 1.65)}></span>
    {/if}
{/each}

<style>
    .click-effect {
        position: absolute;
        width: 23px;
        height: 23px;
        border: 2px solid #ffdc92;
        border-radius: 50%;
        background: #ffc46b29;
        box-shadow: 0 0 0 1px #291b0e, inset 0 0 0 1px #291b0e;
        transform: translate(-50%, -50%) scale(var(--pulse-scale));
        pointer-events: none;
    }
    .click-effect.long { border-style: dashed; background: #ffc46b65; }
    @media (prefers-reduced-motion: reduce) {
        .click-effect { transform: translate(-50%, -50%); }
    }
</style>
