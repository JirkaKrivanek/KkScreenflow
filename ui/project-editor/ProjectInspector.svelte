<script>
    import { onDestroy } from 'svelte';
    import EditorPanel from './EditorPanel.svelte';
    import IconTabs from '../components/IconTabs.svelte';
    import preferences from '../../src/preferences-config.cjs';
    import ProjectVoiceList from './ProjectVoiceList.svelte';
    import VoiceActionIcon from '../components/ActionIcon.svelte';
    import NamedItemList from '../components/NamedItemList.svelte';
    import InstructionLibrary from '../components/voice-instructions/InstructionLibrary.svelte';
    import MarkdownField from '../components/voice-instructions/MarkdownField.svelte';
    import DeviceFrameFields from './DeviceFrameFields.svelte';
    import CursorFields from './CursorFields.svelte';
    import ClickAppearanceFields from './ClickAppearanceFields.svelte';
    import ProjectAudioFields from './ProjectAudioFields.svelte';
    import ProjectOutputFields from './ProjectOutputFields.svelte';
    import MediaPickerButton from '../components/MediaPickerButton.svelte';

    let { name, voices, availableKeys, text, busy, onRename, onAdd, defaultVoice, onDefault, onApply, onRemove,
        instructions, instructionText, canApplyInstruction, instructionActions,
        languages, canAddLanguage, onAddLanguage, onRemoveLanguage,
        glossary, onGlossary, onPrimary, outputBin, onChooseBin, onClearBin, selectedTab, onSelectTab,
        deviceFrame, onEditFrame, onChooseFrameColor, sourceAudio, onEditSourceAudio, music, onEditMusic, onChooseMusic,
        output, onEditOutput, onChooseOutputMedia, cursor, onCursor, clickStyle, clickAppearance, canApplyClick, onClickStyle, onClickAppearance, onApplyClick,
    } = $props();
    const id = $props.id();
    const nameId = `${id}-name`;
    const tabIcons = { project: 'folder', voices: 'wave', interactions: 'tap', music: 'music', frame: 'device', output: 'output' };
    const tabs = $derived(preferences.projectInspectorTabs.map((id) => ({
        id, icon: tabIcons[id], label: text.projectInspectorTabs[id],
    })));
    let content = $state();
    let nameField;
    let glossaryDraft;

    function selectTab(tab) {
        if (tab === selectedTab) return;
        if (nameField?.matches(':focus')) nameField.blur();
        saveGlossary();
        content.scrollTop = 0;
        void onSelectTab(tab);
    }

    function saveGlossary() {
        const draft = glossaryDraft;
        glossaryDraft = undefined;
        if (draft !== undefined && draft !== glossary) void onGlossary(draft);
    }

    onDestroy(saveGlossary);

    function keydown(event) {
        if (event.key === 'Enter') {
            event.preventDefault();
            event.currentTarget.blur();
        } else if (event.key === 'Escape') {
            event.preventDefault();
            event.currentTarget.value = name;
            event.currentTarget.blur();
        }
    }

    async function change(event) {
        const field = event.currentTarget;
        const next = field.value;
        if (!await onRename(next)) field.value = name;
    }
</script>

