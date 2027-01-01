<script>
    import { onMount, onDestroy } from 'svelte';
    import { notify } from '../components/notifications/notifications.mjs';
    import DialogFrame from '../components/dialogs/DialogFrame.svelte';
    import { aiProgressLabel } from '../ai-progress.mjs';

    let { api, models, initialModelId, onModelChange, isAdded, selectedVoice, language, audioSettings, text, closeLabel, onResult } = $props();
    const groups = ['male', 'female', 'other'];
    const previewMediaErrors = { 1: 'ai-cancelled', 2: 'ai-network-failed', 3: 'ai-preview-decode', 4: 'ai-preview-format' };
    let frame;
    let voices = $state([]);
    let loading = $state(true);
    let listError = $state('');
    let active = $state(null);
    let preparing = $state(false);
    let previewModel = $state.raw(null);
    let audio;
    let url;
    let generation = 0;
    let closing = false;
    let listGeneration = 0;
    let modelId = $state('');

    onMount(() => {
        const model = models.find(({ id }) => id === initialModelId) ?? models[0];
        if (model) void load(model.id);
        else {
            loading = false;
            notify(text.errors['ai-key-missing'], { type: 'warning', title: text.chooseVoice });
        }
    });

    function failList(code) {
        listError = code;
        notify(text.errors[code] ?? text.errors['ai-operation-failed'], { type: 'error', title: text.chooseVoice });
    }

    function failPreview(voice, code, detail) {
        notify(text.errors[code] ?? text.errors['ai-preview-playback-failed'], {
            type: 'error', title: voice.label, duration: 0,
            details: [detail || code],
        });
    }

    async function load(id) {
        if (closing) return;
        const request = ++listGeneration;
        modelId = id;
        stop();
        voices = [];
        listError = '';
        loading = true;
        try {
            const result = await api.listVoices({ modelId: id });
            if (closing || request !== listGeneration) return;
            if (result.error) failList(result.error);
            else voices = result.value.toSorted((a, b) => a.label.localeCompare(b.label, language));
        } catch {
            if (!closing && request === listGeneration) failList('ai-operation-failed');
        } finally {
            if (!closing && request === listGeneration) loading = false;
        }
    }

    onDestroy(() => {
        closing = true;
        stop();
    });

    function stop() {
        generation += 1;
        active = null;
        preparing = false;
        previewModel = null;
        if (audio) {
            audio.onended = null;
            audio.onerror = null;
            audio.pause();
            audio.removeAttribute('src');
            audio.load();
            audio = undefined;
        }
        if (url) URL.revokeObjectURL(url);
        url = undefined;
    }

    async function play(voice) {
        const alreadyPlaying = active === voice.id;
        stop();
        if (alreadyPlaying || closing) return;
        const current = generation;
        active = voice.id;
        preparing = true;
        try {
            const result = await api.previewVoice({ modelId, voice: voice.id, language }, (model) => {
                if (current === generation) previewModel = model;
            });
            if (current !== generation) return;
            previewModel = null;
            if (result.error) {
                failPreview(voice, result.error, result.detail);
                stop();
                return;
            }
            url = URL.createObjectURL(new Blob([result.value.bytes], { type: result.value.contentType }));
            const player = new Audio(url);
            audio = player;
            player.volume = audioSettings.outputVolume;
            if (audioSettings.outputDeviceId !== 'default' && player.setSinkId) {
                await player.setSinkId(audioSettings.outputDeviceId).catch(() => {});
            }
            if (current !== generation) return;
            player.onended = stop;
            player.onerror = () => {
                if (current !== generation) return;
                const code = player.error?.code;
                const key = previewMediaErrors[code];
                failPreview(voice, key ?? 'ai-preview-playback-failed', code ? `MediaError ${code}` : undefined);
                stop();
            };
            await player.play();
            if (current === generation) preparing = false;
        } catch (error) {
            if (current === generation) {
                const name = error?.name;
                const code = name === 'NotAllowedError' ? 'ai-preview-playback-blocked'
                    : name === 'NotSupportedError' ? 'ai-preview-format' : 'ai-preview-playback-failed';
                failPreview(voice, code, name);
                stop();
            }
        }
    }

    async function finish(voice = null) {
        if (closing) return;
        closing = true;
        const selection = voice ? { modelId, voice } : null;
        stop();
        await frame.close();
        onResult(selection);
    }
</script>

