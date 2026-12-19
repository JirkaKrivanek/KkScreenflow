<script>
    import EditorPanel from './EditorPanel.svelte';
    import ActionIcon from '../components/ActionIcon.svelte';
    import { eventLabel } from './event-layout.mjs';
    import { shortcutTitle, shortcutAria } from '../shortcuts.mjs';

    let { event, title, duration, removeLabel, previousLabel, nextLabel, neighbors, text, busy, canReveal, platform, shortcuts,
        onNavigate, onReveal, onRemove, children, toolbar, section } = $props();
    let content = $state();
    const eventId = $derived(event?.id);

    $effect(() => {
        void eventId;
        void section;
        if (content) content.scrollTop = 0;
    });
</script>

<EditorPanel title={title ?? eventLabel(event, text)} wrapHeader={Boolean(duration)} scroll {toolbar} bind:content>
    {#snippet titleAddon()}
        {#if duration}<span class="duration-pill" title={text.eventDuration(duration)}>{duration}</span>{/if}
    {/snippet}
    {#snippet actions()}
        <div class="event-navigation">
            {#if event}
                <button type="button" class="button secondary reveal" disabled={busy || !canReveal} onclick={onReveal}
                    title={shortcutTitle(text.goToFrame, 'revealEvent', platform, shortcuts)} aria-label={text.goToFrame}
                    aria-keyshortcuts={shortcutAria('revealEvent', platform, shortcuts)}><ActionIcon type="eye" /></button>
                <span class="divider" aria-hidden="true"></span>
            {/if}
            <button type="button" class="button secondary remove" disabled={busy} onclick={onRemove}
                title={shortcutTitle(removeLabel ?? text.removeSelectedEvent, 'removeEvent', platform, shortcuts)}
                aria-label={removeLabel ?? text.removeSelectedEvent}
                aria-keyshortcuts={shortcutAria('removeEvent', platform, shortcuts)}><ActionIcon type="trash" /></button>
            {#if event}
                <span class="divider" aria-hidden="true"></span>
                <button type="button" class="button secondary previous" disabled={busy || !neighbors.previous} onclick={() => onNavigate('previous')}
                    title={shortcutTitle(previousLabel ?? text.previousEvent, 'previousEvent', platform, shortcuts)}
                    aria-label={previousLabel ?? text.previousEvent}
                    aria-keyshortcuts={shortcutAria('previousEvent', platform, shortcuts)}>
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 12H5m7-7-7 7 7 7" /></svg>
                </button>
                <button type="button" class="button secondary next" disabled={busy || !neighbors.next} onclick={() => onNavigate('next')}
                    title={shortcutTitle(nextLabel ?? text.nextEvent, 'nextEvent', platform, shortcuts)}
                    aria-label={nextLabel ?? text.nextEvent}
                    aria-keyshortcuts={shortcutAria('nextEvent', platform, shortcuts)}>
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14m-7-7 7 7-7 7" /></svg>
                </button>
            {/if}
        </div>
    {/snippet}
    {@render children?.()}
</EditorPanel>

<style>
    .event-navigation { display: flex; flex: none; gap: 3px; align-items: center; margin-inline-start: auto; }
    .duration-pill {
        flex: none; border: 1px solid var(--border); border-radius: 999px; padding: 2px 6px;
        background: var(--canvas); color: var(--muted); font-size: 11px; font-variant-numeric: tabular-nums; white-space: nowrap;
    }
    .button { width: 24px; min-height: 27px; padding: 2px; }
    .divider { width: 1px; align-self: stretch; margin-block: 4px; background: var(--border-strong); }
    .remove:hover:enabled { color: var(--error-text); }
    svg { display: block; width: 17px; height: 17px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
</style>
