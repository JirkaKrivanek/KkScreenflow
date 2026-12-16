<script>
    let { title, children, actions, titleAddon, toolbar, wrapHeader = false, scroll = false, content = $bindable(), onBlankClick } = $props();
</script>

<section class="panel" aria-label={title}>
    <header class:wrap={wrapHeader}>
        <div class="heading">
            <h2 title={title}>{title}</h2>
            {@render titleAddon?.()}
        </div>
        {@render actions?.()}
    </header>
    {@render toolbar?.()}
    <div bind:this={content} class="content" class:scroll role={onBlankClick ? 'group' : undefined} onpointerup={(event) => {
        if (event.button === 0 && !event.target.closest('button')) onBlankClick?.();
    }}>{@render children()}</div>
</section>

<style>
    .panel {
        display: flex;
        flex-direction: column;
        min-width: 0;
        height: 100%;
        border: 1px solid var(--border);
        border-radius: var(--radius-panel);
        background: var(--surface);
        overflow: hidden;
    }
    header.wrap { flex-wrap: wrap; }

    header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 6px;
        flex: none;
        padding: 11px 14px;
        border-bottom: 1px solid var(--border);
    }

    h2 {
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        margin: 0;
        font-size: 15px;
        font-weight: 690;
        letter-spacing: -.015em;
    }
    .heading { display: flex; align-items: center; gap: 7px; min-width: 0; }

    .content { flex: 1; min-height: 0; padding: 12px; }
    .content.scroll { overflow: auto; overscroll-behavior: contain; }
    @media (max-height: 520px) {
        header { padding: 5px 9px; }
        h2 { font-size: 13px; }
        .content { padding: 6px; }
    }
</style>
