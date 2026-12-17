<script>
    let { main, side, children, element = $bindable(), wide = false } = $props();
</script>

<div class="split-button" class:wide bind:this={element}>
    {@render main()}
    {@render side?.()}
    {@render children?.()}
</div>

<style>
    .split-button { position: relative; display: flex; align-items: stretch; min-width: 0; }
    .split-button:has(> :global(.split-side)) > :global(.split-main) {
        border-start-end-radius: 0;
        border-end-end-radius: 0;
    }
    .split-button > :global(.split-side) {
        border-start-start-radius: 0;
        border-end-start-radius: 0;
        border-inline-start-width: 0;
    }
    .split-button > :global(.split-side.primary) { border-inline-start: 1px solid #ffffff66; }
    .wide { width: 100%; }
    .wide > :global(.split-main) { flex: 1; min-width: 0; }
    .wide > :global(.split-side) { flex: none; }
</style>
