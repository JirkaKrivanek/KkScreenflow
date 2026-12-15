<script>
    import { untrack } from 'svelte';
    import { notify } from '../components/notifications/notifications.mjs';
    import StandardDialog from '../components/dialogs/StandardDialog.svelte';
    import ProjectFolderField from './ProjectFolderField.svelte';
    import names from '../../src/project-names.cjs';

    let { projects, text, prefill, onCreated, onDismiss } = $props();
    const modes = ['full', 'template'];
    const initial = untrack(() => prefill);
    let name = $state(untrack(() => initial ? text.clone.suggestedName(initial.source.name) : ''));
    let source = $state.raw(initial?.source ?? null);
    let parent = $state(initial?.parent ?? '');
    let mode = $state('');
    let versionId = $state(initial?.source.versions.at(-1)?.id ?? '');
    let picking = $state(false);
    let cloning = $state(false);
    let created;
    const folderName = $derived(names.projectFolderName(name));
    const ready = $derived(source && parent && folderName && (mode === 'full' || (mode === 'template' && versionId)));

    function reportFailure(code) {
        notify(text.projectErrors[code] ?? text.projectErrors['project-operation-failed'], { type: 'error', title: text.clone.title });
    }

    async function pick(operation) {
        picking = true;
        try {
            const result = await operation();
            if (result.error) reportFailure(result.error);
            else if (result.value) {
                return result.value;
            }
        } catch {
            reportFailure('project-operation-failed');
        } finally {
            picking = false;
        }
    }

    async function chooseSource() {
        const selection = await pick(() => projects.chooseCloneSource(text.clone.pickSource));
        if (!selection) return;
        if (!name.trim() || (source && name === text.clone.suggestedName(source.name))) {
            name = text.clone.suggestedName(selection.name);
        }
        source = selection;
        versionId = selection.versions.at(-1)?.id ?? '';
    }

    async function chooseParent() {
        const selection = await pick(() => projects.chooseParent(text.chooseParentTitle));
        if (selection) parent = selection;
    }

    async function clone(value) {
        if (!ready) return false;
        cloning = true;
        try {
            const result = await projects.clone({ sourceId: source.id, parent, name: value, mode, versionId, firstVersionName: text.initialVersion });
            if (result.error) {
                reportFailure(result.error);
                return false;
            }
            created = result.value;
            return true;
        } catch {
            reportFailure('project-operation-failed');
            return false;
        } finally {
            cloning = false;
        }
    }
</script>

<StandardDialog kind="text" title={text.clone.title} labels={text.dialogs} textLabel={text.projectName} bind:value={name}
    confirmLabel={text.clone.submit} closeOnDim disabled={!ready} busy={picking} beforeConfirm={clone}
    onResult={({ action }) => action === 'confirm' ? onCreated(created) : onDismiss()}>
    {#snippet fields()}
        <fieldset class="modes" disabled={picking || cloning}>
            <legend>{text.clone.mode}</legend>
            <div class="options">
                {#each modes as option (option)}
                    <label class="mode">
                        <input type="radio" name="clone-mode" value={option} bind:group={mode} />
                        <span><strong>{text.clone[option].label}</strong><span>{text.clone[option].description}</span></span>
                    </label>
                {/each}
            </div>
        </fieldset>
        <ProjectFolderField label={text.clone.source} value={source?.directory} empty={text.noFolder}
            chooseLabel={text.clone.chooseSource} disabled={picking || cloning} onChoose={chooseSource} />
        {#if mode === 'template' && source}
            <label class="version">
                <span>{text.clone.version}</span>
                <select bind:value={versionId} disabled={picking || cloning}>
                    {#each source.versions as version (version.id)}
                        <option value={version.id}>{version.name} · {version.id}</option>
                    {/each}
                </select>
            </label>
        {/if}
        <ProjectFolderField label={text.projectParent} value={parent} empty={text.noFolder}
            chooseLabel={text.chooseFolder} disabled={picking || cloning} onChoose={chooseParent} />
        {#if folderName}<p class="hint">{text.projectFolder(folderName)}</p>{/if}
        {#if cloning}<p class="hint" role="status">{text.clone.progress}</p>{/if}
    {/snippet}
</StandardDialog>

<style>
    .modes { min-width: 0; border: 0; padding: 0; margin: 0; }
    legend { padding: 0; margin-block-end: 7px; font-size: 13px; font-weight: 600; }
    .options { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 208px), 1fr)); gap: 8px; }
    .mode {
        display: flex; align-items: flex-start; gap: 7px; min-width: 0; padding: 8px;
        border: 1px solid var(--border-strong); border-radius: var(--radius-control); background: var(--canvas);
        font-size: 13px; cursor: pointer;
    }
    .mode:has(:checked) { border-color: var(--accent-text); background: var(--selection); }
    .mode input { flex: none; accent-color: var(--accent); margin: 3px 0 0; }
    .mode span span { display: block; margin-block-start: 4px; color: var(--muted); font-size: 12px; }
    .version { display: grid; gap: 7px; font-weight: 600; font-size: 13px; }
    select {
        min-width: 0; min-height: 40px; padding: 8px; border: 1px solid var(--border-strong);
        border-radius: var(--radius-control); background: var(--canvas); color: var(--text); font: inherit;
    }
    .hint { margin: 0; overflow-wrap: anywhere; font-size: 13px; color: var(--muted); }
</style>
