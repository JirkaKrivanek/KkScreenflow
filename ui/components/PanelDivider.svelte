<script>
    import { getContext } from 'svelte';
    import { matchBinding, shortcutContextKey } from '../shortcuts.mjs';

    let { axis, label, value, min, max, reverse = false, onChange, onCancel } = $props();
    let drag;
    const shortcutContext = getContext(shortcutContextKey);
    const scope = $derived(axis === 'x' ? 'splitterX' : 'splitterY');

    const coordinate = (event) => axis === 'x' ? event.clientX : event.clientY;
    const clamp = (size) => Math.min(max, Math.max(min, Math.round(size)));

    function start(event) {
        if (event.button !== 0 || !event.isPrimary) return;
        const divider = event.currentTarget;
        divider.focus({ preventScroll: true });
        divider.setPointerCapture(event.pointerId);
        drag = { pointer: event.pointerId, coordinate: coordinate(event), initial: value };
        event.preventDefault();
    }

    function move(event, finished = false) {
        if (event.pointerId !== drag?.pointer) return;
        const delta = coordinate(event) - drag.coordinate;
        const next = clamp(drag.initial + (reverse ? -delta : delta));
        if (finished) drag = undefined;
        onChange(next, finished);
    }

    function cancel(event) {
        if (event.pointerId !== drag?.pointer) return;
        drag = undefined;
        onCancel();
    }

    function keydown(event) {
        if (event.defaultPrevented || event.isComposing) return;
        const { shortcuts, platform } = shortcutContext?.() ?? {};
        const action = matchBinding(event, platform, shortcuts, scope);
        if (!action) return;
        event.preventDefault();
        event.stopPropagation();
        const direction = action.startsWith('dividerLeft') || action.startsWith('dividerUp') ? -1 : 1;
        const next = action === 'dividerMinimum' ? min : action === 'dividerMaximum' ? max
            : value + direction * (reverse ? -1 : 1) * (action.endsWith('Fast') ? 30 : 10);
        onChange(clamp(next), true);
    }
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions (A splitter is a focusable ARIA separator with keyboard resizing.) -->
<div role="separator" aria-orientation={axis === 'x' ? 'vertical' : 'horizontal'} aria-label={label} data-shortcut-scope={scope}
    aria-valuemin={min} aria-valuemax={max} aria-valuenow={value} tabindex="0" class:horizontal={axis === 'y'}
    onpointerdown={start} onpointermove={move} onpointerup={(event) => move(event, true)}
    onpointercancel={cancel} onlostpointercapture={cancel} onkeydown={keydown}></div>

<style>
    div { display: grid; place-items: center; min-width: 0; min-height: 0; cursor: col-resize; touch-action: none; user-select: none; }
    div.horizontal { cursor: row-resize; }
    div::after { content: ''; width: 3px; height: min(52px, 42%); border-radius: 2px; background: var(--accent-text); opacity: 0; }
    div.horizontal::after { width: min(52px, 42%); height: 3px; }
    div:is(:hover, :focus-visible, :active)::after { opacity: 1; }
</style>
