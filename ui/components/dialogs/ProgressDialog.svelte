<script>
    import { untrack } from 'svelte';
    import DialogFrame from './DialogFrame.svelte';
    import ProgressMeter from './ProgressMeter.svelte';
    import { notify } from '../notifications/notifications.mjs';
    import { locales } from '../../locales/index.mjs';

    let { caption, message, value, language = 'en', dim = true, size = 'compact', abort } = $props();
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

<DialogFrame bind:this={frame} {title} {dim} {size} actions={abort ? abortButton : undefined}>
    {#if progress === null}
        <div class="indeterminate">
            <span class="spinner" role="progressbar" aria-label={title}></span>
            <p role="status">{message}</p>
        </div>
    {:else}
        <ProgressMeter value={progress} label={title} {language} />
        <p class="progress-message" role="status">{message}</p>
    {/if}
</DialogFrame>

<style>
    .indeterminate { display: flex; align-items: center; gap: 14px; }
    .spinner {
        flex: none;
        width: 27px;
        height: 27px;
        border: 3px solid var(--border);
        border-top-color: var(--accent-text);
        border-radius: 50%;
        animation: spin 850ms linear infinite;
    }

    p { margin: 0; color: var(--muted); overflow-wrap: anywhere; }
    .progress-message { margin-block-start: 10px; }
    @keyframes spin { to { transform: rotate(360deg); } }
    @media (prefers-reduced-motion: reduce) { .spinner { animation: none; } }
</style>
