<script>
    import { onMount, tick } from 'svelte';
    import { addNotificationModal } from '../notifications/notifications.mjs';

    let {
        title, closeLabel, size = 'compact', dim = true, busy = false, horizontalScroll = false, dismissOnEscape = true,
        body = $bindable(), onDismiss, onBackdrop, children, controls, actions, headerStatus, flushBody = false,
    } = $props();
    const titleId = $props.id();
    let dialog;
    let closing = $state(false);
    let pressedOutside = false;
    let removeNotificationModal;

    onMount(() => {
        dialog.showModal();
        removeNotificationModal = addNotificationModal(dialog);
        dialog.querySelector('[data-dialog-autofocus]')?.focus();
        return () => {
            removeNotificationModal?.();
            removeNotificationModal = undefined;
            if (dialog?.open) dialog.close();
        };
    });

    export async function close() {
        if (!dialog?.open || closing) return;
        closing = true;
        await tick();
        const fade = dialog.getAnimations().find((animation) => animation.animationName?.includes('frame-out'));
        await fade?.finished.catch(() => {});
        if (dialog.open) dialog.close();
        removeNotificationModal?.();
        removeNotificationModal = undefined;
    }

    function dismiss(event) {
        event.preventDefault();
        if (dismissOnEscape && !busy && !closing) onDismiss?.();
    }

    function outside(event) {
        if (event.target !== dialog) return false;
        const bounds = dialog.getBoundingClientRect();
        return event.clientX < bounds.left || event.clientX >= bounds.right
            || event.clientY < bounds.top || event.clientY >= bounds.bottom;
    }
</script>

<dialog
    bind:this={dialog}
    aria-labelledby={titleId}
    aria-busy={busy}
    class:full={size === 'full'}
    class:wide={size === 'wide'}
    class:dim
    class:closing
    oncancel={dismiss}
    onpointerdown={(event) => pressedOutside = event.isPrimary && event.button === 0 && outside(event)}
    onpointercancel={() => pressedOutside = false}
    onclick={(event) => {
        if (dim && pressedOutside && outside(event) && !busy && !closing) onBackdrop?.();
        pressedOutside = false;
    }}
>
    <header>
        <h2 id={titleId}>{title}</h2>
        {#if headerStatus}<div class="header-status">{@render headerStatus()}</div>{/if}
        {#if onDismiss}
            <button type="button" class="dismiss" aria-label={closeLabel} disabled={busy || closing} onclick={onDismiss}>×</button>
        {/if}
    </header>
    {#if controls}<div class="controls">{@render controls()}</div>{/if}
    <div class="body" class:flush={flushBody} class:horizontal-scroll={horizontalScroll} bind:this={body}>{@render children?.()}</div>
    {#if actions}<footer>{@render actions()}</footer>{/if}
</dialog>

<style>
    dialog {
        --edge: clamp(12px, 2.5vw, 22px);
        --motion-time: 160ms;
        position: fixed;
        inset: 33.333% auto auto 50%;
        transform: translate(-50%, max(-50%, calc(var(--edge) - 33.333dvh)));
        box-sizing: border-box;
        width: min(540px, calc(100% - var(--edge) * 2));
        max-width: none;
        max-height: calc(100dvh - var(--edge) * 2);
        overflow: hidden;
        margin: 0;
        padding: 0;
        border: 1px solid var(--border-strong);
        border-radius: 14px;
        background: var(--surface);
        color: var(--text);
        box-shadow: 0 28px 84px var(--dialog-shadow);
    }

    dialog[open] { display: flex; flex-direction: column; animation: frame-in var(--motion-time) ease-out both; }
    dialog.closing { animation: frame-out var(--motion-time) ease-in both; }
    dialog.wide { width: min(680px, calc(100% - var(--edge) * 2)); }

    dialog.full {
        inset: var(--edge);
        transform: none;
        width: auto;
        height: auto;
    }

    dialog::backdrop { background: transparent; }
    dialog.dim::backdrop { background: var(--dialog-dim); animation: frame-in var(--motion-time) ease-out both; }
    dialog.dim.closing::backdrop { animation: frame-out var(--motion-time) ease-in both; }

    header {
        flex: none;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding: 15px var(--edge);
        border-bottom: 1px solid var(--border);
    }

    h2 { margin: 0; font-size: 23px; letter-spacing: -.025em; }

    .dismiss {
        flex: none;
        width: 32px;
        height: 32px;
        border: 0;
        border-radius: 6px;
        background: transparent;
        color: var(--muted);
        font: 24px/1 system-ui;
        cursor: pointer;
    }

    .dismiss:hover { background: var(--selection); color: var(--text); }
    .dismiss:disabled { opacity: .55; cursor: not-allowed; }

    .body { flex: 1 1 auto; min-height: 0; overflow-y: auto; overscroll-behavior: contain; padding: 18px var(--edge) 20px; }
    .header-status { margin-inline-start: auto; }
    .body.flush { padding: 0; }
    .body.horizontal-scroll { overflow: auto; }
    .controls { flex: none; padding: 10px var(--edge); border-bottom: 1px solid var(--border); }

    footer {
        flex: none;
        display: flex;
        flex-wrap: wrap;
        justify-content: flex-end;
        gap: 9px;
        padding: 14px var(--edge);
        border-top: 1px solid var(--border);
    }

    @keyframes frame-in { from { opacity: 0; } to { opacity: 1; } }
    @keyframes frame-out { to { opacity: 0; } }

    @media (prefers-reduced-motion: reduce) { dialog { --motion-time: 0ms; } }
</style>
