<script>
    import { getContext, onMount, tick } from 'svelte';
    import { notify } from '../components/notifications/notifications.mjs';
    import DialogFrame from '../components/dialogs/DialogFrame.svelte';
    import { retainedBins, visibleRows, scrollAnchors } from './media-tree.mjs';
    import { matchBinding, shortcutContextKey } from '../shortcuts.mjs';

    let { editorId, resolve, text, closeLabel, onResult, requestError, mode = 'video', currentBin, currentMedia, mediaText } = $props();
    const binsOnly = $derived(mode === 'bins');
    const pickerText = $derived(mediaText ?? { bins: text.outputBin, audio: text.music, background: text.output }[mode]);
    let frame;
    let viewport = $state();
    let loading = $state(true);
    let finishing = $state(false);
    let tree = $state.raw(null);
    let expanded = $state.raw(new Set());
    const root = $derived(binsOnly && tree?.root ? { folders: [tree.root] } : tree?.root);
    let rows = $derived(visibleRows(root, expanded));
    const title = $derived(pickerText?.choose ?? text.chooseClip);
    let selected = $state('');
    let active = $state('');
    const rowElements = new Map();
    let saveTimer;
    let mounted = false;
    const shortcutContext = getContext(shortcutContextKey);

    function treeShortcut(event) {
        if (event.defaultPrevented || event.isComposing || finishing || event.target?.closest?.('.notifications')) return undefined;
        const { platform, shortcuts } = shortcutContext?.() ?? {};
        return matchBinding(event, platform, shortcuts, 'mediaTree');
    }

    function closeShortcut(event) {
        if (treeShortcut(event) !== 'mediaClose') return;
        event.preventDefault();
        void finish();
    }

    onMount(() => {
        mounted = true;
        void load();
        return () => {
            mounted = false;
            clearTimeout(saveTimer);
        };
    });

    function reportFailure(code) {
        notify(text.errors[code] ?? text.errors['media-pool-failed'], { type: 'error', title });
    }

    async function load() {
        try {
            if (!resolve?.openSourcePicker) {
                if (mounted) reportFailure('plugin-restart-required');
                return;
            }
            const result = await resolve.openSourcePicker(editorId, mode);
            if (!mounted || finishing) return;
            if (result.error) {
                reportFailure(result.error);
                return;
            }
            tree = result.value;
            const root = binsOnly && tree.root ? { folders: [tree.root] } : tree.root;
            expanded = retainedBins(root, tree.view.expanded);
            if (binsOnly && tree.root && !tree.view.anchors.length) expanded.add(tree.root.id);
            if (binsOnly && currentBin?.poolId === tree.poolId) selected = `bin:${currentBin.id}`;
            if (currentMedia?.poolId === tree.poolId) {
                selected = rows.find((row) => !row.folder && row.item.selectable && row.item.id === currentMedia.id)?.key ?? '';
            }
        } catch (failure) {
            if (mounted) reportFailure(requestError(failure, 'media-pool-failed'));
        } finally {
            if (mounted) loading = false;
        }
        if (!tree) return;
        await tick();
        if (finishing || !viewport) return;
        const { anchors, top, left, anchorOffset } = tree.view;
        const row = anchors.map((key) => rowElements.get(key)).find(Boolean);
        const first = rowElements.get(rows[0]?.key);
        if (row && first) {
            viewport.scrollTop = rowTop(row) + anchorOffset;
        } else {
            viewport.scrollTop = top;
        }
        viewport.scrollLeft = left;
        const focusRow = row ?? first;
        if (focusRow && document.activeElement?.closest('dialog')) {
            active = focusRow.dataset.key;
            await tick();
            if (!finishing) focusRow.focus({ preventScroll: true });
        }
    }

    function keepRow(element, key) {
        rowElements.set(key, element);
        return { destroy: () => rowElements.delete(key) };
    }

    function rowTop(element) {
        return element.getBoundingClientRect().top - viewport.getBoundingClientRect().top + viewport.scrollTop;
    }

    function view() {
        const first = rowElements.get(rows[0]?.key);
        const top = viewport.scrollTop;
        const start = first ? rowTop(first) : 0;
        const height = first?.offsetHeight || 32;
        const index = Math.min(Math.max(0, rows.length - 1), Math.max(0, Math.floor((top - start) / height)));
        const anchorOffset = top - start - index * height;
        return { expanded: [...expanded], anchors: scrollAnchors(rows, index), anchorOffset, top, left: viewport.scrollLeft };
    }

    async function saveView() {
        clearTimeout(saveTimer);
        if (!tree || !viewport) return;
        await resolve.savePickerView(tree.token, view()).catch(() => {});
    }

    function scrolled() {
        if (finishing || !tree) return;
        clearTimeout(saveTimer);
        saveTimer = setTimeout(saveView, 100);
    }

    function focus(key) {
        if (!key) return;
        active = key;
        rowElements.get(key)?.focus();
    }

    async function toggle(row) {
        if (!canExpand(row)) return;
        const next = new Set(expanded);
        if (!next.delete(row.item.id)) next.add(row.item.id);
        expanded = next;
        await tick();
        await saveView();
    }

    function choose(row) {
        if (finishing || !row) return;
        focus(row.key);
        if (row.folder && binsOnly) selected = row.key;
        else if (row.folder) void toggle(row);
        else if (row.item.selectable) selected = row.key;
    }

    function canExpand(row) {
        return row.folder && (row.item.folders?.length || row.item.clips?.length);
    }

    function keydown(event) {
        const index = rows.findIndex((row) => row.key === active);
        const row = rows[index];
        if (!row) return;
        const next = rows[index + 1];
        switch (treeShortcut(event)) {
            case 'mediaNext': focus(next?.key); break;
            case 'mediaPrevious': focus(rows[index - 1]?.key); break;
            case 'mediaFirst': focus(rows[0]?.key); break;
            case 'mediaLast': focus(rows.at(-1)?.key); break;
            case 'mediaExpand':
                if (canExpand(row) && !expanded.has(row.item.id)) void toggle(row);
                else if (next?.parent === row.key) focus(next.key);
                break;
            case 'mediaCollapse':
                if (canExpand(row) && expanded.has(row.item.id)) void toggle(row);
                else focus(row.parent);
                break;
            case 'mediaSelect': choose(row); break;
            default: return;
        }
        event.preventDefault();
    }

    async function finish(confirm = false) {
        if (finishing) return;
        const row = rows.find(({ key }) => key === selected);
        if (confirm && !(binsOnly ? row?.folder : row?.item.selectable)) return;
        finishing = true;
        const source = !confirm ? null : binsOnly ? { id: row.item.id, path: row.item.path, name: row.item.name, poolId: tree.poolId }
            : { ...row.item, poolId: tree.poolId, projectName: tree.projectName };
        const saving = saveView();
        await frame.close();
        await saving;
        onResult(source);
    }
