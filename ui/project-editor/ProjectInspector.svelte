<script>
    import { onDestroy } from 'svelte';
    import EditorPanel from './EditorPanel.svelte';
    import ProjectVoiceList from './ProjectVoiceList.svelte';
    import VoiceActionIcon from '../components/ActionIcon.svelte';
    import NamedItemList from '../components/NamedItemList.svelte';
    import InstructionLibrary from '../components/voice-instructions/InstructionLibrary.svelte';
    import MarkdownField from '../components/voice-instructions/MarkdownField.svelte';

    let { name, voices, availableKeys, text, busy, onRename, onAdd, onApply, onRemove,
        instructions, instructionText, canApplyInstruction, instructionActions,
        languages, canAddLanguage, onAddLanguage, onRemoveLanguage,
        glossary, onGlossary, onPrimary, outputBin, onChooseBin, onClearBin,
    } = $props();
    const nameId = $props.id();
    let glossaryDraft;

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
    <button class="icon" type="button" disabled={busy || !available} onclick={() => onApply(voice)}
        aria-label={text.assignAllVoices} title={text.assignAllVoices}><VoiceActionIcon type="all" /></button>
    {#if !available}
        <span class="warning" role="img" aria-label={text.voiceUnavailable} title={text.voiceUnavailable}><VoiceActionIcon type="warning" /></span>
    {/if}
    <button class="icon remove" type="button" disabled={busy} onclick={() => onRemove(voice)}
        aria-label={text.removePreferredVoice} title={text.removePreferredVoice}><VoiceActionIcon type="trash" /></button>
{/snippet}

<EditorPanel title={text.projectSettings} scroll>
    <div class="form">
        <label for={nameId}>{text.projectName}</label>
        <input id={nameId} type="text" value={name} readonly={busy} onchange={change} onkeydown={keydown} />
        <section>
            <header><h3>{text.outputBin.title}</h3></header>
            <div class="output-bin">
                <button class="button secondary" type="button" aria-haspopup="dialog" disabled={busy}
                    title={outputBin?.path.join(' / ') ?? text.outputBin.choose} onclick={onChooseBin}>
                    {outputBin?.name ?? text.outputBin.current}
                </button>
                {#if outputBin}
                    <button class="icon remove" type="button" disabled={busy} onclick={onClearBin}
                        aria-label={text.outputBin.clear} title={text.outputBin.clear}><VoiceActionIcon type="trash" /></button>
                {/if}
            </div>
        </section>
        <section>
            <header>
                <h3>{text.projectVoices}</h3>
                <button class="icon add-voice" type="button" aria-haspopup="dialog" disabled={busy} onclick={onAdd}
                    aria-label={text.addPreferredVoice} title={text.addPreferredVoice}><VoiceActionIcon type="plus" /></button>
            </header>
            <ProjectVoiceList {voices} {availableKeys} {text} actions={voiceActions} />
        </section>
        <div class="instruction-library">
            <InstructionLibrary entries={instructions} text={instructionText} disabled={busy}
                canApply={canApplyInstruction} {...instructionActions} />
            <div class="glossary">
                <MarkdownField label={text.narration.glossary} value={glossary} rows={4}
                    onInput={(value) => glossaryDraft = value} onBlur={saveGlossary} />
            </div>
        </div>
        <section class="project-languages">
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
    </div>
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
    section, .instruction-library { margin-block-start: 4px; padding-block-start: 5px; border-top: 1px solid var(--border); }
    header { display: flex; align-items: center; justify-content: space-between; gap: 4px; margin-block-end: 4px; }
    h3 { margin: 0; font-size: 13px; }
    .project-languages { font-size: 13px; }
    .output-bin { display: flex; align-items: center; gap: 4px; }
    .output-bin .button { min-width: 0; max-width: 100%; min-height: 27px; padding: 3px 7px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .glossary { margin-block-start: 8px; }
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
