<script>
    import { tick } from 'svelte';
    import { fly } from 'svelte/transition';
    import { cubicOut, cubicIn } from 'svelte/easing';
    import { notifications, notificationModals } from './notifications.mjs';
    import { locales } from '../../locales/index.mjs';

    let { preferences } = $props();
    const text = $derived(locales[$preferences.language].notifications);
    let surface = $state();
    let home = $state();
    const target = $derived($notificationModals.at(-1) ?? home);

    $effect(() => {
        if (!surface || !target) return;
        if (surface.parentNode !== target) {
            if (surface.matches(':popover-open')) surface.hidePopover();
            target.append(surface);
        }
        if (!surface.matches(':popover-open')) surface.showPopover();
    });

    function motion(outgoing = false) {
        return matchMedia('(prefers-reduced-motion: reduce)').matches ? { duration: 0 }
            : { x: 420, duration: outgoing ? 205 : 270, easing: outgoing ? cubicIn : cubicOut };
    }

    function action(item, choice) {
        notifications.dismiss(item.id);
        choice.run?.();
    }

    async function pin(item, button) {
        const retainFocus = document.activeElement === button;
        notifications.pin(item.id);
        if (retainFocus) {
            await tick();
            surface.querySelector(`[data-notification="${item.id}"] .close`)?.focus();
        }
    }
</script>

<div bind:this={home}>
    <aside popover="manual" bind:this={surface} class="notifications" data-shortcut-scope="native" aria-label={text.region}>
        {#each $notifications as item (item.id)}
            <article class="notification" data-notification={item.id} data-kind={item.type} in:fly={motion()} out:fly={motion(true)}>
                <div class="icon" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
                        {#if item.type === 'warning'}
                            <path d="M10.3 4.1 2.7 17.3a1.8 1.8 0 0 0 1.5 2.7h15.6a1.8 1.8 0 0 0 1.5-2.7L13.7 4.1a2 2 0 0 0-3.4 0Z M12 9v4m0 3h.01" />
                        {:else if item.type === 'success'}
                            <circle cx="12" cy="12" r="9" /><path d="m8 12 2.7 2.7L16 9" />
                        {:else if item.type === 'error'}
                            <circle cx="12" cy="12" r="9" /><path d="M12 7.5v5.3m0 3.2h.01" />
                        {:else}
                            <circle cx="12" cy="12" r="9" /><path d="M12 11.5v4.3m0-7.8h.01" />
                        {/if}
                    </svg>
                </div>
                <div class="copy" role={item.type === 'error' ? 'alert' : 'status'}>
                    <strong>{item.title ?? text[item.type]}</strong>
                    <p>{item.message}</p>
                    {#if item.details?.length}
                        <ul aria-label={text.details}>
                            {#each item.details as detail}<li>{detail}</li>{/each}
                        </ul>
                    {/if}
                </div>
                {#if item.duration}
                    <button class="pin" type="button" title={text.pin} aria-label={text.pin} onclick={(event) => pin(item, event.currentTarget)}></button>
                    <div class="timer" aria-hidden="true" style:--duration={`${item.duration}ms`}></div>
                {:else}
                    <button class="close" type="button" title={text.close} aria-label={text.close} onclick={() => notifications.dismiss(item.id)}>
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg>
                    </button>
                {/if}
                {#if item.actions?.length}
                    <div class="actions">
                        {#each item.actions as choice}
                            <button type="button" class:primary={choice.primary} onclick={() => action(item, choice)}>{choice.label}</button>
                        {/each}
                    </div>
                {/if}
            </article>
        {/each}
    </aside>
</div>

<style>
    .notifications {
        position: fixed;
        inset: auto clamp(9px, 2vw, 22px) clamp(9px, 2vw, 22px) auto;
        z-index: 20;
        width: min(390px, calc(100dvw - 20px));
        max-height: calc(100dvh - 20px);
        margin: 0;
        padding: 3px;
        border: 0;
        background: transparent;
        overflow: visible;
        pointer-events: none;
    }
    .notifications:popover-open { display: flex; flex-direction: column; gap: 9px; }
    .notification {
        --tone: var(--notification-info);
        display: grid;
        position: relative;
        flex: 0 1 auto;
        min-height: 0;
        grid-template-columns: 31px minmax(0, 1fr) auto;
        align-items: start;
        gap: 7px 10px;
        padding: 12px 10px 12px 13px;
        overflow: hidden;
        border: 1px solid color-mix(in srgb, var(--tone) 42%, var(--border));
        border-inline-start: 4px solid var(--tone);
        border-radius: var(--radius-panel);
        background: color-mix(in srgb, var(--tone) 11%, var(--surface));
        box-shadow: 0 10px 27px var(--dialog-shadow);
        color: var(--text);
        pointer-events: auto;
    }
    [data-kind='success'] { --tone: var(--notification-success); }
    [data-kind='warning'] { --tone: var(--warning-text); }
    [data-kind='error'] { --tone: var(--error-text); }
    .icon {
        display: grid;
        place-items: center;
        height: 31px;
        border-radius: 9px;
        color: var(--tone);
        background: color-mix(in srgb, var(--tone) 15%, var(--surface));
    }
    svg { width: 18px; height: 18px; }
    .copy { grid-column: 2; min-width: 0; overflow-wrap: anywhere; font-size: 13px; }
    strong { color: var(--tone); font-weight: 720; }
    p { margin: 2px 0 0; white-space: pre-line; }
    ul { margin: 6px 0 0; padding-inline-start: 16px; max-height: min(24dvh, 132px); overflow: auto; overscroll-behavior: contain; }
    li + li { margin-top: 3px; }
    .close, .actions button { cursor: pointer; color: var(--tone); }
    .close { display: grid; place-items: center; width: 28px; height: 28px; border: 0; background: transparent; border-radius: 6px; }
    .close:hover { background: color-mix(in srgb, var(--tone) 15%, var(--surface)); }
    .close:focus-visible { outline-offset: -2px; }
    .pin { position: absolute; inset: 0; z-index: 1; background: transparent; border: 0; cursor: pointer; }
    .pin:focus-visible { outline-offset: -4px; }
    .actions { grid-column: 2 / -1; display: flex; flex-wrap: wrap; gap: 6px; z-index: 2; }
    .actions button { padding: 4px 9px; border: 1px solid color-mix(in srgb, var(--tone) 40%, var(--border)); border-radius: 6px; background: transparent; font-size: 12px; font-weight: 660; }
    .actions button.primary, .actions button:hover { background: color-mix(in srgb, var(--tone) 18%, var(--surface)); }
    .timer { position: absolute; inset: auto 0 0; height: 3px; background: var(--tone); opacity: .8; transform-origin: left center; animation: countdown var(--duration) linear forwards; }
    @keyframes countdown { to { transform: scaleX(0); } }
    @media (max-height: 460px) {
        .notifications:popover-open { max-height: 48dvh; gap: 5px; }
        .notification { padding-block: 7px; grid-template-rows: minmax(0, auto) auto; }
        .copy { overflow: auto; }
    }
</style>
