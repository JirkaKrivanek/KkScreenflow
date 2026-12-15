<script>
    import { onDestroy } from 'svelte';
    import ActionIcon from '../components/ActionIcon.svelte';
    import NamedItemList from '../components/NamedItemList.svelte';
    import MarkdownField from '../components/voice-instructions/MarkdownField.svelte';

    let { event, projectInstructions, appInstructions, text, disabled, onEdit } = $props();
    const groups = $derived([
        { name: text.project, entries: projectInstructions },
        { name: text.application, entries: appInstructions },
    ]);
    const missing = $derived(!groups.some(({ entries }) => entries.some(({ id }) => id === event.instructionId)));
    let draft;

    function save() {
        const content = draft;
        draft = undefined;
        if (content !== undefined && content !== (event.customInstructions ?? '')) {
            void onEdit({ customInstructions: content || undefined });
        }
    }

    onDestroy(save);
</script>

<section class="custom">
    <MarkdownField label={text.custom} value={event.customInstructions ?? ''} onInput={(value) => draft = value} onBlur={save} />
</section>
<section class="templates" aria-label={text.title}>
    {#if missing}
        <p class="warning" role="status"><ActionIcon type="warning" />{event.instructionId ? text.missing : text.unassigned}</p>
    {/if}
    {#each groups as group (group.name)}
        {#if group.entries.length}
            <h4>{group.name}</h4>
            <NamedItemList entries={group.entries} selected={event.instructionId ?? null} {disabled}
                onSelect={(entry) => onEdit({ instructionId: entry.id })} />
        {/if}
    {/each}
</section>

<style>
    section { border-top: 1px solid var(--border); padding-block-start: 7px; min-width: 0; }
    .templates { display: grid; gap: 5px; font-size: 13px; }
    h4 { margin: 3px 0 0; color: var(--muted); font-size: 12px; }
    .warning { display: flex; align-items: flex-start; gap: 5px; color: var(--error-text); margin: 0; }
    .warning :global(svg) { flex-shrink: 0; }
</style>