<DialogFrame bind:this={frame} title={text.chooseVoice} {closeLabel} onDismiss={() => finish()} onBackdrop={() => finish()}>
    {#snippet controls()}
        <label class="model-picker">
            <span>{text.model}</span>
            <select value={modelId} disabled={!models.length} data-dialog-autofocus
                onchange={(event) => {
                    const id = event.currentTarget.value;
                    onModelChange?.(id);
                    void load(id);
                }}>
                {#if !models.length}<option value="">{text.noVoiceModels}</option>{/if}
                {#each models as model (model.id)}<option value={model.id}>{model.label}</option>{/each}
            </select>
        </label>
    {/snippet}
    {#if loading}
        <p role="status">{text.loadingVoices}</p>
    {:else if models.length && !listError && !voices.length}
        <p>{text.noVoices}</p>
    {:else}
        {#each groups as group (group)}
            {@const options = voices.filter((voice) => (voice.gender ?? 'other') === group)}
            {#if options.length}
                <section aria-label={text.voiceGroups[group]}>
                    <h3>{text.voiceGroups[group]}</h3>
                    <ul>
                        {#each options as voice (voice.id)}
                            {@const added = isAdded?.(modelId, voice.id) ?? false}
                            {@const chosen = added || selectedVoice?.(modelId) === voice.id}
                            <li class:chosen>
                                <button class="voice-choice" type="button" aria-pressed={chosen}
                                    disabled={added} onclick={() => finish(voice)}>
                                    {voice.label}
                                    {#if added}<small>✓ {text.voiceInProject}</small>{/if}
                                </button>
                                {#if active === voice.id && previewModel}
                                    <span class="preview-model" role="status">{aiProgressLabel(previewModel, language)}</span>
                                {/if}
                                <button class="button secondary audition" type="button" class:active={active === voice.id}
                                    aria-label={active === voice.id ? text.stopVoice(voice.label) : text.playVoice(voice.label)}
                                    title={active === voice.id ? text.stopVoice(voice.label) : text.playVoice(voice.label)}
                                    aria-busy={active === voice.id && preparing} onclick={() => play(voice)}>
                                    {#if active === voice.id && preparing}
                                        <span class="loading" aria-hidden="true"></span>
                                    {:else}
                                        <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                                            {#if active === voice.id}<path d="M7 7h10v10H7z" />
                                            {:else}<path d="M8 5v14l11-7z" />{/if}
                                        </svg>
                                    {/if}
                                </button>
                            </li>
                        {/each}
                    </ul>
                </section>
            {/if}
        {/each}
    {/if}
</DialogFrame>

<style>
    .model-picker { display: grid; gap: 5px; font-size: 13px; font-weight: 600; }
    select {
        min-width: 0;
        min-height: 36px;
        padding: 6px 9px;
        border: 1px solid var(--border-strong);
        border-radius: var(--radius-control);
        background: var(--canvas);
        color: var(--text);
        font: inherit;
        font-weight: 450;
    }
    p { margin: 0 0 10px; font-size: 13px; }
    section + section { margin-block-start: 14px; }
    h3 { margin: 0 0 5px; font-size: 13px; color: var(--muted); }
    ul { display: grid; gap: 4px; padding: 0; margin: 0; list-style: none; }
    li {
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto auto;
        align-items: center;
        gap: 6px;
        padding-inline-end: 4px;
        border: 1px solid var(--border);
        border-radius: var(--radius-control);
        background: var(--canvas);
    }
    li:is(:hover, .chosen) { background: var(--selection); border-color: var(--accent-text); }
    .voice-choice {
        min-width: 0;
        min-height: 38px;
        padding: 5px 10px;
        border: none;
        border-radius: var(--radius-control);
        background: transparent;
        color: var(--text);
        font: inherit;
        text-align: start;
        overflow-wrap: anywhere;
        cursor: pointer;
    }
    .voice-choice:disabled { cursor: default; }
    .voice-choice small { display: block; color: var(--accent-text); }
    .chosen .voice-choice { font-weight: 650; }
    .preview-model { max-width: 24ch; font-size: 12px; color: var(--muted); overflow-wrap: anywhere; }
    .audition { grid-column: -2; display: grid; place-items: center; width: 31px; min-height: 29px; padding: 0; }
    .audition.active { color: var(--accent-text); }
    .audition svg { width: 20px; height: 20px; }
    .loading { width: 12px; height: 12px; border: 2px solid currentColor; border-inline-end-color: transparent; border-radius: 50%; animation: spin .8s linear infinite; }
    @keyframes spin { to { rotate: 360deg; } }
    @media (prefers-reduced-motion: reduce) { .loading { animation: none; } }
</style>
