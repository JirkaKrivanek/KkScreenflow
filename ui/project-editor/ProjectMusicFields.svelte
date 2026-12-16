<script>
    import ActionIcon from '../components/ActionIcon.svelte';
    import EventNumber from './EventNumber.svelte';
    import musicConfig from '../../src/project-music.cjs';

    let { music, text, disabled, onEdit, onChooseSource } = $props();
    const { musicLimits } = musicConfig;
</script>

{#snippet number(field, inactive = false)}
    <EventNumber label={text[field]} min={musicLimits[field][0]}
        max={field === 'duckedVolume' ? music.normalVolume : musicLimits[field][1]}
        value={music[field]} step={0.1} disabled={disabled || inactive}
        onChange={(value) => onEdit(field, value)} />
{/snippet}

<div class="music-fields">
    <section>
        <h3>{text.source}</h3>
        <div class="source-row">
            <button type="button" class="button secondary source" aria-haspopup="dialog" {disabled}
                title={music.source ? music.source.name + ' · ' + text.choose : text.choose}
                onclick={(event) => onChooseSource(event.currentTarget)}>
                <span>{music.source?.name ?? text.choose}</span>
            </button>
            {#if music.source}
                <button type="button" class="remove" aria-label={text.remove} title={text.remove} {disabled}
                    onclick={() => onEdit('source', null)}><ActionIcon type="trash" /></button>
            {/if}
        </div>
        {#if music.source?.duration}<small>{music.source.duration}</small>{/if}
        {@render number('fadeOut')}
    </section>
    <section>
        {@render number('normalVolume')}
        <label class="ducking">
            <input type="checkbox" checked={music.ducking} {disabled}
                onchange={(event) => onEdit('ducking', event.currentTarget.checked)} />
            <span>{text.ducking}</span>
        </label>
        {@render number('duckedVolume', !music.ducking)}
        <div class="timing">
            {@render number('attack', !music.ducking)}
            {@render number('release', !music.ducking)}
            {@render number('startOffset', !music.ducking)}
            {@render number('endOffset', !music.ducking)}
        </div>
    </section>
</div>

<style>
    .music-fields { container-type: inline-size; display: grid; gap: 12px; }
    section { display: grid; gap: 8px; min-width: 0; }
    section + section { padding-top: 10px; border-top: 1px solid var(--border); }
    h3 { margin: 0; font-size: 13px; font-weight: 680; }
    small { margin-top: -5px; color: var(--muted); font-size: 11px; }
    .source-row { display: flex; align-items: center; gap: 4px; min-width: 0; }
    .source { justify-content: flex-start; min-width: 0; min-height: 31px; padding: 4px 7px; font-size: 12px; }
    .source span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .remove { flex: none; display: grid; place-items: center; width: 25px; padding: 4px 0; border: 0; border-radius: 4px;
        color: var(--muted); background: transparent; cursor: pointer; }
    .remove:hover:enabled { color: var(--error-text); background: var(--selection); }
    .remove:disabled { opacity: .48; cursor: default; }
    .ducking { display: flex; align-items: start; gap: 6px; font-size: 13px; font-weight: 650; }
    .ducking input { margin: 3px 0 0; accent-color: var(--accent); }
    .timing { display: grid; gap: 8px; }
    @container (min-width: 202px) { .timing { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
</style>
