<script>
    import { onDestroy } from 'svelte';
    import { notify } from '../components/notifications/notifications.mjs';
    import ActionIcon from '../components/ActionIcon.svelte';
    import { createRecordingPlayer } from './recording-player.mjs';

    let { event, languages, recordings, audioSettings, text, disabled, loadAudio, onRegenerate } = $props();
    let active = $state(null);
    const player = createRecordingPlayer((...args) => loadAudio(...args), () => audioSettings, (key) => active = key,
        () => notify(text.playbackFailed, { type: 'error', duration: 8000 }));
    onDestroy(player.stop);
</script>

<ul aria-label={text.recordings}>
    {#each languages as { id, name } (id)}
        {@const recording = recordings[event.id + '/' + id]}
        {@const playLabel = active === event.id + '/' + id ? text.stopLanguage(name) : text.playLanguage(name)}
        <li>
            <span class="recording-label">
                {name}
                {#if recording?.current === false}
                    <span class="stale" title={text.recordingStale} aria-label={text.recordingStale}><ActionIcon type="warning" /></span>
                {/if}
            </span>
            <button type="button" aria-label={text.regenerateLanguage(name)} title={text.regenerateLanguage(name)}
                disabled={disabled} onclick={() => { player.stop(); onRegenerate(event.id, id); }}>
                <ActionIcon type="regenerate" />
            </button>
            <button type="button" aria-label={playLabel} title={recording ? playLabel : text.noRecording}
                disabled={!recording || disabled} onclick={() => player.toggle(event.id, id)}>
                <ActionIcon type={active === event.id + '/' + id ? 'stop' : 'play'} />
            </button>
        </li>
    {/each}
</ul>

<style>
    ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 1px; }
    li { display: flex; align-items: center; gap: 3px; min-width: 0; color: var(--muted); font-size: 13px; }
    .recording-label { display: flex; align-items: center; gap: 5px; flex: 1; min-width: 0; overflow-wrap: anywhere; }
    .stale { display: inline-flex; color: var(--warning-text); }
    .stale :global(svg) { width: 14px; height: 14px; }
    button {
        display: grid; place-items: center; flex: none; width: 26px; height: 28px; padding: 0;
        border: 0; border-radius: 4px; background: transparent; color: var(--accent-text); cursor: pointer;
    }
    button:hover:enabled { background: var(--selection); }
    button:disabled { opacity: .4; cursor: default; }
</style>
