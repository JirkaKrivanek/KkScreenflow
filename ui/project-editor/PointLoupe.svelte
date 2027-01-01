<script>
    import { loupeLayout, magnification, paintLoupe } from './point-loupe.mjs';

    let { video, bounds, canvasWidth, canvasHeight, x, y, transform, children } = $props();
    let canvas;
    const cx = $derived(bounds.left + x);
    const cy = $derived(bounds.top + y);
    const layout = $derived(loupeLayout(canvasWidth, canvasHeight, cx, cy));
    const pixels = $derived(Math.round(layout.size * window.devicePixelRatio));

    function draw() {
        paintLoupe(canvas, video, layout.size, bounds, x, y, transform);
    }

    $effect(draw);
    $effect(() => {
        const source = video;
        source.addEventListener('loadeddata', draw);
        source.addEventListener('seeked', draw);
        return () => {
            source.removeEventListener('loadeddata', draw);
            source.removeEventListener('seeked', draw);
        };
    });
</script>

<div class="loupe" aria-hidden="true" style:left={`${layout.left}px`} style:top={`${layout.top}px`}
    style:width={`${layout.size}px`} style:--scale={magnification}
    style:background-position={`${layout.size / 2 - cx * magnification}px ${layout.size / 2 - cy * magnification}px`}>
    <canvas bind:this={canvas} width={pixels} height={pixels}></canvas>
    {@render children(magnification)}
</div>

<style>
    .loupe {
        position: absolute;
        z-index: 1;
        aspect-ratio: 1;
        overflow: hidden;
        pointer-events: none;
        border-radius: var(--radius-control);
        box-shadow: 0 0 0 1px #fff, 0 0 0 2px #000, 0 3px 12px #0008;
        background-image: var(--checker);
        background-size: calc(var(--checker-size) * var(--scale)) calc(var(--checker-size) * var(--scale));
    }
    canvas { display: block; width: 100%; height: 100%; }
</style>
