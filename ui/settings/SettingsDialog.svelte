<script>
    import { onDestroy, onMount } from 'svelte';
    import { notify } from '../components/notifications/notifications.mjs';
    import DialogFrame from '../components/dialogs/DialogFrame.svelte';
    import ApiKeyField from './ApiKeyField.svelte';
    import AudioSettings from './AudioSettings.svelte';
    import VoicePicker from './VoicePicker.svelte';
    import ShortcutSettings from './ShortcutSettings.svelte';
    import InstructionEditor from '../components/voice-instructions/InstructionEditor.svelte';
    import InstructionLibrary from '../components/voice-instructions/InstructionLibrary.svelte';
    import { listElectronAudioDevices } from '../audio/electron-audio-unit.mjs';
    import catalog from '../../src/main/ai/model-catalog.cjs';

    let { api, text, instructionText, labels, language, platform, onShortcuts, onDismiss } = $props();
    const textModels = catalog.models.filter(({ kind }) => kind === 'text');
    let frame = $state();
    let page = $state('ai');
    let preferences = $state();
    let keyDrafts = $state({});
    let keyFailures = $state({});
    let savedKeys = $state({});
    let connectingHiggsfield = $state(false);
    let devices = $state([]);
    let loading = $state(true);
    let closing = $state(false);
    let voicePicker = $state(null);
    let instructionEditor = $state.raw(null);
    let savedPreferences;
    let writes = Promise.resolve();
    let audioTimer;
    const pendingKeys = {};
    const preferenceChanges = {};

    const tabs = $derived({
        ai: text.aiPage,
        instructions: text.instructionsPage,
        providers: text.providersPage,
        audio: text.audioPage,
        shortcuts: text.shortcuts.title,
    });
    const textModel = $derived(catalog.findModel(preferences?.textModelId));
    const pickerModels = $derived(catalog.availableVoiceModels(voicePicker, savedKeys));

    onMount(() => {
        load();
        void refreshDevices();
    });
    onDestroy(flushAudio);

    async function refreshDevices() {
        devices = await listElectronAudioDevices();
    }

    function reportFailure(code, title = text.title) {
        notify(text.errors[code] ?? text.errors['ai-operation-failed'], { type: 'error', title });
    }

    async function load() {
        try {
            const result = await api.readSettings();
            if (result.error) {
                reportFailure(result.error);
                return;
            }
            const { hasKeyByProvider, ...loadedPreferences } = result.value;
            savedKeys = hasKeyByProvider;
            savedPreferences = loadedPreferences;
            preferences = { ...loadedPreferences };
        } catch {
            reportFailure('ai-operation-failed');
        } finally {
            loading = false;
        }
    }

    function updateKey(providerId, value) {
        keyDrafts[providerId] = value;
        keyFailures[providerId] = '';
    }

    async function updateHiggsfieldConnection(disconnect = false) {
        if (!disconnect) connectingHiggsfield = true;
        try {
            const result = await (disconnect ? api.disconnectHiggsfield() : api.connectHiggsfield());
            if (result.value) savedKeys = result.value.hasKeyByProvider;
            else if (result.error !== 'ai-cancelled') reportFailure(result.error, 'Higgsfield');
        } catch {
            reportFailure('ai-higgsfield-auth', 'Higgsfield');
        } finally {
            connectingHiggsfield = false;
        }
    }

    async function saveKey(providerId, remove = false) {
        const draft = keyDrafts[providerId] ?? '';
        const value = remove ? null : draft.trim();
        if (value === '' || pendingKeys[providerId]?.value === value) return;
        if (remove) updateKey(providerId, '');
        const request = { value };
        pendingKeys[providerId] = request;
        const error = await write({}, { [providerId]: value });
        if (pendingKeys[providerId] !== request) return;
        delete pendingKeys[providerId];
        if (remove || keyDrafts[providerId] === draft) {
            keyFailures[providerId] = error;
            if (error) reportFailure(error, catalog.providers.find(({ id }) => id === providerId)?.label);
            if (!error && !remove) keyDrafts[providerId] = '';
        }
    }

    function finishVoicePicker(selection) {
        if (selection) {
            const { modelId, voice } = selection;
            if (voicePicker === 'live') {
                updatePreferences({ liveModelId: modelId, liveVoice: voice.id });
            } else {
                updatePreferences({
                    speechModelId: modelId,
                    speechVoicesByModel: { ...preferences.speechVoicesByModel, [modelId]: { id: voice.id, label: voice.label } },
                });
            }
        }
        voicePicker = null;
    }

    function selectedVoice(modelId) {
        if (voicePicker === 'live') return modelId === preferences.liveModelId ? preferences.liveVoice : null;
        return preferences.speechVoicesByModel[modelId]?.id;
    }

    function finishInstructionEditor(entry) {
        const previous = instructionEditor.entry;
        instructionEditor = null;
        if (!entry || (previous?.name === entry.name && previous.body === entry.body)) return;
        const list = preferences.voiceInstructions;
        const voiceInstructions = previous
            ? list.map((item) => item.id === entry.id ? entry : item)
            : [...list, entry];
        updatePreferences({ voiceInstructions });
    }

    function removeInstruction(entry) {
        updatePreferences({ voiceInstructions: preferences.voiceInstructions.filter(({ id }) => id !== entry.id) });
    }

    async function dismiss() {
        if (closing) return;
        closing = true;
        // Backdrop clicks can close the dialog without moving focus out of the key field.
        for (const id of Object.keys(keyDrafts)) void saveKey(id);
        flushAudio();
        await writes;
        await frame.close();
        onDismiss();
    }

    function updatePreferences(changes) {
        Object.assign(preferences, changes);
        void savePreferences(changes);
    }

    function updateAudio(audio) {
        preferences.audio = audio;
        clearTimeout(audioTimer);
        audioTimer = setTimeout(flushAudio, 160);
    }

    function flushAudio() {
        if (audioTimer === undefined) return;
        clearTimeout(audioTimer);
        audioTimer = undefined;
        void savePreferences({ audio: preferences.audio });
    }

    async function savePreferences(changes) {
        const fields = Object.keys(changes);
        for (const field of fields) preferenceChanges[field] = changes;
        const error = await write($state.snapshot(changes));
        if (error) {
            reportFailure(error);
            for (const field of fields) {
                if (preferenceChanges[field] === changes && (field !== 'audio' || audioTimer === undefined)) {
                    preferences[field] = savedPreferences[field];
                }
            }
        }
    }

    function write(changes, keyChanges = {}) {
        const request = writes.then(async () => {
            const { voiceInstructions, ...otherPreferences } = savedPreferences;
            const update = { preferences: { ...otherPreferences, ...changes }, keyChanges };
            if (Object.hasOwn(changes, 'voiceInstructions')) update.expectedVoiceInstructions = voiceInstructions;
            try {
                const result = await api.saveSettings(update);
                if (result.error) return result.error;
                const { hasKeyByProvider, ...persisted } = result.value;
                savedKeys = hasKeyByProvider;
                savedPreferences = persisted;
                if (Object.hasOwn(changes, 'editorShortcuts')) onShortcuts(persisted.editorShortcuts ?? {});
                return '';
            } catch {
                return 'ai-operation-failed';
            }
        });
        writes = request;
        return request;
    }
