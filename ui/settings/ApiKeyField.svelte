<script>
    let { text, saved, value, invalid, onInput, onCommit, onRemove } = $props();
</script>

<label>
    <span>{text.apiKey}</span>
    <input type="password" autocomplete="off" spellcheck="false" maxlength="1024" {value}
        placeholder={saved ? text.keySaved : text.keyNotSet}
        aria-invalid={invalid}
        oninput={(event) => onInput(event.currentTarget.value)}
        onblur={onCommit}
        onkeydown={(event) => {
            if (event.key === 'Enter' && !event.isComposing) {
                event.preventDefault();
                onCommit();
            }
        }} />
</label>
<div class="key-state">
    <span aria-live="polite">{value ? text.keyCommitHint : saved ? text.keySaved : text.keyMissing}</span>
    {#if saved}
        <button type="button" class="key-action" onclick={onRemove}>{text.removeKey}</button>
    {/if}
</div>

<style>
    label { display: grid; gap: 5px; font-size: 13px; font-weight: 600; }
    input {
        width: 100%;
        min-height: 36px;
        padding: 6px 9px;
        border: 1px solid var(--border-strong);
        border-radius: var(--radius-control);
        background: var(--canvas);
        color: var(--text);
        font: inherit;
        font-weight: 450;
    }

    .key-state { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 4px 12px; }
    .key-state, .key-action { font-size: 12px; }
    .key-state > span { color: var(--muted); }
    .key-action {
        padding: 0;
        border: 0;
        border-radius: 2px;
        background: transparent;
        color: var(--accent-text);
        text-decoration: underline;
        cursor: pointer;
    }
</style>
