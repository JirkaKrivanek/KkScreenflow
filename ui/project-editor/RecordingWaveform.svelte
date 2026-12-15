<script>
    import { decodeEnvelope } from './waveform.mjs';

    let { loadAudio, eventId, code, progress, unavailable } = $props();
    let peaks = $state.raw(null);
    let failed = $state(false);
    $effect(() => {
        let cancelled = false;
        peaks = null;
        failed = false;
        const request = loadAudio(eventId, code);
        void request.then(async ({ value }) => {
            if (cancelled) return;
            if (!value?.bytes) throw Error();
            const decoded = await decodeEnvelope(value.bytes);
            if (!cancelled) peaks = decoded;
        }).catch(() => { if (!cancelled) failed = true; });
        return () => { cancelled = true; };
    });
</script>

<div class="waveform">
    {#if peaks}
        <svg viewBox="0 0 384 36" preserveAspectRatio="none" aria-hidden="true">
            {#each peaks as peak, i}
                {@const height = Math.max(2, 34 * peak)}
                <rect x={4*i} y={(36-height)/2} width="2.6" {height} rx="1.3" class:heard={i < progress * peaks.length}/>
            {/each}
        </svg>
    {:else if failed}
        <span>{unavailable}</span>
    {/if}
</div>

<style>
    .waveform { flex: 1; min-width: 65px; color: var(--muted); font-size: 12px; }
    svg { display: block; width: 100%; height: 34px; fill: var(--border-strong); }
    rect.heard { fill: var(--accent-text); }
</style>
