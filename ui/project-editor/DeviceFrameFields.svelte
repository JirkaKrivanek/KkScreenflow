<script>
    import EventNumber from './EventNumber.svelte';
    import deviceFrames from '../../src/device-frame.cjs';

    let { frame, text, disabled, onEdit, onChooseColor } = $props();
    const { contentScaleRange, deviceFrameLimits } = deviceFrames;
</script>

{#snippet measure(field)}
    <EventNumber label={text[field]} min={0} max={deviceFrameLimits[field]} step={0.05} inputStep={0.01}
        value={frame[field]} {disabled} onChange={(value) => onEdit(field, value)} />
{/snippet}

{#snippet color(field)}
    <button class="button secondary color" type="button" aria-haspopup="dialog" {disabled}
        onclick={(event) => onChooseColor(field, event.currentTarget)}>
        <span class="swatch" style:--swatch={frame[field]} aria-hidden="true"></span>
        <span>{text[field]} <small>{frame[field]}</small></span>
    </button>
{/snippet}

<div class="frame-fields">
    <EventNumber label={text.contentScale} min={contentScaleRange.min} max={contentScaleRange.max}
        step={0.1} inputStep={0.01} value={frame.contentScale} {disabled}
        onChange={(value) => onEdit('contentScale', value)} />
    <label class="enabled">
        <input type="checkbox" checked={frame.enabled} {disabled}
            onchange={(event) => onEdit('enabled', event.currentTarget.checked)} />
        <span>{text.enabled}</span>
    </label>
    <p>{text.units}</p>
    <fieldset>
        <legend>{text.bezel}</legend>
        {@render measure('bezelWidth')}
        {@render color('bezelColor')}
        {@render measure('outerRadius')}
        {@render measure('innerRadius')}
    </fieldset>
    <fieldset>
        <legend>{text.outerLine}</legend>
        {@render measure('outerLineWidth')}
        {@render color('outerLineColor')}
    </fieldset>
    <fieldset>
        <legend>{text.innerLine}</legend>
        {@render measure('innerLineWidth')}
        {@render color('innerLineColor')}
    </fieldset>
</div>

<style>
    .frame-fields { display: grid; gap: 12px; }
    .enabled { display: flex; align-items: flex-start; gap: 6px; font-size: 13px; font-weight: 650; }
    .enabled input { margin: 3px 0 0; accent-color: var(--accent); }
    p { margin: -5px 0 0; font-size: 12px; color: var(--muted); }
    fieldset { display: grid; min-width: 0; gap: 7px; padding: 5px 8px 8px; margin: 0; border: 1px solid var(--border); border-radius: var(--radius-control); }
    legend { padding-inline: 3px; font-size: 13px; font-weight: 680; }
    .color { display: flex; justify-content: flex-start; min-height: 31px; min-width: 0; padding: 4px 5px; gap: 6px; text-align: start; font-size: 12px; }
    .swatch { width: 16px; height: 16px; flex: none; border: 1px solid var(--border-strong); border-radius: 4px; background: var(--swatch); }
    small { display: block; color: var(--muted); font: 10px ui-monospace, monospace; }
</style>
