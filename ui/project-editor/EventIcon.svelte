<script>
    let { type, size = 18 } = $props();
</script>

<svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor"
    stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    {#if type === 'click'}
        <path d="M5 4l1.5 14 3.4-3.4 3.2 5.2 2.8-1.6-3.3-5.3 4.9-.3L5 4zm13 1v6m-3-3h6" />
    {:else if type === 'pointer'}
        <path d="M5 4l1.5 14 3.4-3.4 3.2 5.2 2.8-1.6-3.3-5.3 4.9-.3L5 4z" />
    {:else if type === 'zoom'}
        <circle cx="10.5" cy="10.5" r="6.5" />
        <path d="M15.2 15.2l4.8 4.8m-12-9.5h5m-2.5-2.5v5" />
    {:else if type === 'voiceover'}
        <rect x="9" y="3" width="6" height="11" rx="3" />
        <path d="M5.5 10.5v.5a6.5 6.5 0 0 0 13 0v-.5M12 17.5V21m-3 0h6" />
    {:else if type === 'freeze'}
        <path d="M12 3v18M4.2 7.5l15.6 9m0-9-15.6 9M9 5l3 3 3-3m-6 14 3-3 3 3M5 10.5l4-.8-.8-4M19 13.5l-4 .8.8 4M5 13.5l4 .8-.8 4M19 10.5l-4-.8.8-4" />
    {:else if type === 'cut'}
        <circle cx="6" cy="6" r="3" /><circle cx="6" cy="18" r="3" />
        <path d="m8.2 8.2 12.3 12.3M8.2 15.8 20.5 3.5" />
    {:else if type === 'slowdown'}
        <path d="M6 17a7.5 7.5 0 1 1 12 0H6Zm6-3 3-4" />
        <path d="M10 20h4" />
    {/if}
</svg>
