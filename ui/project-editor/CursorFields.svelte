<script>
    import model from '../../src/cursor.cjs';

    let { cursor, text, disabled, onChange } = $props();
    const options = { shape: model.shapes, timeout: model.timeouts, moveDelay: model.moveDelays };

    async function change(field, input) {
        const checkbox = input.type === 'checkbox';
        await onChange(field, checkbox ? input.checked : field === 'shape' ? input.value : Number(input.value));
        if (checkbox) input.checked = cursor[field];
        else input.value = cursor[field];
    }
</script>

<div>
    <label class="checkbox">
        <input type="checkbox" checked={cursor.enabled} {disabled}
            onchange={(event) => change('enabled', event.currentTarget)} />
        {text.enabled}
    </label>
    {#each Object.entries(options) as [field, values]}
        <label>
            {text[field]}
            <select value={cursor[field]} disabled={disabled || !cursor.enabled}
                onchange={(event) => change(field, event.currentTarget)}>
                {#each values as option}
                    <option value={option}>{field === 'shape' ? text[option] : option === 600 ? text.long : text.seconds(option)}</option>
                {/each}
            </select>
        </label>
    {/each}
    <label class="checkbox">
        <input type="checkbox" checked={cursor.hideBetweenClicks} disabled={disabled || !cursor.enabled}
            onchange={(event) => change('hideBetweenClicks', event.currentTarget)} />
        {text.hideBetweenClicks}
    </label>
</div>

<style>
    div { display: grid; gap: 8px; }
    label { display: grid; gap: 3px; color: var(--muted); font-size: 12px; }
    .checkbox { display: flex; align-items: center; gap: 6px; color: var(--text); font-size: 13px; font-weight: 650; }
    input { margin: 0; accent-color: var(--accent); }
    select {
        min-width: 0;
        min-height: 29px;
        padding: 4px 6px;
        border: 1px solid var(--border-strong);
        border-radius: var(--radius-control);
        background: var(--canvas);
        color: var(--text);
        font: 13px system-ui, sans-serif;
    }
    select:disabled { opacity: .55; }
</style>
