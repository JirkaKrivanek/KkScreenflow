<script>
    import { untrack } from 'svelte';
    import DialogFrame from './DialogFrame.svelte';
    import ProgressMeter from './ProgressMeter.svelte';
    import { notify } from '../notifications/notifications.mjs';
    import { locales } from '../../locales/index.mjs';

    let { caption, message, step, detail, value, language = 'en', dim = true, size = 'compact', abort } = $props();
    const title = untrack(() => caption);
    let frame;
    let abortRequested = $state(false);
    let closing = $state(false);
    let progress = $derived(typeof value === 'number' && Number.isFinite(value)
        ? Math.min(100, Math.max(0, value))
        : null);

    export function close() {
        closing = true;
        return frame?.close();
    }

    async function requestAbort() {
        if (abortRequested || closing) return;
        abortRequested = true;
        try {
            await abort.action();
        } catch {
            abortRequested = false;
            notify((locales[document.documentElement.lang] ?? locales[language]).notifications.abortFailed, { type: 'error' });
        }
    }
</script>

{#snippet abortButton()}
    <button class="button secondary" type="button" disabled={abortRequested || closing} onclick={requestAbort}>{abort.label}</button>
{/snippet}

<DialogFrame bind:this={frame} {title} {dim} {size} dismissOnEscape={false} actions={abort ? abortButton : undefined}>
    {#if progress !== null}
        <ProgressMeter value={progress} label={title} {language} />
    {/if}
    {#if progress === null || message || detail}
        <div class:indeterminate={progress === null} class:spinner-only={progress === null && !message && !detail}
            class:progress-message={progress !== null}>
            {#if progress === null}
                <span class="spinner" role="progressbar" aria-label={title}></span>
            {/if}
            {#if message || detail}
                <div class="status" role="status">
                    {#if message}
                        <p>{message}{#if step}<span class="step">{` · ${step}`}</span>{/if}</p>
                    {/if}
                    {#if detail}
                        <p class="detail">{detail}</p>
                    {/if}
                </div>
            {/if}
        </div>
    {/if}
</DialogFrame>

<style>
    .indeterminate { display: flex; align-items: center; gap: 14px; }
    .spinner-only { justify-content: center; }
    .spinner {
        flex: none;
        width: 28px;
        height: 28px;
        border-radius: 50%;
        background: conic-gradient(from 25deg, var(--border) 52%, var(--accent-text));
        mask-image: radial-gradient(farthest-side, transparent calc(100% - 3px), black calc(100% - 2px));
        animation: spin 850ms linear infinite;
    }

    .status { display: grid; min-width: 0; gap: 4px; }
    p { margin: 0; color: var(--text); overflow-wrap: anywhere; }
    .detail { color: var(--muted); font-size: 13px; }
    .step { font-variant-numeric: tabular-nums; white-space: nowrap; }
    .progress-message { margin-block-start: 10px; }
    @keyframes spin { to { transform: rotate(360deg); } }
    @media (prefers-reduced-motion: reduce) { .spinner { animation: none; } }
</style>
