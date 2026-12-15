<script>
    import { untrack } from 'svelte';
    import DialogFrame from '../dialogs/DialogFrame.svelte';
    import MarkdownField from './MarkdownField.svelte';
    import instructions from '../../../src/voice-instructions.cjs';

    let { entry, text, labels, saveLabel, onResult } = $props();
    let name = $state(untrack(() => entry?.name ?? ''));
    let body = $state(untrack(() => entry?.body ?? ''));
    let frame;
    let closing = $state(false);
    const formId = $props.id();

    async function finish(result) {
        if (closing) return;
        closing = true;
        await frame.close();
        onResult(result);
    }

    function submit(event) {
        event.preventDefault();
        if (closing || !name.trim() || !body.trim()) return;
        void finish({ id: entry?.id ?? crypto.randomUUID(), name: name.trim(), body });
    }

    const cancel = () => finish(null);
</script>

<DialogFrame bind:this={frame} title={entry ? text.edit : text.add} closeLabel={labels.close}
    size="full" busy={closing} onDismiss={cancel} onBackdrop={cancel}>
    <form id={formId} onsubmit={submit}>
        <label>
            <span>{text.name}</span>
            <input type="text" bind:value={name} data-dialog-autofocus maxlength={instructions.instructionNameLimit} required />
        </label>
        <MarkdownField label={text.body} value={body} fill onInput={(value) => body = value} />
    </form>

    {#snippet actions()}
        <button class="button secondary" type="button" disabled={closing} onclick={cancel}>{labels.cancel}</button>
        <button class="button primary" type="submit" form={formId} disabled={closing || !name.trim() || !body.trim()}>{saveLabel}</button>
    {/snippet}
</DialogFrame>

<style>
    form { display: flex; flex-direction: column; min-width: 0; height: 100%; gap: 14px; }
    label { display: grid; gap: 5px; color: var(--muted); font-size: 13px; }
    input {
        width: min(100%, 520px); padding: 8px 10px; border: 1px solid var(--border-strong);
        border-radius: var(--radius-control); background: var(--canvas); color: var(--text); font: inherit;
    }
</style>
