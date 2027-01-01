<script>
    import { samePoint } from './point-edits.mjs';
    import PointLoupe from './PointLoupe.svelte';
    import { onDestroy } from 'svelte';
    import { reticlePosition, videoPoint } from './event-layout.mjs';
    import { draggedValue } from './numeric-drag.mjs';

    let { eventId, video, bounds, canvasWidth, canvasHeight, text, raster, point, label, disabled, onPoint, transform, scaleControl } = $props();
    let draft = $state.raw(null);
    let feedback = $state.raw(null);
    let drag;
    let shown = $derived(draft ?? point);
    let inBounds = $derived(shown.x < raster.width && shown.y < raster.height);
    let { x, y, angle } = $derived(reticlePosition(shown, bounds, raster, transform));
    let ringDiameter = $derived(feedback ? 64 * Math.sqrt(feedback.scale / scaleControl.min) : 0);

    onDestroy(interrupt);

    function cursor(event, element) {
        const box = element.getBoundingClientRect();
        return videoPoint({
            left: box.left + (transform?.x ?? 0), top: box.top + (transform?.y ?? 0),
            width: box.width * (transform?.factor ?? 1), height: box.height * (transform?.factor ?? 1),
        }, raster, event.clientX, event.clientY);
    }

    function start(event) {
        const scaling = scaleControl && (event.shiftKey || event.ctrlKey);
        if (drag || disabled || !event.isPrimary || (event.button !== 0 && !(scaling && event.ctrlKey && event.button === 2))) return;
        const element = event.currentTarget;
        if (scaling) {
            const box = element.getBoundingClientRect();
            if (!inBounds || Math.hypot(event.clientX - box.left - x, event.clientY - box.top - y) > 12) return;
            if (scaleControl.min > scaleControl.max) return;
            event.preventDefault();
            drag = { id: event.pointerId, x: event.clientX, y: event.clientY, scale: scaleControl.scale };
            showScale(event, drag.scale);
        } else {
            drag = { id: event.pointerId, eventId, origin: point };
            draft = cursor(event, element);
        }
        element.setPointerCapture(event.pointerId);
    }

    function showScale(event, scale) {
        const box = event.currentTarget.getBoundingClientRect();
        const mouseX = event.clientX - box.left + bounds.left;
        const mouseY = event.clientY - box.top + bounds.top;
        const maxLeft = Math.max(4, canvasWidth - 128);
        const left = Math.min(maxLeft, Math.max(4, mouseX + 12));
        const top = Math.min(Math.max(4, canvasHeight - 45), Math.max(4, mouseY + 57 < canvasHeight ? mouseY + 14 : mouseY - 49));
        feedback = {
            left, top, scale, change: scale - drag.scale,
            limit: scale === scaleControl.min ? text.zoomMinimum : scale === scaleControl.max ? text.zoomMaximum : '',
        };
    }

    function move(event) {
        if (event.pointerId !== drag?.id) return;
        if (drag.scale === undefined) {
            draft = cursor(event, event.currentTarget);
            return;
        }
        if (!event.shiftKey && !event.ctrlKey) {
            showScale(event, drag.next ?? drag.scale);
            return;
        }
        const dx = event.clientX - drag.x;
        const dy = event.clientY - drag.y;
        const distance = Math.hypot(dx, dy);
        if (!drag.axis && distance >= 2) {
            const sign = Math.abs(dx) >= Math.abs(dy) ? Math.sign(dx) : -Math.sign(dy);
            drag.axis = { x: sign * dx / distance, y: sign * dy / distance };
        }
        if (drag.axis) {
            const delta = (dx * drag.axis.x + dy * drag.axis.y) / 2;
            const step = event.shiftKey ? 10 : 1;
            const steps = Math.sign(delta) * Math.round(Math.abs(delta) / step);
            const next = Math.min(scaleControl.max, Math.max(scaleControl.min, draggedValue(drag.scale, steps, step, event.shiftKey)));
            if (next !== drag.next) {
                drag.next = next;
                scaleControl.onPreview(next);
            }
        }
        showScale(event, drag.next ?? drag.scale);
    }

    function savePosition() {
        const { eventId, origin } = drag;
        const next = draft;
        drag = undefined;
        draft = null;
        if (next && !samePoint(origin, next)) onPoint(eventId, next);
    }

    function interrupt(event) {
        if (!drag || (event?.pointerId != null && event.pointerId !== drag.id)) return;
        // Interrupted pointer events can carry (0, 0). Keep the last displayed position.
        if (drag.scale === undefined) {
            savePosition();
            return;
        }
        drag = undefined;
        feedback = null;
        scaleControl?.onPreview(null);
    }

    async function finish(event) {
        if (event.pointerId !== drag?.id) return;
        move(event);
        if (drag.scale !== undefined) {
            const previous = drag.scale;
            const nextScale = drag.next;
            drag = undefined;
            feedback = null;
            try {
                if (nextScale !== undefined && nextScale !== previous) await scaleControl.onChange(nextScale);
            } finally {
                scaleControl.onPreview(null);
            }
            return;
        }
        savePosition();
    }
