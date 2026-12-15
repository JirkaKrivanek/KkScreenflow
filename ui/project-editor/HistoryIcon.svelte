<script>
    let { redo = false } = $props();
</script>

<svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor"
    stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M8.5 5.5 4 10l4.5 4.5M4 10h10.75a4.25 4.25 0 1 1 0 8.5h-3.5"
        transform={redo ? 'translate(24 0) scale(-1 1)' : undefined} />
</svg>
