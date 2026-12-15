<script>
    import { notify } from '../components/notifications/notifications.mjs';
    import DialogFrame from '../components/dialogs/DialogFrame.svelte';
    import ShortcutSettings from '../settings/ShortcutSettings.svelte';

    let { text, errors, closeLabel, platform, shortcuts, saveShortcuts, onSaved, onDismiss } = $props();
    let frame;
    let draft = $state.raw(null);
    let closing = $state(false);
    let writes = Promise.resolve();

    async function close() {
        if (closing) return;
        closing = true;
        await writes;
        await frame.close();
        onDismiss();
    }

    function change(next) {
        if (closing) return;
        draft = next;
        writes = writes.then(async () => {
            let result;
            try {
                result = await saveShortcuts(next);
            } catch {
                result = { error: 'ai-operation-failed' };
            }
            if (result?.value) onSaved(result.value);
            else notify(errors[result?.error] ?? errors['ai-operation-failed'], { type: 'error', title: text.title });
            if (draft === next) draft = null;
        });
    }
</script>

<DialogFrame bind:this={frame} title={text.title} {closeLabel} size="wide" busy={closing} onDismiss={close} onBackdrop={close}>
    <ShortcutSettings value={draft ?? shortcuts} {platform} {text} onChange={change} />
</DialogFrame>