{#snippet voiceActions(voice, available)}
    <button class="icon" type="button" disabled={busy || !available || voice === voices[0]}
        aria-pressed={voice === voices[0]} aria-label={text.makeDefaultVoice} title={text.makeDefaultVoice}
        onclick={() => onDefault(voice)}>
        <VoiceActionIcon type={voice === voices[0] ? 'starred' : 'star'} />
    </button>
    <button class="icon" type="button" disabled={busy || !available} onclick={() => onApply(voice)}
        aria-label={text.assignAllVoices} title={text.assignAllVoices}><VoiceActionIcon type="all" /></button>
    {#if !available}
        <span class="warning" role="img" aria-label={text.voiceUnavailable} title={text.voiceUnavailable}><VoiceActionIcon type="warning" /></span>
    {/if}
    <button class="icon remove" type="button" disabled={busy} onclick={() => onRemove(voice)}
        aria-label={text.removePreferredVoice} title={text.removePreferredVoice}><VoiceActionIcon type="trash" /></button>
{/snippet}

{#snippet projectTab()}
    <div class="form">
        <label for={nameId}>{text.projectName}</label>
        <input id={nameId} type="text" bind:this={nameField} value={name} readonly={busy} onchange={change} onkeydown={keydown} />
    </div>
    {@render projectLanguages()}
{/snippet}

{#snippet outputTab()}
    <ProjectOutputFields {output} text={text.output} disabled={busy}
        onEdit={onEditOutput} onChooseMedia={onChooseOutputMedia} />
    <section class="divided">
        <header><h3>{text.outputBin.title}</h3></header>
        <MediaPickerButton label={outputBin?.name ?? text.outputBin.current}
            title={outputBin?.path.join(' / ') ?? text.outputBin.choose} clearLabel={text.outputBin.clear}
            disabled={busy} onChoose={onChooseBin} onClear={outputBin ? onClearBin : undefined} />
    </section>
{/snippet}

{#snippet voicesTab()}
    <section>
        <header>
            <h3>{text.projectVoices}</h3>
            <button class="icon" type="button" aria-haspopup="dialog" disabled={busy} onclick={onAdd}
                aria-label={text.addPreferredVoice} title={text.addPreferredVoice}><VoiceActionIcon type="plus" /></button>
        </header>
        <ProjectVoiceList {voices} {availableKeys} {defaultVoice} {text} actions={voiceActions} />
    </section>
    {@render voiceInstructions()}
{/snippet}

{#snippet voiceInstructions()}
    <div class="divided">
        <InstructionLibrary entries={instructions} text={instructionText} disabled={busy} wrapActions
            canApply={canApplyInstruction} {...instructionActions} />
    </div>
    <div class="glossary">
        <MarkdownField label={text.narration.glossary} value={glossary} rows={4} wrap="soft"
            onInput={(value) => glossaryDraft = value} onBlur={saveGlossary} />
    </div>
{/snippet}

{#snippet projectLanguages()}
    <section class="project-languages divided">
        <header>
            <h3>{text.projectLanguages.title}</h3>
            <button class="icon" type="button" aria-haspopup="dialog" disabled={busy || !canAddLanguage}
                aria-label={text.projectLanguages.add} title={canAddLanguage ? text.projectLanguages.add : text.projectLanguages.allAdded}
                onclick={onAddLanguage}><VoiceActionIcon type="plus" /></button>
        </header>
        <NamedItemList entries={languages}>
            {#snippet actions(entry)}
                {@const label = languages.length > 1 ? text.projectLanguages.remove(entry.name) : text.projectLanguages.keepLast}
                {#if entry.id === languages[0]?.id}
                    <small class="primary-language">{text.narration.primary}</small>
                {:else}
                    <button class="icon" type="button" disabled={busy} aria-label={text.narration.makePrimary(entry.name)}
                        title={text.narration.makePrimary(entry.name)} onclick={() => onPrimary(entry)}>
                        <VoiceActionIcon type="move-up" />
                    </button>
                {/if}
                <button class="icon remove" type="button" disabled={busy || languages.length < 2}
                    aria-label={label} title={label} onclick={() => onRemoveLanguage(entry)}><VoiceActionIcon type="trash" /></button>
            {/snippet}
        </NamedItemList>
    </section>
{/snippet}

<EditorPanel title={text.projectSettings} scroll bind:content>
    {#snippet toolbar()}
        <IconTabs {id} label={text.projectSettings} {tabs} selected={selectedTab} onSelect={selectTab} />
    {/snippet}
    {#each tabs as tab (tab.id)}
        <div role="tabpanel" id={`${id}-panel-${tab.id}`} aria-labelledby={`${id}-tab-${tab.id}`}
            hidden={selectedTab !== tab.id} tabindex="0">
            {#if selectedTab === tab.id}
                {#if tab.id === 'project'}
                    {@render projectTab()}
                {:else if tab.id === 'voices'}
                    {@render voicesTab()}
                {:else if tab.id === 'interactions'}
                    <section>
                        <header>
                            <h3>{text.clickAppearance.effect}</h3>
                            <button class="icon" type="button" disabled={busy || !canApplyClick} onclick={onApplyClick}
                                title={text.clickAppearance.applyAll} aria-label={text.clickAppearance.applyAll}>
                                <VoiceActionIcon type="all" />
                            </button>
                        </header>
                        <ClickAppearanceFields {text} style={clickStyle} values={clickAppearance}
                            disabled={busy} onStyle={onClickStyle} onChange={onClickAppearance} />
                    </section>
                    <section class="divided">
                        <CursorFields {cursor} text={text.cursor} disabled={busy} onChange={onCursor} />
                    </section>
                {:else if tab.id === 'music'}
                    <ProjectAudioFields {sourceAudio} {music} text={text.music} disabled={busy}
                        {onEditSourceAudio} {onEditMusic} onChooseSource={onChooseMusic} />
                {:else if tab.id === 'frame'}
                    <DeviceFrameFields frame={deviceFrame} text={text.deviceFrame} disabled={busy}
                        onEdit={onEditFrame} onChooseColor={onChooseFrameColor} />
                {:else if tab.id === 'output'}
                    {@render outputTab()}
                {/if}
            {/if}
        </div>
    {/each}
</EditorPanel>

<style>
    .form { display: grid; min-width: 0; gap: 6px; }
    label { color: var(--muted); font-size: 12px; }
    input {
        width: 100%;
        min-width: 0;
        padding: 6px;
        border: 1px solid var(--border-strong);
        border-radius: var(--radius-control);
        background: var(--canvas);
        color: var(--text);
        font: 13px system-ui, sans-serif;
    }
    .glossary { margin-block-start: 6px; padding-block-start: 8px; border-top: 1px solid var(--border); }
    .divided { margin-block-start: 12px; padding-block-start: 10px; border-top: 1px solid var(--border); }
    header { display: flex; align-items: center; justify-content: space-between; gap: 4px; margin-block-end: 4px; }
    h3 { margin: 0; font-size: 13px; }
    .project-languages { font-size: 13px; }
    .primary-language { text-align: end; color: var(--muted); line-height: 1.15; }
    .icon {
        flex: none;
        display: grid;
        place-items: center;
        width: 24px;
        min-height: 28px;
        padding: 0;
        border: 0;
        border-radius: 4px;
        background: transparent;
        color: var(--accent-text);
        cursor: pointer;
    }
    .icon:disabled { opacity: .48; cursor: default; }
    .icon:hover:enabled { background: var(--selection); }
    .icon.remove { color: var(--muted); }
    .icon.remove:hover:enabled, .warning { color: var(--error-text); }
</style>
