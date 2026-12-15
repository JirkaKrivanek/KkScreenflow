<script>
    let { label, value, empty, chooseLabel, disabled, onChoose } = $props();
    const labelId = $props.id();
</script>

<div class="folder-field" role="group" aria-labelledby={labelId}>
    <span id={labelId}>{label}</span>
    <div class="folder-line">
        <p class="folder-path">{value || empty}</p>
        <button class="button secondary" type="button" {disabled} onclick={onChoose}>{chooseLabel}</button>
    </div>
</div>

<style>
    .folder-field { display: grid; gap: 7px; font-size: 13px; font-weight: 600; }
    .folder-line { display: flex; flex-wrap: wrap; gap: 8px; align-items: flex-start; }
    .folder-path {
        flex: 1 1 180px;
        min-width: 0;
        margin: 0;
        min-height: 40px;
        padding: 9px 11px;
        border: 1px solid var(--border-strong);
        border-radius: var(--radius-control);
        background: var(--canvas);
        color: var(--muted);
        font-weight: 400;
        font-size: 14px;
        overflow-wrap: anywhere;
    }
    .button { min-height: 40px; }
</style>
