<script>
    import ActionIcon from '../ActionIcon.svelte';
    import NamedItemList from '../NamedItemList.svelte';

    let { entries, text, disabled = false, canApply = false, onAdd, onEdit, onRemove, onApply, onPublish, wrapActions } = $props();
</script>

<section>
    <header>
        <h3>{text.title}</h3>
        <button type="button" aria-label={text.add} title={text.add} aria-haspopup="dialog"
            {disabled} onclick={onAdd}><ActionIcon type="plus" /></button>
    </header>
    {#if entries.length}
        <NamedItemList {entries} {wrapActions}>
            {#snippet actions(entry)}
                {#if onApply}
                    <button type="button" aria-label={text.apply} title={text.apply}
                        disabled={disabled || !canApply} onclick={() => onApply(entry)}><ActionIcon type="all" /></button>
                {/if}
                <button type="button" aria-label={text.edit} title={text.edit} aria-haspopup="dialog"
                    {disabled} onclick={() => onEdit(entry)}><ActionIcon type="edit" /></button>
                {#if onPublish}
                    <button type="button" aria-label={text.publish} title={text.publish} aria-haspopup="dialog"
                        {disabled} onclick={() => onPublish(entry)}><ActionIcon type="publish" /></button>
                {/if}
                <button class="remove" type="button" aria-label={text.remove} title={text.remove}
                    {disabled} onclick={() => onRemove(entry)}><ActionIcon type="trash" /></button>
            {/snippet}
        </NamedItemList>
    {:else}
        <p>{text.empty}</p>
    {/if}
</section>

<style>
    section { min-width: 0; font-size: 13px; }
    header { display: flex; align-items: center; justify-content: space-between; gap: 4px; margin-block-end: 4px; }
    h3 { margin: 0; font-size: inherit; }
    p { margin: 0; color: var(--muted); }
    button {
        display: grid; place-items: center; flex: none; width: 25px; min-height: 29px; padding: 0; border: 0;
        border-radius: 4px; background: transparent; color: var(--accent-text); cursor: pointer;
    }
    button:disabled { opacity: .48; cursor: default; }
    button:hover:enabled { background: var(--selection); }
    .remove { color: var(--muted); }
    .remove:hover:enabled { color: var(--error-text); }
</style>
