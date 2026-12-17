<script>
    import { tick } from 'svelte';
    import ActionIcon from './ActionIcon.svelte';
    import SplitButton from './SplitButton.svelte';

    let { label, title, clearLabel, disabled, onChoose, onClear } = $props();
    let trigger;

    async function clear() {
        await onClear();
        await tick();
        if (document.activeElement === document.body) trigger?.focus();
    }
</script>

<SplitButton wide>
    {#snippet main()}
        <button type="button" class="button secondary split-main" aria-haspopup="dialog" {title} {disabled}
            bind:this={trigger} onclick={(event) => onChoose(event.currentTarget)}>
            <span>{label}</span>
        </button>
    {/snippet}
    {#snippet side()}
        {#if onClear}
            <button type="button" class="button secondary split-side" {disabled} aria-label={clearLabel} title={clearLabel}
                onclick={clear}><ActionIcon type="trash" /></button>
        {/if}
    {/snippet}
</SplitButton>

<style>
    .button { min-height: 31px; padding: 4px 7px; font-size: 12px; }
    .split-main { justify-content: flex-start; }
    .split-main span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .button.split-side { width: 31px; color: var(--muted); }
    .button.split-side:hover:enabled { color: var(--error-text); }
</style>
