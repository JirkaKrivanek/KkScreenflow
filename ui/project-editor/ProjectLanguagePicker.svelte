<script>
    import DialogFrame from '../components/dialogs/DialogFrame.svelte';
    import NamedItemList from '../components/NamedItemList.svelte';

    let { options, text, labels, language, onResult } = $props();
    let query = $state('');
    let closing = $state(false);
    let frame;
    let body = $state();

    function searchable(value) {
        return value.toLocaleLowerCase(language).normalize('NFD').replace(/\p{Diacritic}/gu, '');
    }

    const needle = $derived(searchable(query.trim()));
    const matches = $derived(options.filter(({ name }) => searchable(name).includes(needle)));

    async function finish(code = null) {
        if (closing) return;
        closing = true;
        await frame.close();
        onResult(code);
    }

    function search(event) {
        query = event.currentTarget.value;
        if (body) body.scrollTop = 0;
    }

    function submit(event) {
        event.preventDefault();
        if (matches.length === 1) void finish(matches[0].id);
    }
</script>

<DialogFrame bind:this={frame} bind:body title={text.add} closeLabel={labels.close} busy={closing}
    onDismiss={() => finish()} onBackdrop={() => finish()}>
    {#snippet controls()}
        <form onsubmit={submit} role="search">
            <input type="search" aria-label={text.search} placeholder={text.search} value={query} oninput={search}
                data-dialog-autofocus autocomplete="off" disabled={closing} />
        </form>
    {/snippet}
    {#if matches.length}
        <NamedItemList entries={matches} disabled={closing} onSelect={({ id }) => finish(id)} />
    {:else}
        <p role="status">{text.noMatches}</p>
    {/if}
    {#snippet actions()}
        <button type="button" class="button secondary" disabled={closing} onclick={() => finish()}>{labels.cancel}</button>
    {/snippet}
</DialogFrame>

<style>
    form, p { margin: 0; }
    input {
        width: 100%; padding: 8px 10px; border: 1px solid var(--border-strong);
        border-radius: var(--radius-control); background: var(--canvas); color: var(--text); font: inherit;
    }
    p { color: var(--muted); }
</style>
