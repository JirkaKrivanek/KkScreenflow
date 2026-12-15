<script>
    import PanelDivider from '../components/PanelDivider.svelte';
    import { dividerSize, measureEditorLayout } from './panel-layout.mjs';

    let { layout, onLayoutChange, text, eventsPane, previewPane, inspectorPane, timelinePane } = $props();
    let width = $state(0);
    let height = $state(0);
    let draft = $state.raw(null);
    const sizes = $derived(measureEditorLayout(width, height, draft ?? layout));

    function resize(field, value, finished) {
        const next = { ...layout, [field]: value };
        if (!sizes.compact && (field === 'eventWidth' || field === 'inspectorWidth')) {
            const other = field === 'eventWidth' ? 'inspectorWidth' : 'eventWidth';
            next[other] = field === 'eventWidth' ? sizes.inspector : sizes.events;
        }
        if (finished) {
            draft = null;
            void onLayoutChange(next);
        } else {
            draft = next;
        }
    }

    function cancel() { draft = null; }
</script>

<div class="editor-workspace" bind:clientWidth={width} bind:clientHeight={height}
    style:--events-width={`${sizes.events}px`} style:--inspector-width={`${sizes.inspector}px`}
    style:--timeline-height={`${sizes.timeline}px`} style:--divider-size={`${dividerSize}px`}>
    <div class="workspace" class:compact={sizes.compact}>
        <div class="events">{@render eventsPane()}</div>
        <div class="events-divider">
            {#if sizes.compact}
                <PanelDivider axis="x" label={text.resizeEvents} value={sizes.events}
                    min={sizes.eventsMin} max={sizes.compactEventsMax}
                    onChange={(size, finished) => resize('compactEventWidth', size, finished)} onCancel={cancel} />
            {:else}
                <PanelDivider axis="x" label={text.resizeEvents} value={sizes.events}
                    min={sizes.eventsMin} max={sizes.eventsMax}
                    onChange={(size, finished) => resize('eventWidth', size, finished)} onCancel={cancel} />
            {/if}
        </div>
        <div class="preview">{@render previewPane()}</div>
        {#if !sizes.compact}
            <div class="inspector-divider">
                <PanelDivider axis="x" label={text.resizeInspector} value={sizes.inspector} reverse
                    min={sizes.inspectorMin} max={sizes.inspectorMax}
                    onChange={(size, finished) => resize('inspectorWidth', size, finished)} onCancel={cancel} />
            </div>
        {/if}
        <div class="inspector">{@render inspectorPane()}</div>
    </div>
    <PanelDivider axis="y" label={text.resizeTimeline} value={sizes.timeline} reverse
        min={sizes.timelineMin} max={sizes.timelineMax}
        onChange={(size, finished) => resize('timelineHeight', size, finished)} onCancel={cancel} />
    <div class="timeline-pane">{@render timelinePane()}</div>
</div>

<style>
    .editor-workspace, .workspace { display: grid; min-width: 0; min-height: 0; }
    .editor-workspace { grid-template-rows: minmax(0, 1fr) var(--divider-size) var(--timeline-height); }
    .workspace {
        grid-template-columns: var(--events-width) var(--divider-size) minmax(0, 1fr) var(--divider-size) var(--inspector-width);
        grid-template-rows: minmax(0, 1fr);
    }
    .workspace.compact {
        grid-template-columns: var(--events-width) var(--divider-size) minmax(0, 1fr);
        grid-template-rows: minmax(0, 1fr) min(48%, 150px);
        row-gap: 6px;
    }
    .compact .preview { grid-column: 1 / -1; grid-row: 1; }
    .compact .events, .compact .events-divider, .compact .inspector { grid-row: 2; }
    .workspace > div, .timeline-pane { min-width: 0; min-height: 0; }
    .events-divider, .inspector-divider { display: grid; }
</style>
