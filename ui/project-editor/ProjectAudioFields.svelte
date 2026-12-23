<script>
    import MediaPickerButton from '../components/MediaPickerButton.svelte';
    import SettingsGroup from '../components/SettingsGroup.svelte';
    import EventNumber from './EventNumber.svelte';
    import duckingConfig from '../../src/project-ducking.cjs';
    import musicConfig from '../../src/project-music.cjs';

    let { sourceAudio, music, text, disabled, onEditSourceAudio, onEditMusic, onChooseSource } = $props();
    const { duckingLimits } = duckingConfig;
    const { fadeOutLimits } = musicConfig;
</script>

{#snippet number(settings, onEdit, field, inactive = false)}
    <EventNumber label={text[field]} min={duckingLimits[field][0]}
        max={field === 'duckedVolume' ? settings.normalVolume : duckingLimits[field][1]}
        value={settings[field]} step={0.1} disabled={disabled || inactive}
        onChange={(value) => onEdit(field, value)} />
{/snippet}

{#snippet checkbox(settings, onEdit, field)}
    <label class="checkbox">
        <input type="checkbox" checked={settings[field]} {disabled}
            onchange={(event) => onEdit(field, event.currentTarget.checked)} />
        <span>{text[field]}</span>
    </label>
{/snippet}

{#snippet ducking(settings, onEdit)}
    {@render number(settings, onEdit, 'normalVolume')}
    {@render checkbox(settings, onEdit, 'ducking')}
    {@render number(settings, onEdit, 'duckedVolume', !settings.ducking)}
    <div class="timing">
        {@render number(settings, onEdit, 'attack', !settings.ducking)}
        {@render number(settings, onEdit, 'release', !settings.ducking)}
        {@render number(settings, onEdit, 'startOffset', !settings.ducking)}
        {@render number(settings, onEdit, 'endOffset', !settings.ducking)}
    </div>
{/snippet}

<div class="audio-fields">
    <SettingsGroup title={text.sourceAudio}>
        <div class="fields">
            {@render ducking(sourceAudio, onEditSourceAudio)}
        </div>
    </SettingsGroup>
    <SettingsGroup title={text.source}>
        <div class="fields">
            <MediaPickerButton label={music.source?.name ?? text.choose} title={music.source?.name ?? text.choose}
                clearLabel={text.remove} {disabled} onChoose={onChooseSource}
                onClear={music.source ? () => onEditMusic('source', null) : undefined} />
            {#if music.source?.duration}<small>{music.source.duration}</small>{/if}
            {@render checkbox(music, onEditMusic, 'repeat')}
            <EventNumber label={text.fadeOut} min={fadeOutLimits[0]} max={fadeOutLimits[1]} value={music.fadeOut}
                step={0.1} {disabled} onChange={(value) => onEditMusic('fadeOut', value)} />
            {@render ducking(music, onEditMusic)}
        </div>
    </SettingsGroup>
</div>

<style>
    .audio-fields { display: grid; gap: 14px; }
    .fields { container-type: inline-size; display: grid; gap: 8px; min-width: 0; padding: 10px 12px; }
    small { margin-top: -5px; color: var(--muted); font-size: 11px; }
    .checkbox { display: flex; align-items: start; gap: 6px; font-size: 13px; font-weight: 650; }
    .checkbox input { margin: 3px 0 0; accent-color: var(--accent); }
    .timing { display: grid; gap: 8px; }
    @container (min-width: 202px) { .timing { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
</style>
