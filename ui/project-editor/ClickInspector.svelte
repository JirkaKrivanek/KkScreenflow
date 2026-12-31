<script>
    import clickEventModel from '../../src/click-event.cjs';
    import EventNumber from './EventNumber.svelte';
    import EventPointFields from './EventPointFields.svelte';
    const { clickVariants } = clickEventModel;

    let { event, clock, raster, text, dialogs, disabled, onEdit } = $props();
</script>

<div class="form">
    <label>
        <span>{text.clickType}</span>
        <select value={event.variant} {disabled}
            onchange={(change) => onEdit({ variant: change.currentTarget.value })}>
            {#each clickVariants as variant (variant)}
                <option value={variant}>{text.clickVariants[variant]}</option>
            {/each}
        </select>
    </label>
    <label>
        <span>{text.showClick}</span>
        <select value={event.showClick === false ? 'no' : 'yes'} {disabled}
            onchange={async (change) => {
                const select = change.currentTarget;
                await onEdit({ showClick: select.value === 'yes' });
                select.value = event.showClick === false ? 'no' : 'yes';
            }}>
            <option value="yes">{dialogs.yes}</option>
            <option value="no">{dialogs.no}</option>
        </select>
    </label>
    <EventNumber label={text.sourceFrame} min={1} max={clock?.count} value={event.frame + 1} disabled={disabled || !clock}
        onChange={(value) => onEdit({ frame: value - 1 })} />
    <EventPointFields point={event.point} {raster} onEdit={(point) => onEdit({ point })} />
    {#if clock && event.frame >= clock.count}
        <p class="warning">{text.eventOutsideClip}</p>
    {:else if raster && (event.point.x >= raster.width || event.point.y >= raster.height)}
        <p class="warning">{text.pointOutsideClip}</p>
    {/if}
</div>

<style>
    .form { display: grid; gap: 8px; }
    label { display: grid; gap: 3px; color: var(--muted); font-size: 12px; }
    select {
        min-width: 0;
        width: 100%;
        min-height: 29px;
        padding: 4px 6px;
        border: 1px solid var(--border-strong);
        border-radius: var(--radius-control);
        background: var(--canvas);
        color: var(--text);
        font: 13px system-ui, sans-serif;
    }
    .warning { margin: 0; font-size: 13px; color: var(--warning-text); }
</style>
