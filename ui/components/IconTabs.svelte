<script>
    import ActionIcon from './ActionIcon.svelte';

    let { id, label, tabs, selected, onSelect, showLabels = false } = $props();
    let tabList;

    function navigate(event, index) {
        if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
        const count = tabs.length;
        const next = {
            ArrowLeft: (index + count - 1) % count,
            ArrowRight: (index + 1) % count,
            Home: 0,
            End: count - 1,
        }[event.key];
        if (!Number.isInteger(next)) return;
        event.preventDefault();
        onSelect(tabs[next].id);
        tabList.children[next].focus();
    }
</script>

<div class="tabs" class:labeled={showLabels} role="tablist" aria-label={label} data-shortcut-scope="native"
    style:--tab-count={tabs.length} bind:this={tabList}>
    {#each tabs as tab, index (tab.id)}
        <button type="button" role="tab" id={`${id}-tab-${tab.id}`}
            aria-controls={`${id}-panel-${tab.id}`} aria-selected={selected === tab.id}
            tabindex={selected === tab.id ? 0 : -1} aria-label={tab.label} title={tab.label}
            onclick={() => onSelect(tab.id)} onkeydown={(event) => navigate(event, index)}>
            {#if tab.icon}<ActionIcon type={tab.icon} />{/if}
            {#if showLabels}<span>{tab.label}</span>{/if}
        </button>
    {/each}
</div>

<style>
    .tabs {
        display: flex;
        flex-wrap: wrap;
        flex: none;
        gap: 2px 1px;
        padding: 5px 2px;
        border-bottom: 1px solid var(--border);
    }
    button {
        display: grid;
        place-items: center;
        width: clamp(24px, calc((100% + 1px) / var(--tab-count) - 1px), 27px);
        height: 28px;
        padding: 0;
        border: 1px solid transparent;
        border-radius: var(--radius-control);
        background: transparent;
        color: var(--muted);
        cursor: pointer;
    }
    .labeled { gap: 4px; padding: 0 0 8px; }
    .labeled button {
        display: flex;
        justify-content: center;
        flex: 1 1 auto;
        width: auto;
        height: auto;
        min-height: 34px;
        padding: 4px 8px;
        gap: 5px;
        font-size: 13px;
    }
    button:is(:hover, [aria-selected='true']) {
        color: var(--text);
        background: var(--selection);
    }
    button[aria-selected='true'] { border-color: var(--accent-text); }
    button:focus-visible { outline-offset: 0; }
</style>
