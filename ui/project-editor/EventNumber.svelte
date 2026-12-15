<script>
    import { getContext, onDestroy } from 'svelte';
    import { draggedValue } from './numeric-drag.mjs';
    import { matchBinding, shortcutContextKey } from '../shortcuts.mjs';

    let {
        label, value, min = -Infinity, max = Infinity, step = 1, inputStep = step, disabled = false,
        format = (number) => number, parse = (number) => number, coarseDragStep, onChange, onPreview,
    } = $props();
    const inputId = $props.id();
    let input;
    let pending = $state(null);
    let shown = $derived(pending ?? value);
    let drag;
    let dragging = $state(false);
    let timer;
    let revision = 0;
    let inFlight;
    const shortcutContext = getContext(shortcutContextKey);

    onDestroy(() => {
        clearTimeout(timer);
        onPreview?.(null);
    });

    function bound(number) { return Math.min(max, Math.max(min, number)); }

    function stage(number, defer = true) {
        if (disabled || !Number.isFinite(number)) return;
        const next = bound(step === 1 ? Math.round(number) : number);
        if (next === shown && pending === null) return;
        pending = next;
        input.value = format(next);
        onPreview?.(next);
        clearTimeout(timer);
        if (defer) timer = setTimeout(flush, 130);
    }

    async function flush() {
        clearTimeout(timer);
        const next = pending;
        if (next === null || next === inFlight) return;
        const replacing = inFlight !== undefined;
        const current = ++revision;
        inFlight = next;
        try {
            if (next !== value || replacing) await onChange(next);
        } finally {
            if (revision === current) {
                inFlight = undefined;
                if (pending === next) {
                    pending = null;
                    onPreview?.(null);
                }
            }
        }
    }

    function typed(event) {
        const entered = event.currentTarget.valueAsNumber;
        const proposed = Number.isFinite(entered) ? parse(entered) : NaN;
        if (!Number.isFinite(proposed)) {
            input.value = format(shown);
            return;
        }
        stage(proposed, false);
        void flush();
    }

    function nudge(direction, accelerated) {
        const raw = input.valueAsNumber;
        const entered = Number.isFinite(raw) && raw !== format(shown) ? parse(raw) : shown;
        const from = Number.isFinite(entered) ? entered : shown;
        stage(from + (accelerated ? 10 : 1) * direction * step);
    }

    function keydown(event) {
        if (event.defaultPrevented || event.isComposing) return;
        const { shortcuts, platform } = shortcutContext?.() ?? {};
        const action = matchBinding(event, platform, shortcuts, 'number');
        if (!action) {
            if (!event.altKey && !event.ctrlKey && !event.metaKey && ['ArrowUp', 'ArrowDown'].includes(event.key)) event.preventDefault();
            return;
        }
        event.preventDefault();
        nudge(action.startsWith('numberUp') ? 1 : -1, action.endsWith('Fast'));
    }

    function start(event) {
        if (disabled || event.button !== 0 || !event.isPrimary) return;
        drag = { id: event.pointerId, x: event.clientX, start: shown, lastX: event.clientX, shift: event.shiftKey };
        input.setPointerCapture(event.pointerId);
    }

    function changeDragMode(shift) {
        if (!drag || drag.shift === shift) return;
        drag.shift = shift;
        drag.start = shown;
        drag.x = drag.lastX;
    }

    function move(event) {
        if (event.pointerId !== drag?.id) return;
        changeDragMode(event.shiftKey);
        drag.lastX = event.clientX;
        if (!dragging && Math.abs(event.clientX - drag.x) < 4) return;
        dragging = true;
        event.preventDefault();
        const steps = Math.trunc((event.clientX - drag.x) / 5);
        const next = drag.shift && coarseDragStep && steps
            ? parse(draggedValue(format(drag.start), steps, coarseDragStep, true))
            : draggedValue(drag.start, steps, drag.shift ? step * 10 : step, drag.shift);
        stage(next, false);
    }

    function finish(event, commit) {
        if (event.pointerId !== drag?.id) return;
        if (dragging) {
            if (commit) {
                move(event);
                void flush();
            } else {
                pending = null;
                input.value = format(value);
                onPreview?.(null);
            }
        }
        drag = undefined;
        dragging = false;
    }

    function keepFocus(event) {
        event.preventDefault();
        input.focus();
    }
</script>

<svelte:window onkeydown={(event) => { if (event.key === 'Shift') changeDragMode(event.shiftKey); }}
    onkeyup={(event) => { if (event.key === 'Shift') changeDragMode(event.shiftKey); }} />

<div class="field">
    <label for={inputId}>{label}</label>
    <span class="control">
        <input id={inputId} bind:this={input} type="number" step={inputStep} data-shortcut-scope="number"
            min={Number.isFinite(min) ? format(min) : undefined} max={Number.isFinite(max) ? format(max) : undefined}
            value={format(shown)} {disabled} class:dragging
            onchange={typed} onblur={flush} onkeydown={keydown}
            onpointerdown={start} onpointermove={move} onpointerup={(event) => finish(event, true)}
            onpointercancel={(event) => finish(event, false)} onlostpointercapture={(event) => finish(event, false)} />
        <span class="steppers">
            <button type="button" tabindex="-1" aria-label={`+${label}`} {disabled}
                onpointerdown={keepFocus} onclick={(event) => nudge(1, event.shiftKey)}>▴</button>
            <button type="button" tabindex="-1" aria-label={`−${label}`} {disabled}
                onpointerdown={keepFocus} onclick={(event) => nudge(-1, event.shiftKey)}>▾</button>
        </span>
    </span>
</div>

<style>
    .field { display: grid; min-width: 0; gap: 3px; color: var(--muted); font-size: 12px; }
    .control { display: grid; grid-template-columns: minmax(0, 1fr) 22px; min-width: 0; position: relative; }
    input {
        appearance: textfield;
        width: 100%;
        min-width: 0;
        min-height: 31px;
        padding: 4px 6px;
        border: 1px solid var(--border-strong);
        border-radius: var(--radius-control) 0 0 var(--radius-control);
        background: var(--canvas);
        color: var(--text);
        font: 13px system-ui, sans-serif;
        font-variant-numeric: tabular-nums;
    }
    input::-webkit-inner-spin-button, input::-webkit-outer-spin-button { appearance: none; margin: 0; }
    input.dragging { cursor: ew-resize; user-select: none; }
    .steppers { display: grid; grid-template-rows: 1fr 1fr; min-width: 0; }
    .steppers button {
        min-width: 0;
        padding: 0;
        border: 1px solid var(--border-strong);
        border-inline-start: 0;
        background: var(--surface);
        color: var(--muted);
        font: 12px/1 system-ui, sans-serif;
        cursor: pointer;
    }
    .steppers button:first-child { border-start-end-radius: var(--radius-control); }
    .steppers button:last-child { border-end-end-radius: var(--radius-control); border-block-start: 0; }
    .control:focus-within .steppers button { border-color: var(--edit-focus-border); }
    .steppers button:hover:not(:disabled) { background: var(--selection); color: var(--text); }
</style>
