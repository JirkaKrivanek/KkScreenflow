<script>
    import EventNumber from './EventNumber.svelte';
    import EventPointFields from './EventPointFields.svelte';
    import { framesForDuration } from './source-time.mjs';
    import zoomEvents from '../../src/zoom-event.cjs';

    const { minZoomScale, zoomLimits, zoomOutputLimits } = zoomEvents;

    let { event, events, clock, raster, text, onEdit, onScalePreview } = $props();
    let limits = $derived.by(() => {
        if (!clock?.picture) return zoomLimits(event, events, clock?.count);
        const { start, first, end, previous } = zoomOutputLimits(event, events, clock.picture);
        return { first: clock.picture.fromOutput(first).frame, last: clock.picture.fromOutput(end - event.durationFrames).frame,
            maxDuration: end - start, from: previous?.scale ?? minZoomScale };
    });
    const formatDuration = (frames) => clock ? Number((clock.picture ? frames / clock.fps
        : clock.boundary(event.frame + frames) - clock.position(event.frame)).toFixed(3)) : 0;
    const parseDuration = (seconds) => clock && limits.maxDuration >= 1
        ? clock.picture ? Math.min(limits.maxDuration, Math.max(1, Math.round(seconds * clock.fps)))
            : framesForDuration(clock, event.frame, seconds, limits.maxDuration) : event.durationFrames;
</script>

<div class="form zoom-inspector">
    <EventNumber label={text.sourceFrame} min={limits.first + 1} max={limits.last + 1}
        value={event.frame + 1} disabled={!clock || limits.first > limits.last}
        onChange={(value) => onEdit({ frame: value - 1 })} />
    <EventPointFields point={event.point} {raster} onEdit={(point) => onEdit({ point })} />
    <EventNumber label={text.targetScale} min={minZoomScale} max={Number.MAX_SAFE_INTEGER} value={event.scale}
        onChange={(scale) => onEdit({ scale })} onPreview={onScalePreview} />
    <EventNumber label={text.transitionDuration} min={1} max={limits.maxDuration} inputStep={0.001} coarseDragStep={1}
        value={event.durationFrames} format={formatDuration} parse={parseDuration}
        disabled={!clock || limits.maxDuration < 1} onChange={(durationFrames) => onEdit({ durationFrames })} />
    <div class="curve">
        <span>{text.zoomEase}</span>
        <svg viewBox="0 0 120 30" preserveAspectRatio="none" aria-hidden="true">
            <path d={event.scale === limits.from ? 'M2 15 H118' : 'M2 25 C58 25 62 5 118 5'}
                transform={event.scale >= limits.from ? undefined : 'translate(0 30) scale(1 -1)'} />
        </svg>
        <span>{limits.from} % → {event.scale} %</span>
    </div>
    {#if clock && (clock.picture ? event.durationFrames > limits.maxDuration : event.frame + event.durationFrames > clock.count)}
        <p class="warning">{text.eventOutsideClip}</p>
    {:else if raster && (event.point.x >= raster.width || event.point.y >= raster.height)}
        <p class="warning">{text.pointOutsideClip}</p>
    {/if}
</div>

<style>
    .form { display: grid; gap: 8px; }
    .curve {
        display: grid;
        gap: 4px;
        padding: 7px;
        border: 1px solid var(--border);
        border-radius: var(--radius-control);
        color: var(--muted);
        font-size: 11px;
    }
    .curve svg { display: block; width: 100%; height: 24px; }
    .curve path { fill: none; stroke: var(--accent-text); stroke-width: 2; vector-effect: non-scaling-stroke; }
    .warning { margin: 0; color: var(--warning-text); font-size: 13px; }
</style>
