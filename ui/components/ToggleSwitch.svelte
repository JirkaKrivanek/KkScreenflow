<script>
    let { label, checked, onChange } = $props();
</script>

<button type="button" class="switch" role="switch" aria-checked={checked}
    onclick={() => onChange(!checked)} onkeydown={(event) => { if (event.key === ' ') event.stopPropagation(); }}>
    <span>{label}</span>
    <span class="track" aria-hidden="true"></span>
</button>

<style>
    .switch {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        min-height: 24px;
        padding: 2px 0;
        border: 0;
        border-radius: 4px;
        background: transparent;
        color: var(--text);
        font-size: 12px;
        font-weight: 600;
        text-align: start;
        cursor: pointer;
    }

    .track {
        position: relative;
        flex: none;
        width: 30px;
        height: 17px;
        border: 1px solid var(--border-strong);
        border-radius: 9px;
        background: var(--canvas);
    }

    .track::after {
        position: absolute;
        inset-block-start: 2px;
        inset-inline-start: 2px;
        width: 11px;
        height: 11px;
        border-radius: 50%;
        background: var(--muted);
        transition: inset-inline-start .12s ease-out;
        content: '';
    }

    .switch[aria-checked='true'] .track { border-color: var(--accent); background: var(--accent); }
    .switch[aria-checked='true'] .track::after { inset-inline-start: 15px; background: var(--accent-on); }

    @media (prefers-reduced-motion: reduce) {
        .track::after { transition: none; }
    }
</style>
