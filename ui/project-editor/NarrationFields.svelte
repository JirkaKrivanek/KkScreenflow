<script>
    import { onDestroy } from 'svelte';
    import EventNumber from './EventNumber.svelte';
    import projectEvents from '../../src/project-event.cjs';
    import narrationEvents from '../../src/narration-events.cjs';

    const { sourceRangeLimits } = projectEvents;
    const { voiceoverTextLimit } = narrationEvents;

    let { event, clock, text, onEdit } = $props();
    const voiceoverId = $props.id();
    let bounds = $derived(sourceRangeLimits(event, [], clock?.count));
    let draft;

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

<div class="field">
    <label for={voiceoverId}>{text.voiceoverText}</label>
    <textarea id={voiceoverId} maxlength={voiceoverTextLimit} rows="5" value={event.text}
        oninput={(input) => draft = input.currentTarget.value} onchange={saveText}></textarea>
</div>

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
</style>