</script>

<svelte:window onblur={interrupt} />

{#snippet reticle(left, top, scale, direction)}
    <svg class="reticle" aria-hidden="true" viewBox="-15.5 -15.5 31 31"
        style:left={left} style:top={top} style:width={`${31 * scale}px`}>
        <g stroke="black">
            <circle r="10.5" stroke-width="4" />
            <path d="M-16.5 0H16.5 M0 -16.5V16.5" stroke-width="3" />
        </g>
        <g stroke="currentColor">
            <circle r="10.5" stroke-width="2" />
            <path d="M-15.5 0H15.5 M0 -15.5V15.5" />
        </g>
        {#if direction !== null}
            <path d="M11 -5L19 0L11 5Z" transform={`rotate(${direction * 180 / Math.PI})`}
                fill="currentColor" stroke="black" stroke-linejoin="round" />
        {/if}
    </svg>
{/snippet}

<button type="button" class="hud" class:positioning={draft !== null} {disabled} aria-label={label} title={label}
    style:left={`${bounds.left}px`} style:top={`${bounds.top}px`}
    style:width={`${bounds.width}px`} style:height={`${bounds.height}px`}
    onpointerdown={start} onpointermove={move} onpointerup={finish}
    oncontextmenu={(event) => { if (event.ctrlKey && scaleControl) event.preventDefault(); }}
    onpointercancel={interrupt} onlostpointercapture={interrupt}>
    {#if inBounds}
        {#if feedback}
            <span class="scale-ring" aria-hidden="true" style:left={`${x}px`} style:top={`${y}px`}
                style:width={`${ringDiameter}px`}></span>
        {/if}
        {@render reticle(`${x}px`, `${y}px`, 1, angle)}
    {/if}
</button>

{#if draft && video}
    <PointLoupe {video} {bounds} {canvasWidth} {canvasHeight} {x} {y} {transform}>
        {#snippet children(scale)}
            {@render reticle('50%', '50%', scale, null)}
        {/snippet}
    </PointLoupe>
{/if}

{#if feedback}
    <div class="drag-value scale-feedback" aria-hidden="true" style:left={`${feedback.left}px`} style:top={`${feedback.top}px`}>
        <strong>{feedback.scale} %</strong>
        <span>{feedback.change ? text.zoomDelta(feedback.change) : '↑ → + · ↓ ← −'}</span>
        {#if feedback.limit}<span class="limit">{feedback.limit}</span>{/if}
    </div>
{/if}

<style>
    .hud { position: absolute; padding: 0; border: 0; overflow: hidden; background: transparent; cursor: crosshair; touch-action: none; }
    .hud:focus-visible { outline-offset: -2px; }
    .hud:disabled { cursor: default; }
    .hud.positioning { cursor: none; }
    .scale-ring {
        position: absolute;
        aspect-ratio: 1;
        transform: translate(-50%, -50%);
        border: 1.5px dashed currentColor;
        border-radius: 50%;
        box-shadow: 0 0 0 1px #161229ad, inset 0 0 0 1px #161229ad;
        pointer-events: none;
    }
    .reticle {
        position: absolute;
        aspect-ratio: 1;
        color: #eeeaff;
        transform: translate(-50%, -50%);
        overflow: visible;
        fill: none;
        opacity: .65;
        pointer-events: none;
    }
    .scale-feedback {
        position: absolute;
        z-index: 1;
        display: flex;
        flex-wrap: wrap;
        align-items: baseline;
        gap: 2px 6px;
        width: min(124px, calc(100% - 8px));
        font-size: 11px;
    }
    .scale-feedback strong { font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .scale-feedback span { color: var(--muted); white-space: nowrap; }
    .scale-feedback .limit { flex-basis: 100%; color: var(--accent-text); }
</style>
