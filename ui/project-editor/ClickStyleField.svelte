<script>
    import clickEvents from '../../src/click-event.cjs';

    let { label, options, value, inherited, disabled, onChange } = $props();

    async function change(event) {
        const select = event.currentTarget;
        await onChange(select.value || undefined);
        select.value = value ?? '';
    }
</script>

<label>
    <span>{label}</span>
    <select value={value ?? ''} {disabled} onchange={change}>
        {#if inherited}<option value="">{inherited}</option>{/if}
        {#each clickEvents.clickStyles as style (style)}
            <option value={style}>{options[style]}</option>
        {/each}
    </select>
</label>

<style>
    label { display: grid; gap: 3px; color: var(--muted); font-size: 12px; }
    select {
        width: 100%;
        min-width: 0;
        min-height: 29px;
        padding: 4px 6px;
        border: 1px solid var(--border-strong);
        border-radius: var(--radius-control);
        background: var(--canvas);
        color: var(--text);
        font: 13px system-ui, sans-serif;
    }
</style>
