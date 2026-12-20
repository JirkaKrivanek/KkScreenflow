<script>
    let { title, heading = 'h3', children } = $props();
    const id = $props.id();
</script>

<section aria-labelledby={id}>
    <svelte:element this={heading} {id} class="title">{title}</svelte:element>
    {@render children()}
</section>

<style>
    section {
        min-width: 0;
        border: 1px solid var(--border-strong);
        border-radius: var(--radius-panel);
        background: var(--canvas);
    }
    .title {
        margin: 0;
        padding: 9px 13px;
        border-block-end: 1px solid var(--border);
        border-start-start-radius: calc(var(--radius-panel) - 1px);
        border-start-end-radius: calc(var(--radius-panel) - 1px);
        background: var(--selection);
        color: var(--text);
        font-size: 14px;
    }
</style>
