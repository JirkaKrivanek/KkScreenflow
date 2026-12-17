<script>
    import MediaPickerButton from '../components/MediaPickerButton.svelte';
    import EventNumber from './EventNumber.svelte';
    import config from '../../src/project-output.cjs';
    import deviceFrames from '../../src/device-frame.cjs';

    let { output, contentScale, text, disabled, onEdit, onScale, onChooseMedia } = $props();
    const { outputFormats, outputOrientations, outputRaster } = config;
    const { contentScaleRange } = deviceFrames;
    const raster = $derived(outputRaster(output));
</script>

{#snippet media(field, label, picker)}
    <section>
        <h3>{label}</h3>
        <MediaPickerButton label={output[field]?.name ?? picker.choose} title={output[field]?.name ?? picker.choose}
            clearLabel={picker.remove} {disabled} onChoose={(trigger) => onChooseMedia(field, trigger)}
            onClear={output[field] ? () => onEdit(field, null) : undefined} />
        {#if field !== 'background'}
            {@const musicField = field === 'intro' ? 'musicOverIntro' : 'musicOverOutro'}
            <label class="music-over-clip">
                <input type="checkbox" checked={output[musicField]} disabled={disabled || !output[field]}
                    onchange={(event) => onEdit(musicField, event.currentTarget.checked)} />
                <span>{text[musicField]}</span>
            </label>
        {/if}
    </section>
{/snippet}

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
    {@render media('background', text.background, text)}
    {@render media('intro', text.intro.title, text.intro)}
    {@render media('outro', text.outro.title, text.outro)}
</div>

<style>
    .output-fields { display: grid; gap: 12px; }
    label { display: grid; min-width: 0; gap: 3px; color: var(--muted); font-size: 12px; }
    select { min-width: 0; min-height: 31px; border: 1px solid var(--border-strong); border-radius: var(--radius-control);
        padding: 4px 6px; background: var(--canvas); color: var(--text); font: inherit; }
    output { margin-top: -7px; color: var(--muted); font-size: 11px; }
    section { display: grid; min-width: 0; gap: 8px; padding-top: 10px; border-top: 1px solid var(--border); }
    h3 { margin: 0; font-size: 13px; font-weight: 680; }
    .music-over-clip { display: flex; align-items: start; gap: 6px; font-weight: 650; }
    .music-over-clip input { margin: 3px 0 0; accent-color: var(--accent); }
</style>
