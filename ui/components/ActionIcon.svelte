<script>
    let { type } = $props();
</script>

<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"
    stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    {#if type === 'plus'}
        <path d="M12 5v14M5 12h14" />
    {:else if type === 'all'}
        <path d="m2 12 4 4 8-8m-3 7 1 1 8-8" />
    {:else if type === 'trash'}
        <path d="M4 7h16M9 7V4h6v3m2 0-.8 13H7.8L7 7m3 4v5m4-5v5" />
    {:else if type === 'check'}
        <path d="m5 12 4 4 10-10" />
    {:else if type === 'warning'}
        <path d="M12 4 3 19h18L12 4Zm0 6v3m0 3h.01" />
    {:else if type === 'edit'}
        <path d="m15 6 3 3M5 19l4-.8L20 7l-3-3L6 15Z" />
    {:else if type === 'publish'}
        <path d="M12 15V4m-4 4 4-4 4 4M5 14v5h14v-5" />
    {:else if type === 'copy'}
        <rect x="8" y="8" width="12" height="12" rx="2" />
        <path d="M15 4H6a2 2 0 0 0-2 2v9" />
    {:else if type === 'play'}
        <path d="M8 5v14l11-7z" />
    {:else if type === 'stop'}
        <rect x="6" y="6" width="12" height="12" rx="2" />
    {:else if type === 'translate'}
        <path d="M2 5h12M8 2v3m4 0C11 10 7 14 3 16M5 8l6 6m1 7 5-12 5 12m-8-4h6"/>
    {:else if type === 'wave'}
        <path d="M3 10v4m4-8v12m5-15v18m5-14v10m4-7v4"/>
    {:else if type === 'down'}
        <path d="m6 9 6 6 6-6"/>
    {:else if type === 'regenerate'}
        <path d="M20 6v5h-5m5 0a8 8 0 1 0-2 6" />
    {:else if type === 'move-up'}
        <path d="M12 19V5m-6 6 6-6 6 6" />
    {:else if type === 'eye'}
        <path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12Z" />
        <circle cx="12" cy="12" r="2.5" />
    {:else if type === 'keyboard'}
        <rect x="2.5" y="5" width="19" height="14" rx="2" />
        <path d="M6 9h1m4 0h1m4 0h1M6 13h1m4 0h1m4 0h1M8 16h8" />
    {:else if type === 'magnet'}
        <path d="M4 13V5h5v8a3 3 0 0 0 6 0V5h5v8a8 8 0 0 1-16 0ZM4 9h5m6 0h5" />
    {:else if type === 'marker'}
        <path d="M6 3h12v17l-6-4-6 4Z" />
    {:else if type === 'scene-scan'}
        <path d="M8 3H4v4m12-4h4v4M4 17v4h4m12-4v4h-4M7 16h10M7 13l3-4 3 3 2-2 2 3" />
    {/if}
</svg>

<style>svg { width: 18px; height: 18px; display: block; }</style>
