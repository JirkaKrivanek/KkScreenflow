<script>
    import { tick } from 'svelte';
    import ActionIcon from '../components/ActionIcon.svelte';
    import { tagGroups, tagsAtCaret, toggleTag } from './elevenlabs-tags.mjs';

    let { editor, editorUsed, value, maxLength, disabled, text, onEdit } = $props();
    const menuId = $props.id();
    let button;
    let menu = $state.raw();
    let caret = $state(null);
    let lastEdit;
    const block = $derived(caret === null ? null : tagsAtCaret(value, caret));

    function positionMenu() {
        const anchor = button.getBoundingClientRect();
        const bounds = button.closest('dialog').getBoundingClientRect();
        const gap = 6;
        const below = bounds.bottom - anchor.bottom - gap;
        const above = anchor.top - bounds.top - gap;
        const opensBelow = below >= 360 || below >= above;
        menu.style.right = `${window.innerWidth - anchor.right}px`;
        menu.style.top = opensBelow ? `${anchor.bottom + gap}px` : 'auto';
        menu.style.bottom = opensBelow ? 'auto' : `${window.innerHeight - anchor.top + gap}px`;
        menu.style.maxHeight = `${Math.min(360, opensBelow ? below : above)}px`;
    }

    function prepareMenu(event) {
        if (event.newState === 'closed') {
            caret = null;
            return;
        }
        caret = editorUsed || lastEdit
            ? editor.selectionDirection === 'backward' ? editor.selectionStart : editor.selectionEnd
            : 0;
        positionMenu();
    }

    function repositionMenu() {
        if (caret !== null) positionMenu();
    }

    function nextEdit(tag) {
        const padding = lastEdit?.text === value && block?.start === lastEdit.caret - 1
            ? lastEdit.padding : undefined;
        return toggleTag(value, caret ?? 0, block, tag, padding);
    }

    function exceedsLimit(tag) {
        return caret !== null && value.length + tag.length + 4 > maxLength && nextEdit(tag).text.length > maxLength;
    }

    async function applyTag(tag) {
        if (disabled || caret === null) return;
        const next = nextEdit(tag);
        if (next.text.length > maxLength) return;

        const field = editor;
        lastEdit = next;
        caret = next.caret;
        onEdit(next.text);
        await tick();
        if (field === editor) field.setSelectionRange(next.caret, next.caret);
    }

    $effect(() => {
        if (disabled && menu?.matches(':popover-open')) menu.hidePopover();
    });
</script>

<svelte:window onresize={repositionMenu} onscrollcapture={repositionMenu} />

<div class="picker">
    <button class="button secondary trigger" type="button" bind:this={button} popovertarget={menuId}
        disabled={disabled || !editor}><ActionIcon type="wave" />{text.label}<ActionIcon type="down" /></button>

    <div id={menuId} class="tag-picker" popover="auto" bind:this={menu} onbeforetoggle={prepareMenu}
        role="group" aria-label={text.label}>
        {#each Object.entries(tagGroups) as [group, tags] (group)}
            <fieldset>
                <legend>{text.groups[group]}</legend>
                {#each Object.entries(tags) as [id, tag] (id)}
                    <label>
                        <input type="checkbox" checked={block?.checked.has(tag) ?? false}
                            disabled={disabled || exceedsLimit(tag)}
                            onchange={() => applyTag(tag)} />
                        {text.items[id]}
                    </label>
                {/each}
            </fieldset>
        {/each}
    </div>
</div>

<style>
    .picker { margin-inline-start: auto; }
    .trigger { min-height: 34px; padding: 5px 9px; font-size: 14px; gap: 6px; }
    .tag-picker {
        position: fixed; inset: auto; margin: 0; width: min(250px, calc(100dvw - 32px));
        padding: 7px; overflow: auto; overscroll-behavior: contain; color: var(--text); background: var(--surface);
        border: 1px solid var(--border-strong); border-radius: var(--radius-control);
        box-shadow: 0 6px 24px var(--dialog-shadow);
    }
    fieldset { margin: 0; padding: 0; border: 0; min-width: 0; }
    fieldset + fieldset { margin-block-start: 7px; border-block-start: 1px solid var(--border); }
    legend { padding: 3px 7px; color: var(--muted); font-size: 12px; font-weight: 650; }
    label { display: flex; align-items: center; gap: 8px; padding: 6px 7px; border-radius: var(--radius-control);
        cursor: pointer; font-size: 14px; }
    label:hover, label:focus-within { background: var(--selection); }
    label:has(:disabled) { opacity: .55; cursor: not-allowed; }
    input { flex: none; margin: 0; accent-color: var(--accent); }
</style>
