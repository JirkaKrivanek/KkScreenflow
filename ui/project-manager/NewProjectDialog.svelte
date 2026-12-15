<script>
    import { notify } from '../components/notifications/notifications.mjs';
    import StandardDialog from '../components/dialogs/StandardDialog.svelte';
    import ProjectFolderField from './ProjectFolderField.svelte';
    import names from '../../src/project-names.cjs';

    let { projects, text, onCreated, onDismiss } = $props();
    let name = $state('');
    let parent = $state('');
    let picking = $state(false);
    let creating = $state(false);
    let created;
    let folderName = $derived(names.projectFolderName(name));

    function reportFailure(code) {
        notify(text.projectErrors[code] ?? text.projectErrors['project-operation-failed'], { type: 'error', title: text.create });
    }

    async function chooseParent() {
        picking = true;
        try {
            const result = await projects.chooseParent(text.chooseParentTitle);
            if (result.error) reportFailure(result.error);
            else if (result.value) {
                parent = result.value;
            }
        } catch {
            reportFailure('project-operation-failed');
        } finally {
            picking = false;
        }
    }

    async function createProject(value) {
        creating = true;
        try {
            const result = await projects.create(parent, value, text.initialVersion);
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
            creating = false;
        }
    }
</script>

<StandardDialog kind="text" title={text.create} labels={text.dialogs} textLabel={text.projectName} bind:value={name}
    confirmLabel={text.submitProject} closeOnDim={false} disabled={!parent || !folderName} busy={picking}
    beforeConfirm={createProject}
    onResult={({ action }) => action === 'confirm' ? onCreated(created) : onDismiss()}
>
    {#snippet fields()}
        <ProjectFolderField label={text.projectParent} value={parent} empty={text.noFolder} chooseLabel={text.chooseFolder}
            disabled={picking || creating} onChoose={chooseParent} />
        {#if folderName}<p class="hint">{text.projectFolder(folderName)}</p>{/if}
    {/snippet}
</StandardDialog>

<style>
    .hint { margin: 0; overflow-wrap: anywhere; font-size: 13px; color: var(--muted); }
</style>
