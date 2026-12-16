<script>
    import ActionIcon from '../components/ActionIcon.svelte';
    import EventNumber from './EventNumber.svelte';
    import config from '../../src/project-output.cjs';
    import deviceFrames from '../../src/device-frame.cjs';

    let { output, contentScale, text, disabled, onEdit, onScale, onChooseBackground } = $props();
    const { outputFormats, outputOrientations, outputRaster } = config;
    const { contentScaleRange } = deviceFrames;
    const raster = $derived(outputRaster(output));
</script>

<div class="output-fields">
    <label>
        <span>{text.format}</span>
        <select value={output.format} {disabled} onchange={(event) => onEdit('format', event.currentTarget.value)}>
            {#each outputFormats as format}<option value={format}>{text.formats[format]}</option>{/each}
        </select>
    </label>
    {#if output.format !== 'source'}
        <label>
            <span>{text.orientation}</span>
            <select value={output.orientation} {disabled} onchange={(event) => onEdit('orientation', event.currentTarget.value)}>
                {#each outputOrientations as orientation}
                    <option value={orientation}>{text.orientations[orientation]}</option>
                {/each}
            </select>
        </label>
        <output>{raster.width} × {raster.height} px</output>
    {/if}
    <EventNumber label={text.contentScale} min={contentScaleRange.min} max={contentScaleRange.max}
        step={0.1} inputStep={0.01} value={contentScale} {disabled} onChange={onScale} />
    <section>
        <h3>{text.background}</h3>
        <div class="source-row">
            <button type="button" class="button secondary source" aria-haspopup="dialog" {disabled}
                title={output.background?.name ?? text.choose} onclick={(event) => onChooseBackground(event.currentTarget)}>
                <span>{output.background?.name ?? text.choose}</span>
            </button>
            {#if output.background}
                <button type="button" class="remove" aria-label={text.remove} title={text.remove} {disabled}
                    onclick={() => onEdit('background', null)}><ActionIcon type="trash" /></button>
            {/if}
        </div>
    </section>
</div>

<style>
    .output-fields { display: grid; gap: 12px; }
    label { display: grid; min-width: 0; gap: 3px; color: var(--muted); font-size: 12px; }
    select { min-width: 0; min-height: 31px; border: 1px solid var(--border-strong); border-radius: var(--radius-control);
        padding: 4px 6px; background: var(--canvas); color: var(--text); font: inherit; }
    output { margin-top: -7px; color: var(--muted); font-size: 11px; }
    section { display: grid; min-width: 0; gap: 8px; padding-top: 10px; border-top: 1px solid var(--border); }
    h3 { margin: 0; font-size: 13px; font-weight: 680; }
    .source-row { display: flex; align-items: center; gap: 4px; min-width: 0; }
    .source { justify-content: flex-start; min-width: 0; min-height: 31px; padding: 4px 7px; font-size: 12px; }
    .source span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .remove { flex: none; display: grid; place-items: center; width: 25px; padding: 4px 0; border: 0; border-radius: 4px;
        color: var(--muted); background: transparent; cursor: pointer; }
    .remove:hover:enabled { color: var(--error-text); background: var(--selection); }
    .remove:disabled { opacity: .48; cursor: default; }
</style>
