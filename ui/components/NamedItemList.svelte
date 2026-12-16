<script>
    import ActionIcon from './ActionIcon.svelte';

    let { entries, selected, disabled = false, actions, onSelect, wrapActions = false } = $props();
</script>

<ul class="named-items">
    {#each entries as entry (entry.id)}
        <li class:wrap-actions={wrapActions}>
            {#if onSelect}
                <button class="select" type="button" aria-pressed={selected === undefined ? undefined : selected === entry.id}
                    {disabled} onclick={() => onSelect(entry)}>
                    <span>{entry.name}</span>
                    {#if selected === entry.id}<ActionIcon type="check" />{/if}
                </button>
            {:else}
                <span class="name">{entry.name}</span>
                {#if wrapActions && actions}
                    <div class="actions">{@render actions(entry)}</div>
                {:else}
                    {@render actions?.(entry)}
                {/if}
            {/if}
        </li>
    {/each}
</ul>

<style>
    .named-items { min-width: 0; display: grid; gap: 4px; padding: 0; margin: 0; list-style: none; }
    li {
        min-width: 0; display: flex; align-items: center; padding-inline: 5px;
        border: 1px solid var(--border); border-radius: var(--radius-control);
        background: var(--canvas);
    }
    li:has(.select[aria-pressed='true']) { border-color: var(--accent-text); background: var(--selection); }
    .name, .select span { min-width: 0; overflow-wrap: anywhere; font-weight: 650; }
    .name { flex: 1; padding: 7px 3px; }
    .wrap-actions { flex-wrap: wrap; }
    .wrap-actions .name { flex-basis: 3.5em; }
    .actions { display: flex; margin-inline-start: auto; }
    .select {
        width: 100%; min-height: 32px; display: flex; align-items: center; justify-content: space-between;
        gap: 6px; padding: 4px; border: 0; background: transparent; color: var(--text);
        font: inherit; text-align: start; cursor: pointer;
    }
    .select:disabled { cursor: default; opacity: .7; }
    .select:hover:enabled { color: var(--accent-text); }
    .select :global(svg) { flex-shrink: 0; color: var(--accent-text); }
</style>
