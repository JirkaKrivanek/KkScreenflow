<script>
    import EditorPanel from './EditorPanel.svelte';
    import EventIcon from './EventIcon.svelte';
    import { formatSourceTime } from './source-time.mjs';
    import { compareEvents, eventLabel, eventAppearance } from './event-layout.mjs';

    let { events, selectedIds, clock, text, canAdd, canAddZoom, onAdd, onSelect, onDeselect, warnings, aiReady } = $props();
    let sorted = $derived([...events].sort(compareEvents));
    let addButtons = $derived([
        { type: 'click', label: text.addClickShort, appearance: 'click' },
        ...['zoom', 'voiceover', 'retime'].map((type) => ({ type, label: text.eventTypes[type], appearance: type === 'retime' ? 'slowdown' : type })),
    ]);
</script>

<EditorPanel title={text.events} scroll onBlankClick={onDeselect}>
    {#snippet actions()}
        <div class="add-row" role="group" aria-label={text.addEvent}>
            {#each addButtons as { type, label, appearance } (type)}
                <button class="button secondary add" type="button" data-type={appearance} disabled={!canAdd || (type === 'zoom' && !canAddZoom) || (type === 'voiceover' && !aiReady)}
                    onclick={() => onAdd(type)} title={label} aria-label={text.addNamedEvent(label)}>
                    <span class="icon"><EventIcon type={appearance} /></span>
                </button>
            {/each}
        </div>
    {/snippet}
    {#if sorted.length}
        <ul class="event-list">
            {#each sorted as event (event.id)}
                {@const warning = warnings.get(event.id)}
                {@const invalid = Boolean(warning)}
                {@const picked = selectedIds.has(event.id)}
                <li>
                    <button class="event-row" data-type={eventAppearance(event)} class:chosen={picked} class:invalid
                        title={warning} aria-pressed={picked}
                        type="button" onclick={() => onSelect(event)}>
                        {#if event.type === 'click' || event.type === 'zoom'}
                            <span class="event-glyph" aria-hidden="true"></span>
                        {:else}
                            <span class="icon"><EventIcon type={eventAppearance(event)} size={14} /></span>
                        {/if}
                        <span class="name">{eventLabel(event, text)}{#if invalid} · !{/if}</span>
                        <span class="time">{clock && event.frame < clock.count
                            ? formatSourceTime(clock.position(event.frame), 2)
                            : text.eventFrame(event.frame + 1)}</span>
                    </button>
                </li>
            {/each}
        </ul>
    {:else}
        <p class="empty">{text.emptyEvents}</p>
    {/if}
</EditorPanel>

<style>
    .add-row { display: flex; gap: 3px; flex-wrap: wrap; justify-content: flex-end; }
    .add { width: 27px; min-height: 27px; padding: 2px; }
    .icon { display: grid; place-items: center; color: var(--event-color, var(--accent-text)); }
    .event-list { display: grid; gap: 4px; padding: 0; margin: 0; list-style: none; }
    .event-row {
        display: grid;
        grid-template-columns: auto minmax(0, 1fr);
        align-items: center;
        gap: 2px 8px;
        width: 100%;
        padding: 5px 7px;
        border: 1px solid var(--border);
        border-radius: var(--radius-control);
        background: var(--canvas);
        color: var(--text);
        text-align: start;
        cursor: pointer;
    }
    .event-row:hover, .event-row.chosen { background: var(--selection); border-color: var(--accent-text); }
    .event-row.invalid { color: var(--error-text); --event-color: var(--error-text); border-color: var(--error-text); }
    .event-row:focus-visible { outline-offset: -2px; }
    .name { font-weight: 650; font-size: 13px; }
    .time { grid-column: 2; color: var(--muted); font-size: 11px; font-variant-numeric: tabular-nums; }
    .empty { margin: 0; color: var(--muted); font-size: 13px; }
</style>
