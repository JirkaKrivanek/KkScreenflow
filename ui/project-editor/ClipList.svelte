<script>
    import ActionIcon from '../components/ActionIcon.svelte';

    let { clips, text, disabled, onAdd, onRemove, onMove, onClose, anchor } = $props();
    let panel;
    let dragged = $state(null);
    let hovered = $state(null);

    function dismissOutside(event) {
        if (!panel?.contains(event.target) && !anchor?.contains(event.target)) onClose(false);
    }

    function drop(event, target) {
        event.preventDefault();
        if (dragged && target !== dragged && !disabled) onMove(dragged, target);
        dragged = hovered = null;
    }
</script>

<svelte:window onpointerdown={dismissOutside} onkeydown={(event) => {
    if (event.key === 'Escape' && !event.defaultPrevented) onClose(true);
}} />

<section class="clip-list" bind:this={panel} aria-label={text.title}>
    <header>
        <strong>{text.title}</strong>
        <button type="button" class="button secondary" {disabled} onclick={onAdd}>{text.add}</button>
    </header>
    {#if clips.length}
        <ol>
            {#each clips as clip, index (clip.clipKey)}
                <!-- svelte-ignore a11y_no_static_element_interactions (Each row also has keyboard-accessible move buttons.) -->
                <li class:drop-target={hovered === clip.clipKey && dragged !== clip.clipKey}
                    ondragover={(event) => {
                        if (!dragged || disabled) return;
                        event.preventDefault();
                        event.dataTransfer.dropEffect = 'move';
                        hovered = clip.clipKey;
                    }} ondrop={(event) => drop(event, clip.clipKey)}>
                    <span class="clip-name" title={clip.name} draggable={!disabled}
                        ondragstart={(event) => {
                            dragged = clip.clipKey;
                            event.dataTransfer.effectAllowed = 'move';
                            event.dataTransfer.setData('text/plain', clip.clipKey);
                        }}
                        ondragend={() => dragged = hovered = null}>{clip.name}</span>
                    <button class="button secondary" type="button" disabled={disabled || index === 0}
                        aria-label={text.up} title={text.up} onclick={() => onMove(clip.clipKey, clips[index - 1].clipKey)}>↑</button>
                    <button class="button secondary" type="button" disabled={disabled || index === clips.length - 1}
                        aria-label={text.down} title={text.down} onclick={() => onMove(clip.clipKey, clips[index + 1].clipKey)}>↓</button>
                    <button class="button secondary" type="button" {disabled} aria-label={text.remove} title={text.remove}
                        onclick={() => onRemove(clip.clipKey)}><ActionIcon type="trash" /></button>
                </li>
            {/each}
        </ol>
    {:else}
        <p>{text.empty}</p>
    {/if}
</section>

<style>
    .clip-list {
        position: absolute;
        z-index: 20;
        inset-block-start: calc(100% + 6px);
        inset-inline-start: 0;
        width: min(390px, 85vw);
        padding: 8px;
        border: 1px solid var(--border);
        border-radius: 8px;
        background: var(--canvas);
        box-shadow: 0 6px 18px #0004;
    }
    header, li { display: flex; align-items: center; gap: 5px; }
    header { justify-content: space-between; padding: 2px 3px 6px; }
    ol { margin: 0; padding: 0; list-style: none; max-height: min(50vh, 360px); overflow: auto; }
    li { padding: 4px; border: 1px solid transparent; border-radius: 5px; }
    li.drop-target { border-color: var(--accent); }
    .clip-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; cursor: grab; }
    p { margin: 6px; color: var(--muted); }
</style>
