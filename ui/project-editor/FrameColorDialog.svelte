<script>
    import { tick } from 'svelte';
    import StandardDialog from '../components/dialogs/StandardDialog.svelte';
    import ActionIcon from '../components/ActionIcon.svelte';
    import IconTabs from '../components/IconTabs.svelte';
    import deviceFrames from '../../src/device-frame.cjs';
    import preferences from '../../src/preferences-config.cjs';
    import { hexToRgb, isRgbChannel, pencilColors, presetColors, rgbToHex } from './frame-color.mjs';

    let { title, value, projectColors, tab, onTabChange, text, labels, onResult } = $props();
    let hexDraft = $state();
    let lastValid = $state();
    let rgbDraft = $state.raw(null);
    let confirmedColor;

    const id = $props.id();
    const hexErrorId = `${id}-hex-error`;
    const rgbErrorId = `${id}-rgb-error`;
    const icons = { palettes: 'palette', pencils: 'edit', rgb: 'sliders' };
    const tabs = $derived(preferences.frameColorTabs.map((key) => ({ id: key, icon: icons[key], label: text.tabs[key] })));
    const existing = $derived([...new Set(projectColors)]);
    const entered = $derived(hexDraft ?? value);
    const color = $derived(deviceFrames.readFrameColor(entered));
    const preview = $derived(lastValid ?? value);
    const rgb = $derived(hexToRgb(preview));
    const channels = $derived(rgbDraft ?? rgb.map(String));
    const invalidRgb = $derived(channels.some((channel) => !isRgbChannel(channel)));

    async function applySwatch(hex, button) {
        hexDraft = hex;
        lastValid = hex;
        rgbDraft = null;
        await tick();
        button.form?.requestSubmit();
    }

    function confirm() {
        confirmedColor = color;
        return Boolean(confirmedColor);
    }

    function enterHex(event) {
        hexDraft = event.currentTarget.value;
        const valid = deviceFrames.readFrameColor(hexDraft);
        if (valid) lastValid = valid;
        rgbDraft = null;
    }

    function enterChannel(index, value) {
        const updated = channels.with(index, value);
        rgbDraft = updated;
        if (updated.every(isRgbChannel)) {
            hexDraft = rgbToHex(updated);
            lastValid = hexDraft;
        }
    }

    function gradient(index) {
        return `linear-gradient(90deg, ${rgbToHex(rgb.with(index, 0))}, ${rgbToHex(rgb.with(index, 255))})`;
    }

    function selectTab(next) {
        if (next === tab) return;
        rgbDraft = null;
        onTabChange(next);
    }
</script>

