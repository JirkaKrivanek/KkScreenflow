<script>
    import { onDestroy, tick } from 'svelte';
    import shortcutConfig from '../../src/keyboard-shortcuts.cjs';
    import { bindingLabel, shortcutGroups } from '../shortcuts.mjs';

    let { value = {}, platform, text, onChange } = $props();
    const headingId = $props.id();
    const { bindingsFor, bindingFromInput, findConflict, replaceBinding } = shortcutConfig;
    let recording = $state.raw(null);
    let conflict = $state.raw(null);
    let declineButton = $state();

    function captureContext(active) {
        window.kkInterface?.setShortcutContext?.(active ? 'capture' : 'native');
    }

    function startRecording(action, index, button) {
        conflict = null;
        recording = { action, index, button };
        button.focus();
        captureContext(true);
    }

    function clearRecording() {
        recording = null;
        captureContext(false);
    }

    function restoreButtons() {
        conflict = null;
        clearRecording();
        onChange({});
    }

    onDestroy(() => {
        if (recording) captureContext(false);
    });

    async function record(event, action, index) {
        if (recording?.action !== action || recording.index !== index) return;
        if (event.key === 'Tab') {
            clearRecording();
            return;
        }
        event.preventDefault();
        event.stopPropagation();
        if (event.key === 'Escape') {
            clearRecording();
            return;
        }
        if (event.repeat || event.isComposing) return;
        const binding = bindingFromInput(event, platform);
        if (!binding) return;
        const owner = findConflict(value, binding, action);
        if (owner.length) {
            conflict = { ...recording, binding, owner };
            clearRecording();
            await tick();
            declineButton?.focus();
        } else {
            clearRecording();
            onChange(replaceBinding(value, action, index, binding));
        }
    }

    async function resolve(steal) {
        const { action, index, button, binding } = conflict;
        conflict = null;
        if (steal) onChange(replaceBinding(value, action, index, binding));
        await tick();
        button.focus();
    }
</script>

<section aria-label={text.editor}>
    <header>
        <h3>{text.editor}</h3>
        <button class="button secondary" type="button" disabled={!Object.keys(value).length} onclick={restoreButtons}>
            {text.reset}
        </button>
    </header>
    <div class="shortcut-groups">
        {#each shortcutGroups as group (group.id)}
            <section class="shortcut-group" aria-labelledby={`${headingId}-${group.id}`}>
                <h4 id={`${headingId}-${group.id}`}>{text.focusGroups[group.id]}</h4>
                <ul class="shortcut-list">
                    {#each group.actions as action (action)}
                        {@const bindings = bindingsFor(action, value)}
                        <li>
                            <div class="row">
                                <span>{text.actions[action]}</span>
                                <div class="bindings">
                                    {#each bindingsFor(action).map((_, index) => index) as index (index)}
                                        {@const binding = bindings[index]}
                                        {@const label = binding ? bindingLabel(binding, platform) : text.unassigned}
                                        {@const capturing = recording?.action === action && recording.index === index}
                                        {#if binding || index <= bindings.length}
                                            <span class="slot">
                                                <button type="button" class="button secondary key" class:capturing
                                                    aria-label={text.edit(text.actions[action], label)}
                                                    onclick={(event) => startRecording(action, index, event.currentTarget)}
                                                    onkeydown={(event) => record(event, action, index)}
                                                    onblur={() => { if (capturing) clearRecording(); }}>
                                                    {capturing ? text.press : label}
                                                </button>
                                                {#if binding}
                                                    <button class="clear" type="button" title={text.clear}
                                                        aria-label={text.clearNamed(text.actions[action], label)}
                                                        onclick={() => onChange(replaceBinding(value, action, index, null))}>×</button>
                                                {/if}
                                            </span>
                                        {/if}
                                    {/each}
                                </div>
                            </div>
                            {#if conflict?.action === action}
                                <div class="conflict">
                                    <p role="status">{text.conflict(bindingLabel(conflict.binding, platform), conflict.owner.map((id) => text.actions[id]).join(', '))}</p>
                                    <div>
                                        <button bind:this={declineButton} type="button" class="button secondary" onclick={() => resolve(false)}>
                                            {text.decline}
                                        </button>
                                        <button type="button" class="button primary" onclick={() => resolve(true)}>{text.steal}</button>
                                    </div>
                                </div>
                            {/if}
                        </li>
                    {/each}
                </ul>
            </section>
        {/each}
    </div>
</section>

<style>
    header, .row, .bindings, .slot, .conflict div { display: flex; align-items: center; gap: 7px; }
    header, .row { justify-content: space-between; }
    header { flex-wrap: wrap; }
    h3, p { margin: 0; }
    .shortcut-groups { display: grid; gap: 14px; margin-block-start: 14px; }
    .shortcut-group {
        min-width: 0;
        border: 1px solid var(--border-strong);
        border-radius: var(--radius-panel);
        background: var(--canvas);
    }
    h4 {
        margin: 0;
        padding: 9px 13px;
        border-block-end: 1px solid var(--border);
        border-start-start-radius: calc(var(--radius-panel) - 1px);
        border-start-end-radius: calc(var(--radius-panel) - 1px);
        background: var(--selection);
        color: var(--text);
        font-size: 14px;
    }
    .shortcut-list { list-style: none; margin: 0; padding: 0 12px; }
    li { padding: 6px 0; }
    li + li { border-block-start: 1px solid var(--border); }
    .row { flex-wrap: wrap; font-size: 13px; }
    .bindings { flex-wrap: wrap; }
    .button { min-height: 28px; padding: 3px 8px; font-size: 12px; }
    .key { font-variant-numeric: tabular-nums; min-width: 46px; }
    .capturing { border-color: var(--accent-text); }
    .clear { padding: 0; border: 0; width: 23px; min-height: 25px; border-radius: var(--radius-control); background: transparent; color: var(--muted); font: inherit; font-size: 16px; cursor: pointer; }
    .clear:hover { background: var(--selection); color: var(--error-text); }
    .conflict { display: grid; gap: 6px; margin-block-start: 7px; padding: 8px 10px; background: var(--canvas); border: 1px solid var(--border-strong); border-radius: var(--radius-control); font-size: 13px; }
    .conflict div { flex-wrap: wrap; }
</style>