</script>

<svelte:window onpagehide={saveView} onkeydown={closeShortcut} />

<DialogFrame bind:this={frame} bind:body={viewport} {title} {closeLabel} dismissOnEscape={false}
    size="wide" horizontalScroll busy={finishing} onDismiss={() => finish()} onBackdrop={() => finish()}>
    {#if loading}
        <p class="message" role="status">{text.listing}</p>
    {:else if tree}
        <p class="message project">{text.resolveProject(tree.projectName)}</p>
        {#if rows.length}
            <div class="media-tree" role="tree" aria-label={text.mediaPool} tabindex="-1">
                {#each rows as row (row.key)}
                    <div class="row" class:chosen={selected === row.key}
                        role="treeitem" aria-level={row.depth}
                        aria-expanded={canExpand(row) ? expanded.has(row.item.id) : undefined}
                        aria-selected={binsOnly || (!row.folder && row.item.selectable) ? selected === row.key : undefined}
                        aria-disabled={!row.folder && !row.item.selectable ? true : undefined}
                        tabindex={row.key === (active || rows[0]?.key) ? 0 : -1}
                        style:--depth={row.depth} data-key={row.key} use:keepRow={row.key}
                        onfocus={() => active = row.key} onclick={(event) => {
                            if (binsOnly && canExpand(row) && event.target.closest('.caret')) { focus(row.key); void toggle(row); }
                            else choose(row);
                        }} onkeydown={keydown}>
                        <span class="caret" aria-hidden="true">{canExpand(row) ? (expanded.has(row.item.id) ? '⌄' : '›') : ''}</span>
                        <i class:folder-icon={row.folder} class:clip-icon={!row.folder} aria-hidden="true"></i>
                        <span>{row.item.name}</span>
                        {#if !row.folder && row.item.duration}<small>{row.item.duration}</small>{/if}
                    </div>
                {/each}
            </div>
        {:else}
            <p class="message" role="status">{pickerText?.empty ?? (mode === 'background' ? text.output.empty : text.emptyMediaPool)}</p>
        {/if}
    {/if}

    {#snippet actions()}
        <button class="button primary" type="button" disabled={!rows.some(({ key }) => key === selected) || finishing}
            onclick={() => finish(true)}>{pickerText?.select ?? text.selectClip}</button>
    {/snippet}
</DialogFrame>

<style>
    .message { margin: 0; color: var(--muted); font-size: 13px; overflow-wrap: anywhere; }
    .project { padding-block-end: 8px; }
    .media-tree { min-width: 100%; width: max-content; }
    .row {
        display: flex;
        align-items: center;
        gap: 8px;
        height: 32px;
        padding-inline: calc(3px + (var(--depth) - 1) * 19px) 8px;
        border-radius: 6px;
        font-size: 13px;
        white-space: nowrap;
        cursor: pointer;
    }
    .row:hover, .row.chosen { background: var(--selection); }
    .row:focus-visible { outline-offset: -2px; }
    .row[aria-disabled='true'] { color: var(--muted); cursor: default; }
    .row.chosen { box-shadow: inset 2px 0 var(--accent-text); }
    .row small { margin-inline-start: auto; color: var(--muted); font-variant-numeric: tabular-nums; }
    .caret { width: 11px; color: var(--accent-text); font-size: 15px; text-align: center; }
    .clip-icon { width: 13px; height: 10px; border: 1px solid currentColor; border-radius: 2px; }
</style>
