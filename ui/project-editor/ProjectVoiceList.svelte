<script>
    import VoiceActionIcon from '../components/ActionIcon.svelte';
    import catalog from '../../src/main/ai/model-catalog.cjs';
    import projectVoices from '../../src/project-voices.cjs';

    const { voiceKey } = projectVoices;
    let { voices, availableKeys, text, actions, defaultVoice, selected = null, onSelect, busy = false } = $props();
    let selectionKey = $derived(voiceKey(selected));
    let invalid = $derived(Boolean(onSelect) && !availableKeys.has(selectionKey));
</script>

{#snippet names(voice)}
    <strong>{voice.label}</strong>
    <small>{catalog.findModel(voice.modelId, 'speech')?.label ?? voice.modelLabel}</small>
    {#if voiceKey(voice) === voiceKey(defaultVoice)}
        <small class="default">{voice === voices[0] ? text.defaultVoice : text.fallbackVoice}</small>
    {/if}
{/snippet}

{#if invalid}<p class="missing" role="status">{text.voiceNotAssigned}</p>{/if}
{#if voices.length}
    <ul class:invalid aria-label={text.projectVoices}>
        {#each voices as voice (voiceKey(voice))}
            {@const key = voiceKey(voice)}
            {@const available = availableKeys.has(key)}
            {@const checked = available && selectionKey === key}
            <li class:unavailable={!available} class:checked>
                {#if onSelect}
                    <button class="name select" type="button" disabled={busy || !available} aria-pressed={checked}
                        onclick={() => onSelect(voice)}>{@render names(voice)}</button>
                    {#if checked}<span class="check"><VoiceActionIcon type="check" /></span>{/if}
                {:else}
                    <div class="name">{@render names(voice)}</div>
                {/if}
                {@render actions?.(voice, available)}
            </li>
        {/each}
    </ul>
{:else if !invalid}
    <p>{text.noPreferredVoices}</p>
{/if}

<style>
    ul { display: grid; gap: 5px; list-style: none; padding: 0; margin: 0; }
    li {
        display: flex;
        align-items: center;
        gap: 2px;
        min-width: 0;
        border: 1px solid var(--border);
        border-radius: var(--radius-control);
        background: var(--canvas);
        padding-inline-end: 4px;
    }
    li.checked { border-color: var(--accent-text); background: var(--selection); }
    li.unavailable, .invalid li { border-color: var(--error-text); color: var(--error-text); }
    .name {
        min-width: 0;
        flex: 1;
        display: grid;
        gap: 2px;
        padding: 6px;
        overflow-wrap: anywhere;
        text-align: left;
        color: inherit;
    }
    .select { align-self: stretch; background: transparent; border: 0; border-radius: var(--radius-control); font: inherit; cursor: pointer; }
    .select:hover:enabled { background: var(--selection); }
    .select:disabled { cursor: default; }
    .select:focus-visible { outline-offset: -2px; }
    strong { font-size: 13px; font-weight: 680; }
    small, p { font-size: 12px; color: var(--muted); }
    small { font-weight: 400; }
    li.unavailable small, .invalid li small, .missing { color: var(--error-text); }
    p { margin: 0; }
    .missing { margin-block-end: 5px; }
    small.default { color: var(--accent-text); }
    .check { color: var(--accent-text); }
</style>
