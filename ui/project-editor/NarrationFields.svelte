<script>
    import { onDestroy } from 'svelte';
    import EventNumber from './EventNumber.svelte';
    import { framesForDuration } from './source-time.mjs';
    import projectEvents from '../../src/project-event.cjs';
    import narrationEvents from '../../src/narration-events.cjs';

    const { sourceRangeLimits, sourceSpan } = projectEvents;
    const { freezeLimits, slowdownSpeed, voiceoverTextLimit } = narrationEvents;

    let { event, clock, text, onEdit } = $props();
    const voiceoverId = $props.id();
    let bounds = $derived(sourceRangeLimits(event, [], clock?.count));
    let draft;

    const toSeconds = (milliseconds) => milliseconds / 1_000;
    const toMilliseconds = (seconds) => Math.round(seconds * 1_000);
    const formatDuration = (frames) => clock
        ? Number((clock.boundary(event.frame + frames) - clock.position(event.frame)).toFixed(3)) : 0;
    const parseDuration = (seconds) => clock && bounds.maxDuration >= 1
        ? framesForDuration(clock, event.frame, seconds, bounds.maxDuration) : event.durationFrames;

    function saveText() {
        const content = draft;
        draft = undefined;
        if (content !== undefined && content !== event.text) void onEdit({ text: content });
    }

    onDestroy(saveText);
</script>

<EventNumber label={text.sourceFrame} min={bounds.first + 1} max={bounds.last + 1}
    value={event.frame + 1} disabled={!clock || bounds.first > bounds.last}
    onChange={(value) => onEdit({ frame: value - 1 })} />

{#if event.type === 'voiceover'}
    <div class="field">
        <label for={voiceoverId}>{text.voiceoverText}</label>
        <textarea id={voiceoverId} maxlength={voiceoverTextLimit} rows="5" value={event.text}
            oninput={(input) => draft = input.currentTarget.value} onchange={saveText}></textarea>
    </div>
{:else if event.type === 'freeze'}
    <EventNumber label={text.freezeDuration} min={freezeLimits.min} max={freezeLimits.max} step={100}
        inputStep={0.001} value={event.durationMs} format={toSeconds} parse={toMilliseconds}
        onChange={(durationMs) => onEdit({ durationMs })} />
{:else if event.type === 'slowdown'}
    <EventNumber label={text.slowdownDuration} min={1} max={bounds.maxDuration} inputStep={0.001} coarseDragStep={1}
        value={event.durationFrames} format={formatDuration} parse={parseDuration}
        disabled={!clock || bounds.maxDuration < 1} onChange={(durationFrames) => onEdit({ durationFrames })} />
    <EventNumber label={text.slowdownSpeed} min={slowdownSpeed.min} max={slowdownSpeed.max} value={event.speed}
        onChange={(speed) => onEdit({ speed })} />
{/if}

{#if clock && event.frame + sourceSpan(event) > clock.count}
    <p class="warning">{event.type === 'slowdown' ? text.rangeOutsideClip : text.eventOutsideClip}</p>
{/if}

<style>
    .field { display: grid; min-width: 0; gap: 3px; color: var(--muted); font-size: 12px; }
    textarea {
        width: 100%;
        border: 1px solid var(--border-strong);
        border-radius: var(--radius-control);
        padding: 6px;
        resize: vertical;
        background: var(--canvas);
        color: var(--text);
        font: 13px/1.45 system-ui, sans-serif;
    }
    .warning { margin: 0; color: var(--warning-text); font-size: 13px; }
</style>
