<script>
    import instructions from '../../../src/voice-instructions.cjs';

    let { label, value, rows = 3, fill = false, wrap = 'off', onInput, onBlur } = $props();
</script>

<label class:fill>
    <span>{label}</span>
    <textarea {rows} {wrap} maxlength={instructions.instructionBodyLimit} {value}
        oninput={(event) => onInput(event.currentTarget.value)}
        onblur={onBlur}></textarea>
</label>

<style>
    label { display: grid; min-width: 0; gap: 5px; color: var(--muted); font-size: 13px; }
    label.fill { flex: 1; min-height: 120px; grid-template-rows: auto minmax(0, 1fr); }
    textarea {
        width: 100%; min-width: 0; padding: 8px; border: 1px solid var(--border-strong);
        border-radius: var(--radius-control); background: var(--canvas); color: var(--text);
        font: 13px/1.5 ui-monospace, SFMono-Regular, Consolas, monospace;
        resize: vertical; white-space: pre; overflow: auto;
    }
    .fill textarea { resize: none; }
    textarea[wrap='soft'] { white-space: pre-wrap; overflow-wrap: anywhere; }
</style>
