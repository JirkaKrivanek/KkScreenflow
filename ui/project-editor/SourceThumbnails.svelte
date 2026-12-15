<script>
    import { onMount, untrack } from 'svelte';
    import { filmGap, thumbnailSlots } from './thumbnail-layout.mjs';
    import { openVideoWorker } from './video-worker.mjs';

    let { url, clock, pixels, scrollLeft, width, rowHeight, display } = $props();
    let tileHeight = $derived(rowHeight - 2 - 2 * filmGap);
    let decodeHeight = $derived(Math.min(240, Math.max(96, Math.ceil(tileHeight / 48) * 48)));
    let tileWidth = $derived(tileHeight * display.width / display.height);
    let slots = $derived(thumbnailSlots(clock, pixels - 2, scrollLeft, width, tileWidth));
    let cache = $state.raw(new Map());
    let worker;
    let pending = false;
    let timer;

    function schedule() {
        clearTimeout(timer);
        timer = setTimeout(request, 50);
    }

    function request() {
        if (!worker || pending) return;
        const missing = new Map();
        for (const { frame, time } of slots) {
            if ((cache.get(frame)?.height ?? 0) < decodeHeight) missing.set(frame, { frame, time });
            if (missing.size >= 12) break;
        }
        if (!missing.size) return;
        pending = true;
        worker.postMessage({ url, frames: [...missing.values()], height: decodeHeight });
    }

    function saveThumbnail(frame, height, blob) {
        const updated = new Map(cache);
        const previous = updated.get(frame)?.src;
        if (previous && blob) URL.revokeObjectURL(previous);
        updated.set(frame, { height, src: blob ? URL.createObjectURL(blob) : previous });
        const visible = new Set(slots.map((slot) => slot.frame));
        for (const [key, { src }] of updated) {
            if (updated.size <= Math.max(180, visible.size + 24)) break;
            if (visible.has(key)) continue;
            if (src) URL.revokeObjectURL(src);
            updated.delete(key);
        }
        cache = updated;
    }

    $effect(() => {
        void slots;
        void decodeHeight;
        untrack(schedule);
    });

    onMount(() => {
        let connection;
        const stopWorker = () => {
            connection?.close();
            connection = null;
            worker = undefined;
        };
        try {
            connection = openVideoWorker();
            worker = connection.worker;
            worker.onerror = stopWorker;
            worker.onmessage = ({ data }) => {
                if (data.unavailable) {
                    stopWorker();
                } else if (data.done) {
                    pending = false;
                    schedule();
                } else {
                    saveThumbnail(data.frame, data.height, data.blob);
                }
            };
            schedule();
        } catch (error) {
            console.warn('Screenflow thumbnail worker could not start:', error.message);
        }
        return () => {
            clearTimeout(timer);
            stopWorker();
            for (const { src } of cache.values()) if (src) URL.revokeObjectURL(src);
        };
    });
</script>

<div class="source-thumbnails" aria-hidden="true" style:--film-gap={`${filmGap}px`} style:--tile-width={`${tileWidth}px`}>
    {#each slots as slot (slot.left)}
        {@const src = cache.get(slot.frame)?.src}
        <div class="film-frame" style:left={`${slot.left}px`} style:width={`${slot.width}px`}>
            {#if src}<img {src} alt="" decoding="async" />{/if}
        </div>
    {/each}
</div>

<style>
    .source-thumbnails { position: absolute; inset: var(--film-gap) var(--film-gap) var(--film-gap) 0; overflow: hidden; pointer-events: none; }
    .film-frame { position: absolute; inset-block: 0; border-radius: 6px; overflow: hidden; background: var(--canvas); }
    img { display: block; width: var(--tile-width); height: 100%; object-fit: contain; }
</style>
