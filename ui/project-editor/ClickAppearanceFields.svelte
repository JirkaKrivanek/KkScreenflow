<script>
    import clickAppearance from '../../src/click-appearance.cjs';
    import ClickStyleField from './ClickStyleField.svelte';
    import EventNumber from './EventNumber.svelte';

    let { text, style, values, inherited, disabled, onStyle, onChange } = $props();
    const ranges = clickAppearance.clickAppearanceRanges;

    async function changeColor(event) {
        const input = event.currentTarget;
        await onChange('color', input.value.toUpperCase());
        input.value = values.color;
    }
</script>

<div class="fields">
    <ClickStyleField label={inherited ? text.clickStyle.event : text.clickStyle.project} options={text.clickStyle.options}
        value={style} {inherited} {disabled} onChange={onStyle} />
    <EventNumber label={text.clickAppearance.size} value={values.size} {...ranges.size}
        {disabled} onChange={(value) => onChange('size', value)} />
    <label class="color">
        <span>{text.clickAppearance.color}</span>
        <span class="color-value">
            <input type="color" value={values.color} {disabled} onchange={changeColor} />
            <span>{values.color}</span>
        </span>
    </label>
    <EventNumber label={text.clickAppearance.alpha} value={values.alpha} {...ranges.alpha}
        {disabled} onChange={(value) => onChange('alpha', value)} />
    <EventNumber label={text.clickAppearance.softEdge} value={values.softEdge} {...ranges.softEdge}
        step={.001} inputStep="any" {disabled} onChange={(value) => onChange('softEdge', value)} />
    <p>{text.clickAppearance.softEdgeHelp}</p>
</div>

<style>
    .fields { display: grid; min-width: 0; gap: 8px; }
    .color { display: grid; gap: 3px; color: var(--muted); font-size: 12px; }
    .color-value { display: flex; align-items: center; gap: 8px; color: var(--text); font-variant-numeric: tabular-nums; }
    input {
        width: 42px;
        height: 31px;
        padding: 3px;
        border: 1px solid var(--border-strong);
        border-radius: var(--radius-control);
        background: var(--canvas);
        cursor: pointer;
    }
    input:focus { outline: none; border-color: var(--edit-focus-border); }
    input:disabled { cursor: default; }
    p { margin: -4px 0 0; color: var(--muted); font-size: 12px; }
</style>