</script>

{#snippet voiceSetting(kind, modelId, voice)}
    <div class="select-fields">
        <p class="model-label"><span>{text.model}</span><strong>{catalog.findModel(modelId)?.label ?? modelId}</strong></p>
        <div class="model-label">
            <span>{text.voice}</span>
            <button class="button secondary" type="button" aria-haspopup="dialog" onclick={() => voicePicker = kind}>
                {voice ?? text.chooseVoice}
            </button>
        </div>
    </div>
{/snippet}

{#snippet tabsBar()}
    <nav class="tabs" aria-label={text.title}>
        {#each Object.entries(tabs) as [id, label] (id)}
            <button type="button" aria-pressed={page === id} onclick={() => page = id}>{label}</button>
        {/each}
    </nav>
{/snippet}

<DialogFrame bind:this={frame} title={text.title} closeLabel={labels.close} size="full"
    busy={closing} onDismiss={dismiss} onBackdrop={dismiss} controls={preferences ? tabsBar : undefined}>
    {#if loading}
        <p role="status">{text.loading}</p>
    {:else if preferences}
        <fieldset class="settings-fields" disabled={closing} aria-label={tabs[page]}>
            {#if page === 'ai'}
                <section>
                    <h3>{text.textSection}</h3>
                    <div class="select-fields">
                        <label>
                            <span>{text.model}</span>
                            <select value={preferences.textModelId}
                                onchange={(event) => updatePreferences({ textModelId: event.currentTarget.value })}>
                                {#each textModels as model (model.id)}
                                    <option value={model.id}>{model.label}{model.tier ? ` · ${text.tiers[model.tier]}` : ''}</option>
                                {/each}
                            </select>
                        </label>
                        <label>
                            <span>{text.reasoning}</span>
                            <select value={preferences.reasoningByModel[textModel.id]}
                                onchange={(event) => updatePreferences({
                                    reasoningByModel: { ...preferences.reasoningByModel, [textModel.id]: event.currentTarget.value },
                                })}>
                                {#each textModel.efforts as effort (effort)}
                                    <option value={effort}>{text.efforts[effort] ?? effort}</option>
                                {/each}
                            </select>
                        </label>
                    </div>
                </section>
                <section>
                    <h3>{text.speechSection}</h3>
                    {@render voiceSetting('speech', preferences.speechModelId, preferences.speechVoicesByModel[preferences.speechModelId]?.label)}
                </section>
                <section>
                    <h3>{text.liveSection}</h3>
                    {@render voiceSetting('live', preferences.liveModelId, preferences.liveVoice)}
                </section>
            {:else if page === 'providers'}
                {#each catalog.providers as { id, label } (id)}
                    <section class="key-field">
                        <h3>{label}</h3>
                        <ApiKeyField {text} saved={savedKeys[id]} value={keyDrafts[id] ?? ''}
                            invalid={Boolean(keyFailures[id])}
                            onInput={(value) => updateKey(id, value)} onCommit={() => saveKey(id)} onRemove={() => saveKey(id, true)} />
                    </section>
                {/each}
                <section class="key-field">
                    <h3>Higgsfield</h3>
                    <p role="status">{connectingHiggsfield ? text.higgsfield.waiting
                        : savedKeys.higgsfield ? text.higgsfield.connected : text.higgsfield.description}</p>
                    <div>
                        {#if connectingHiggsfield || savedKeys.higgsfield}
                            <button type="button" class="button secondary" disabled={closing}
                                onclick={() => updateHiggsfieldConnection(true)}>
                                {connectingHiggsfield ? text.higgsfield.cancel : text.higgsfield.disconnect}
                            </button>
                        {:else}
                            <button type="button" class="button secondary" disabled={closing}
                                onclick={() => updateHiggsfieldConnection()}>
                                {text.higgsfield.connect}
                            </button>
                        {/if}
                    </div>
                </section>
            {:else if page === 'audio'}
                <AudioSettings value={preferences.audio} {devices} {text}
                    onChange={updateAudio} onDiscoverDevices={refreshDevices} />
            {:else if page === 'instructions'}
                <InstructionLibrary entries={preferences.voiceInstructions} text={instructionText} disabled={closing}
                    onAdd={() => instructionEditor = { entry: null }}
                    onEdit={(entry) => instructionEditor = { entry }}
                    onRemove={removeInstruction} />
            {:else}
                <ShortcutSettings value={preferences.editorShortcuts ?? {}} {platform} text={text.shortcuts}
                    onChange={(value) => updatePreferences({ editorShortcuts: value })} />
            {/if}
        </fieldset>
    {/if}
</DialogFrame>

{#if voicePicker}
    <VoicePicker {api} models={pickerModels} initialModelId={voicePicker === 'live' ? preferences.liveModelId : preferences.speechModelId}
        {selectedVoice} {language} audioSettings={preferences.audio} {text} closeLabel={labels.close} onResult={finishVoicePicker} />
{/if}
{#if instructionEditor}
    <InstructionEditor entry={instructionEditor.entry} text={instructionText} {labels}
        saveLabel={text.save} onResult={finishInstructionEditor} />
{/if}

<style>
    p { margin: 0; }
    .tabs {
        display: flex;
        flex-wrap: wrap;
        gap: 5px;
    }
    .tabs button {
        min-height: 36px;
        padding: 5px 13px;
        border: 0;
        border-bottom: 2px solid transparent;
        border-radius: 6px 6px 0 0;
        background: transparent;
        color: var(--muted);
        font-weight: 650;
        cursor: pointer;
    }
    .tabs button:hover { background: var(--selection); }
    .tabs button[aria-pressed='true'] { border-bottom-color: var(--accent-text); color: var(--accent-text); }
    .settings-fields { min-width: 0; max-width: 900px; margin: 0 auto; padding: 0; border: 0; }
    section + section { margin-block-start: 16px; padding-block-start: 16px; border-top: 1px solid var(--border); }
    h3 { margin: 0 0 9px; font-size: 15px; }
    .select-fields { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 190px), 1fr)); gap: 10px 14px; }
    .model-label, label { display: grid; gap: 5px; font-size: 13px; font-weight: 600; }
    .model-label strong { align-self: center; min-height: 36px; display: flex; align-items: center; font-weight: 550; }
    select {
        width: 100%;
        min-height: 36px;
        padding: 6px 9px;
        border: 1px solid var(--border-strong);
        border-radius: var(--radius-control);
        background: var(--canvas);
        color: var(--text);
        font: inherit;
        font-weight: 450;
    }
    .key-field { display: grid; gap: 4px; max-width: 560px; }
</style>