{#snippet chip(swatch, name)}
    {@const label = name ? `${name} · ${swatch}` : swatch}
    <button type="button" class="swatch" aria-pressed={color === swatch && !invalidRgb}
        aria-label={label} title={label} style:--swatch={swatch}
        onclick={(event) => applySwatch(swatch, event.currentTarget)}>
        {#if name}
            <span class="pencil" aria-hidden="true"><span></span></span>
        {:else}
            <span class="sample" aria-hidden="true"></span>
        {/if}
        {#if color === swatch && !invalidRgb}
            <span class="check" aria-hidden="true"><ActionIcon type="check" /></span>
        {/if}
    </button>
{/snippet}

{#snippet swatches(colors)}
    <div class="swatches">
        {#each colors as swatch (swatch)}
            {@render chip(swatch)}
        {/each}
    </div>
{/snippet}

<StandardDialog kind="form" {title} {labels} closeOnDim disabled={!color || invalidRgb}
    beforeConfirm={confirm} onResult={({ action }) => onResult(action === 'ok' ? confirmedColor : undefined)}>
    {#snippet fields()}
        <div class="picker-layout">
            <IconTabs {id} label={title} {tabs} selected={tab} onSelect={selectTab} showLabels />
            {#each tabs as item (item.id)}
                <div class="mode" id={`${id}-panel-${item.id}`} role="tabpanel"
                    aria-labelledby={`${id}-tab-${item.id}`} hidden={tab !== item.id}>
                    {#if item.id === 'palettes'}
                        <fieldset>
                            <legend>{text.project}</legend>
                            {@render swatches(existing)}
                        </fieldset>
                        <fieldset>
                            <legend>{text.presets}</legend>
                            {@render swatches(presetColors)}
                        </fieldset>
                    {:else if item.id === 'pencils'}
                        <div class="pencils">
                            {#each pencilColors as [name, swatch] (name)}
                                {@render chip(swatch, text.pencilNames?.[name] ?? name)}
                            {/each}
                        </div>
                    {:else}
                        {#each text.channels as label, index (index)}
                            <div class="channel">
                                <label for={`${id}-channel-${index}`}>{label}</label>
                                <input type="range" min="0" max="255" step="1" aria-label={label}
                                    value={isRgbChannel(channels[index]) ? Number(channels[index]) : rgb[index]}
                                    style:--track={gradient(index)} data-shortcut-scope="native"
                                    oninput={(event) => enterChannel(index, event.currentTarget.value)} />
                                <input type="text" id={`${id}-channel-${index}`} value={channels[index]}
                                    maxlength="3" inputmode="numeric" autocomplete="off"
                                    aria-invalid={!isRgbChannel(channels[index])}
                                    aria-describedby={isRgbChannel(channels[index]) ? undefined : rgbErrorId}
                                    oninput={(event) => enterChannel(index, event.currentTarget.value)} />
                            </div>
                        {/each}
                        {#if invalidRgb}<p id={rgbErrorId}>{text.invalidChannel}</p>{/if}
                    {/if}
                </div>
            {/each}
            <div class="current">
                <span class="preview" style:--swatch={preview} aria-hidden="true"></span>
                <label for={`${id}-hex`}>{text.hex}</label>
                <input id={`${id}-hex`} type="text" value={entered} maxlength={7} spellcheck="false" autocomplete="off"
                    aria-invalid={!color} aria-describedby={color ? undefined : hexErrorId} oninput={enterHex} />
                {#if !color}<p id={hexErrorId}>{text.invalidHex}</p>{/if}
            </div>
        </div>
    {/snippet}
</StandardDialog>

<style>
    .picker-layout { display: grid; gap: 14px; }
    .mode:not([hidden]) {
        display: grid;
        align-content: start;
        gap: 12px;
        block-size: clamp(122px, calc(100dvh - 274px), 232px);
        overflow-y: auto;
        padding: 4px;
        scrollbar-width: thin;
        overscroll-behavior: contain;
    }
    fieldset { min-width: 0; border: 0; padding: 0; margin: 0; }
    legend, label { color: var(--muted); font-size: 13px; font-weight: 600; }
    legend { margin-bottom: 5px; padding: 0; }
    .swatches { display: grid; grid-template-columns: repeat(auto-fill, minmax(32px, 1fr)); gap: 4px; }
    .pencils { display: grid; grid-template-columns: repeat(12, minmax(0, 1fr)); gap: 3px 2px; }
    @media (max-width: 339px) {
        .pencils { grid-template-columns: repeat(8, minmax(0, 1fr)); }
    }
    .swatch {
        position: relative; display: grid; place-items: center; height: 34px; min-width: 0; padding: 3px;
        border: 1px solid transparent; border-radius: var(--radius-control); background: transparent; cursor: pointer;
    }
    .swatch:hover, .swatch[aria-pressed='true'] { background: var(--selection); border-color: var(--accent-text); }
    .sample, .preview {
        width: 100%; height: 100%; border: 1px solid var(--border-strong); border-radius: 5px; background: var(--swatch);
    }
    .pencils .swatch { height: clamp(24px, calc((100dvh - 300px) / 4), 52px); padding: 2px; }
    .pencil {
        position: relative;
        width: clamp(9px, 60%, 18px);
        height: 100%;
        border-radius: 0 0 24% 24% / 0 0 8% 8%;
        clip-path: polygon(45% 0, 55% 0, 100% 33%, 100% 100%, 0 100%, 0 33%);
        background: repeating-linear-gradient(86deg, #89522429 0 1px, transparent 1px 3px),
            linear-gradient(90deg, #eed2a2, #edbe84 58%, #ab7347);
    }
    .pencil::before {
        content: '';
        position: absolute;
        inset: 0 0 auto;
        height: 14%;
        background: linear-gradient(90deg, #fff4, transparent 53%, #0005), var(--swatch);
        border-radius: 0 0 45% 45%;
    }
    .pencil span {
        position: absolute;
        inset: 30% 0 0;
        clip-path: polygon(0 5%, 10% 1%, 20% 1%, 29% 7%, 40% 2%, 53% 0, 67% 1%, 76% 7%, 88% 1%, 96% 2%, 100% 5%, 100% 100%, 0 100%);
        background: linear-gradient(90deg, #fff6, #fff3 26%, #fffa 28%, transparent 31% 73%, #0004 77%, #0007),
            var(--swatch);
        box-shadow: inset 0 -2px #0006, inset 0 -3px #ffffff42, inset 1px 0 #ffffff35;
    }
    .check {
        position: absolute; inset: auto 1px 1px auto; display: grid; place-items: center;
        border-radius: 50%; width: 15px; height: 15px; background: var(--surface); color: var(--text);
    }
    .check :global(svg) { width: 12px; height: 12px; }
    .current {
        display: grid; grid-template-columns: 38px auto minmax(0, 1fr); align-items: center; gap: 7px;
        padding-top: 12px; border-top: 1px solid var(--border);
    }
    .preview { height: 34px; }
    .channel { display: grid; grid-template-columns: 5.2em minmax(0, 1fr) 4em; align-items: center; gap: 8px; }
    input[type='text'] {
        min-width: 0; width: 100%; padding: 7px 8px; border: 1px solid var(--border-strong);
        border-radius: var(--radius-control); background: var(--canvas); color: var(--text); font: 14px ui-monospace, monospace;
    }
    .channel input[type='text'] { text-align: end; }
    input[type='text'][aria-invalid='true']:not(:focus) { border-color: var(--error-text); }
    input[type='range'] { appearance: none; width: 100%; margin: 0; height: 28px; background: transparent; cursor: pointer; }
    input[type='range']::-webkit-slider-runnable-track {
        height: 8px; border-radius: 5px; background: var(--track); border: 1px solid var(--border-strong);
    }
    input[type='range']::-webkit-slider-thumb {
        appearance: none; width: 16px; height: 16px; margin-top: -5px;
        border: 1px solid var(--border-strong); border-radius: 50%; background: var(--text);
    }
    p { grid-column: 1 / -1; margin: 0; font-size: 12px; color: var(--error-text); }
    @media (max-height: 480px) {
        .picker-layout { gap: 4px; }
        .mode:not([hidden]) { gap: 6px; block-size: clamp(120px, calc(100dvh - 280px), 200px); }
        .current { padding-top: 4px; }
        .current input { padding-block: 5px; }
        .preview { height: 29px; }
    }
</style>
