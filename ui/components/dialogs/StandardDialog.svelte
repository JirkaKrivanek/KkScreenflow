<script>
    import DialogFrame from './DialogFrame.svelte';

    let {
        kind = 'info', title, message, labels, size = 'compact', dim = true, closeOnDim,
        textLabel, value = $bindable(''), maxlength, confirmLabel, disabled = false, busy = false,
        beforeConfirm, onResult, fields,
    } = $props();

    const formId = $props.id();
    let frame;
    let finishing = $state(false);
    let checking = $state(false);
    let notification = $derived(kind === 'info' || kind === 'warning' || kind === 'error');
    let canDismissFromDim = $derived(closeOnDim ?? notification);
    let locked = $derived(busy || checking || finishing);
    let cancelAction = $derived(notification ? 'ok' : kind === 'question' ? 'no' : 'cancel');

    async function finish(action) {
        if (finishing || busy || checking) return;
        finishing = true;
        await frame.close();
        onResult?.({ action, value: kind === 'text' && action === 'confirm' ? value : undefined });
    }

    async function submit(event) {
        event.preventDefault();
        if (locked || disabled) return;
        if (beforeConfirm) {
            checking = true;
            try {
                if (!await beforeConfirm(value)) return;
            } finally {
                checking = false;
            }
        }
        await finish(kind === 'question' ? 'yes' : kind === 'text' ? 'confirm' : 'ok');
    }
</script>

<DialogFrame
    bind:this={frame} {title} closeLabel={labels.close} {dim} {size} busy={locked}
    onDismiss={() => finish(cancelAction)} onBackdrop={canDismissFromDim ? () => finish(cancelAction) : undefined}
>
    <form id={formId} onsubmit={submit}>
        {#if message}
            <div class="message" class:with-icon={notification}>
                {#if notification}
                    <span class={`status ${kind}`} aria-hidden="true">{kind === 'info' ? 'i' : '!'}</span>
                    <span class="visually-hidden">{labels[kind]}</span>
                {/if}
                <p>{message}</p>
            </div>
        {/if}
        {#if kind === 'text'}
            <label class="field">
                <span>{textLabel}</span>
                <input type="text" bind:value {maxlength} data-dialog-autofocus disabled={locked} required>
            </label>
        {/if}
        {@render fields?.()}
    </form>

    {#snippet actions()}
        {#if !notification}
            <button class="button secondary" type="button" disabled={locked}
                data-dialog-autofocus={kind === 'question' ? '' : undefined}
                onclick={() => finish(cancelAction)}>{kind === 'question' ? labels.no : labels.cancel}</button>
        {/if}
        <button class="button primary" type="submit" form={formId} disabled={locked || disabled}
            data-dialog-autofocus={notification ? '' : undefined}>
            {confirmLabel ?? (kind === 'question' ? labels.yes : labels.ok)}
        </button>
    {/snippet}
</DialogFrame>

<style>
    form { display: grid; gap: 14px; }
    .field { display: grid; gap: 7px; color: var(--text); font-size: 13px; font-weight: 600; }
    input {
        min-width: 0;
        min-height: 40px;
        padding: 8px 11px;
        border: 1px solid var(--border-strong);
        border-radius: var(--radius-control);
        background: var(--canvas);
        color: var(--text);
        font: 14px system-ui, sans-serif;
    }

    .message { display: grid; align-items: start; gap: 10px; }
    .message.with-icon { grid-template-columns: auto minmax(0, 1fr); }
    .message p { margin: 0; white-space: pre-line; overflow-wrap: anywhere; }
    .status { display: grid; place-items: center; width: 21px; height: 21px; border: 1px solid currentColor; border-radius: 50%; font-weight: 700; }
    .status.info { color: var(--accent-text); }
    .status.warning { color: var(--warning-text); }
    .status.error { color: var(--error-text); }
    .visually-hidden { position: absolute; width: 1px; height: 1px; clip-path: inset(50%); overflow: hidden; white-space: nowrap; }
    .button { min-height: 40px; }
</style>
