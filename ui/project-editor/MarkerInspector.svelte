<script>
    import { onDestroy } from 'svelte';
    import EventNumber from './EventNumber.svelte';
    import ToggleSwitch from '../components/ToggleSwitch.svelte';
    import config from '../../src/project-markers.cjs';

    let { marker, clock, text, onEdit, onMove } = $props();
    const noteId = $props.id();
    let draft;

    function saveNote() {
        const note = draft;
        draft = undefined;
        if (note !== undefined && note !== marker.note) void onEdit({ note });
    }

    onDestroy(saveNote);
</script>

<div class="fields">
    <EventNumber label={text.sourceFrame} min={1} max={clock?.count ?? 1}
        value={marker.frame + 1} disabled={!clock} onChange={(value) => onMove(value - 1)} />
    <label for={noteId}>{text.markerNote}
        <input id={noteId} type="text" maxlength={config.markerNoteLimit} value={marker.note}
            oninput={(event) => draft = event.currentTarget.value} onblur={saveNote}
            onkeydown={(event) => { if (event.key === 'Enter' && !event.isComposing) event.currentTarget.blur(); }} />
    </label>
    <ToggleSwitch label={text.markerHighlight} checked={marker.highlighted} onChange={(highlighted) => onEdit({ highlighted })} />
</div>

<style>
    .fields { display: grid; gap: 12px; }
    label { display: grid; gap: 4px; color: var(--muted); font-size: 12px; }
    input {
        width: 100%;
        border: 1px solid var(--border-strong);
        border-radius: var(--radius-control);
        padding: 6px;
        background: var(--canvas);
        color: var(--text);
        font: 13px/1.45 system-ui, sans-serif;
    }
</style>
