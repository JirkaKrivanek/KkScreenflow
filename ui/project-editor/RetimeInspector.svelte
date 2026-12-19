<script>
    import EventIcon from './EventIcon.svelte';
    import EventNumber from './EventNumber.svelte';
    import { framesForDuration } from './source-time.mjs';
    import retime from '../../src/retime-event.cjs';

    const { freezeLimits, clipSpeed, isFreeze, isCut, retimeSourceLimits, retimeSourceEnd } = retime;
    let { event, events, clock, text, busy, choosing = false, onEdit } = $props();
    let bounds = $derived(retimeSourceLimits(event, events, clock?.count));
    let rejected = $state(null);
    const modeId = $props.id();
    const modeError = $derived(rejected?.events === events && rejected?.mode === event.mode);

    const toSeconds = (milliseconds) => milliseconds / 1000;
    const toMilliseconds = (seconds) => Math.round(seconds * 1000);
    const formatDuration = (frames) => clock
        ? Number((clock.boundary(event.frame + frames) - clock.position(event.frame)).toFixed(3)) : 0;
    const parseDuration = (seconds) => clock && bounds.maxDuration >= 1
        ? framesForDuration(clock, event.frame, seconds, bounds.maxDuration) : event.durationFrames;

    async function changeMode(mode) {
        if (!choosing && mode === event.mode) return;
        const previous = { events, mode: event.mode };
        rejected = await onEdit({ mode }) ? null : previous;
    }
</script>

<div class="form">
    <div class="mode-field">
        <span id={modeId}>{text.retimeMode}</span>
        <div class="modes" role="group" aria-labelledby={modeId}>
            {#each ['slowdown', 'freeze', 'cut'] as mode}
                <button class="button secondary mode" type="button" aria-pressed={choosing ? undefined : mode === event.mode}
                    data-type={mode} disabled={busy || !clock || (choosing && mode !== 'cut')} onclick={() => changeMode(mode)}>
                    <EventIcon type={mode} size={15} />{text.eventTypes[mode]}
                </button>
            {/each}
        </div>
        {#if modeError}<p class="warning" role="status">{text.retimeModeUnavailable}</p>{/if}
    </div>

    {#if !choosing}
    <EventNumber label={text.sourceFrame} min={bounds.first + 1} max={bounds.last + 1}
        value={event.frame + 1} disabled={!clock || bounds.first > bounds.last}
        onChange={(value) => onEdit({ frame: value - 1 })} />

    {#if isFreeze(event)}
        <EventNumber label={text.freezeDuration} min={freezeLimits.min} max={freezeLimits.max} step={100}
            inputStep={0.001} value={event.durationMs} format={toSeconds} parse={toMilliseconds}
            onChange={(durationMs) => onEdit({ durationMs })} />
    {:else}
        <EventNumber label={text.slowdownDuration} min={1} max={bounds.maxDuration} inputStep={0.001} coarseDragStep={1}
            value={event.durationFrames} format={formatDuration} parse={parseDuration}
            disabled={!clock || bounds.maxDuration < 1} onChange={(durationFrames) => onEdit({ durationFrames })} />
        {#if !isCut(event)}<EventNumber label={text.clipSpeed} min={clipSpeed.min} max={clipSpeed.max} value={event.speed}
            onChange={(speed) => onEdit({ speed })} />{/if}
    {/if}

    {#if clock && (event.frame >= clock.count || retimeSourceEnd(event) > clock.count)}
        <p class="warning">{isFreeze(event) ? text.eventOutsideClip : text.rangeOutsideClip}</p>
    {/if}
    {/if}
</div>

<style>
    .form, .mode-field { display: grid; min-width: 0; gap: 8px; }
    .mode-field { color: var(--muted); font-size: 12px; gap: 3px; }
    .modes { display: flex; flex-wrap: wrap; gap: 4px; }
    .mode { min-height: 31px; padding: 3px 7px; gap: 5px; font-size: 12px; }
    .mode :global(svg) { color: var(--event-color); }
    .mode[aria-pressed='true'] { background: var(--selection); border-color: var(--accent-text); }
    .warning { margin: 0; color: var(--warning-text); font-size: 12px; }
</style>
