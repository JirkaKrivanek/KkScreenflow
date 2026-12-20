<script>
    import { onDestroy, tick, untrack } from 'svelte';
    import { notify } from '../components/notifications/notifications.mjs';
    import DialogFrame from '../components/dialogs/DialogFrame.svelte';
    import ProgressDialog from '../components/dialogs/ProgressDialog.svelte';
    import { aiProgressLabel } from '../ai-progress.mjs';
    import StandardDialog from '../components/dialogs/StandardDialog.svelte';
    import RecordingWaveform from './RecordingWaveform.svelte';
    import ActionIcon from '../components/ActionIcon.svelte';
    import SplitButton from '../components/SplitButton.svelte';
    import ElevenLabsTagPicker from './ElevenLabsTagPicker.svelte';
    import scriptModel from '../../src/voiceover-text.cjs';
    import { createRecordingPlayer } from './recording-player.mjs';
    import { recordingStatus } from './recording-status.mjs';

    let { api, projects, projectId, events, languages, sourceHashes, glossary, recordings, audioSettings, language,
        text, audioText, errors, labels, initialSelection, frameLabel, generating, onGenerate, loadAudio, onSave, onDismiss } = $props();
    let drafts = $state.raw({});
    let selectedId = $state(untrack(() => initialSelection.id ?? events[0]?.id));
    let operation = $state(false);
    let progress = $state.raw(null);
    let proposal = $state.raw(null);
    let plan = $state.raw(null);
    let playing = $state(null);
    let playback = $state(0);
    let targetId = $state(untrack(() => initialSelection.language ?? null));
    let more = $state(null);
    let split = $state.raw();
    let translationSplit = $state.raw();
    let originalEditor = $state.raw(null);
    let lastFocusedEditor = $state.raw(null);
    const target = $derived(languages.slice(1).find(({id}) => id === targetId) ?? languages[1]);
    const visible = $derived(target ? [languages[0], target] : languages.slice(0, 1));
    const dirty = $derived(Object.keys(drafts).length > 0);

    function status(event, code) {
        if (needsTranslation(event, code)) return text.needsTranslation;
        const saved = recordingStatus(recordings, event.id, code);
        const draft = drafts[event.id];
        if (saved === 'current' && (code === primary ? draft?.text !== undefined : draft?.translations?.[code])) return text.needsGeneration;
        return text[saved];
    }
    let closing = $state(false);
    let saving = $state(false);
    let frame;
    let progressDialog = $state();
    let mounted = true;
    let saveTimer = $state();
    let saveRequest;
    let resolveProposal;
    const selected = $derived(events.find(({ id }) => id === selectedId) ?? events[0]);
    const selectedTranslations = $derived(selected ? translationTasks('translate', [selected]) : []);
    const allTranslations = $derived(translationTasks('translate'));
    const changedTranslations = $derived(allTranslations.filter(({ event, code }) => needsTranslation(event, code)));
    const busy = $derived(operation || generating || closing);
    const primary = $derived(languages[0]?.id);
    const { voiceoverTextLimit: maxLength } = scriptModel;
    const player = createRecordingPlayer((...args) => loadAudio(...args), () => audioSettings, (key) => playing = key,
        () => notify(audioText.playbackFailed, { type: 'error' }), (fraction) => playback = fraction);

    function originalText(event) {
        return drafts[event.id]?.text ?? event.text;
    }

    function translated(event, code) {
        return drafts[event.id]?.translations?.[code]?.text ?? event.translations?.[code]?.text ?? '';
    }

    function needsTranslation(event, code) {
        if (code === primary) return false;
        const draft = drafts[event.id]?.translations?.[code];
        if (draft) return !draft.text.trim() || draft.sourceText !== originalText(event);
        const entry = event.translations?.[code];
        return !entry?.text.trim() || entry.source !== sourceHashes[event.id] || originalText(event) !== event.text;
    }

    function error(code, title = text.title) {
        notify(errors[code] ?? errors['project-operation-failed'], { type: 'error', title });
    }

    function changeDraft(event, fields) {
        drafts = { ...drafts, [event.id]: { ...drafts[event.id], ...fields } };
        clearTimeout(saveTimer);
        saveTimer = setTimeout(() => { void flush(); }, 420);
    }

    function writeTranslation(event, code, value, sourceText) {
        changeDraft(event, { translations: { ...drafts[event.id]?.translations, [code]: { language: code, text: value, sourceText } } });
    }

    async function flush() {
        clearTimeout(saveTimer);
        saveTimer = undefined;
        while (saveRequest) if (!await saveRequest) return false;
        const snapshot = drafts;
        const changes = events.flatMap((expected) => {
            const draft = snapshot[expected.id];
            return draft ? [{ expected, text: draft.text ?? expected.text, translations: Object.values(draft.translations ?? {}) }] : [];
        });
        if (!changes.length) return true;
        saving = true;
        saveRequest = (async () => {
            try {
                if (!await onSave(changes)) return false;
                const remaining = { ...drafts };
                for (const { expected } of changes) if (remaining[expected.id] === snapshot[expected.id]) delete remaining[expected.id];
                drafts = remaining;
                return true;
            } catch {
                error('project-operation-failed');
                return false;
            } finally { saving = false; }
        })();
        const saved = await saveRequest;
        saveRequest = null;
        return saved;
    }

    $effect(() => {
        // Refresh the count after persisted edits, new WAVs, or a completed generation run.
        void events;
        void recordings;
        if (generating) return;
        let current = true;
        void projects.narrationPlan(projectId).then((result) => {
            if (!current) return;
            if (result.value) plan = result.value;
            else error(result.error);
        }).catch(() => { if (current) error('project-operation-failed'); });
        return () => { current = false; };
    });

    async function generate(mode, event, code) {
        if (busy) return;
        operation = true;
        player.stop();
        try {
            if (await flush()) await onGenerate(mode, event && { id: event.id, language: code });
        } finally { operation = false; }
    }

    function askCorrection(event, previous, next) {
        selectedId = event.id;
        proposal = { previous, next };
        return new Promise((resolve) => resolveProposal = resolve);
    }

    function resolveCorrection({ action }) {
        proposal = null;
        const resolve = resolveProposal;
        resolveProposal = undefined;
        resolve?.(action === 'yes');
    }

    async function hideProgress() {
        await progressDialog?.close();
        progress = null;
        await tick();
    }

    async function run(kind, tasks) {
        if (busy || !tasks.length) return;
        operation = true;
        player.stop();
        const issues = [];
        const checking = kind === 'check';
        const { caption, message } = text.progress[kind];
        const batch = tasks.length > 1;
        try {
            if (!await flush()) return;
            for (const [index, { event, code }] of tasks.entries()) {
                if (!mounted) return;
                progress = { caption, message: batch ? message : '', step: batch ? `${index + 1}/${tasks.length}` : '' };
                await tick();
                const source = originalText(events.find(({ id }) => event.id === id) ?? event);
                const request = { text: source, sourceLanguage: primary, glossary };
                try {
                    const onModel = (model) => {
                        if (mounted && progress) progress = { ...progress, model };
                    };
                    const result = checking ? await api.correctText(request, onModel)
                        : await api.translateText({ ...request, targetLanguage: code }, onModel);
                    if (!mounted) return;
                    if (result?.error || !scriptModel.isVoiceoverText(result?.value?.text) || !result.value.text.trim()) {
                        issues.push(result?.error ?? 'ai-operation-failed');
                    } else if (!checking) {
                        writeTranslation(event, code, result.value.text, source);
                        if (!await flush()) return;
                    } else if (result.value.text !== source) {
                        await hideProgress();
                        if (!mounted) return;
                        if (await askCorrection(event, source, result.value.text)) {
                            changeDraft(event, { text: result.value.text });
                            if (!await flush()) return;
                        }
                    }
                } catch { if (mounted) issues.push('ai-operation-failed'); }
            }
            if (issues.length) notify([...new Set(issues)].map((code) => errors[code] ?? errors['ai-operation-failed']).join(' '), { type: 'error', title: caption });
        } finally {
            if (mounted) await hideProgress();
            operation = false;
        }
    }

    function translationTasks(kind, sourceEvents = events) {
        const targets = kind === 'check' ? languages.slice(0, 1) : languages.slice(1);
        return sourceEvents.filter((event) => originalText(event).trim())
            .flatMap((event) => targets.map(({ id }) => ({ event, code: id })));
    }

    async function dismiss() {
        if (busy) return;
        closing = true;
        if (!await flush()) { closing = false; return; }
        player.stop();
        await frame.close();
        onDismiss();
    }

    function titleCase(name) {
        return name.slice(0, 1).toLocaleUpperCase(language) + name.slice(1);
    }

    onDestroy(() => {
        mounted = false;
        clearTimeout(saveTimer);
        player.stop();
        resolveProposal?.(false);
    });
</script>

<svelte:window onpointerdown={(e) => { if (!(more === 'translate' ? translationSplit : split)?.contains(e.target)) more = null; }}
    onfocusin={(e) => { if (!(more === 'translate' ? translationSplit : split)?.contains(e.target)) more = null; }}
    onkeydown={(e) => { if (more && e.key === 'Escape') {
        e.preventDefault();
        const activeSplit = more === 'translate' ? translationSplit : split;
        more = null;
        activeSplit.querySelector('.more').focus();
    } }} />

<DialogFrame bind:this={frame} title={text.title} closeLabel={labels.close} size="full" busy={busy} flushBody
    onDismiss={dismiss} onBackdrop={dismiss}>
    {#snippet headerStatus()}
        <span class="save-state" class:saved={!dirty && !saving} role="status">
            {#if !dirty && !saving}<ActionIcon type="check" />{/if}
            {saving || (dirty && saveTimer) ? text.saving : dirty ? text.unsaved : text.saved}
        </span>
    {/snippet}

    <div class="workspace">
        <nav aria-label={text.originals}>
            <h3>{text.voiceovers}<small>{events.length}</small></h3>
            {#each events as event (event.id)}
                {@const issues = languages.flatMap(({ id, name }) => {
                    const state = status(event, id);
                    return state === text.current ? [] : [titleCase(name) + ' · ' + state];
                })}
                {@const frame = frameLabel(event.frame + 1)}
                <button class="original" class:has-issue={issues.length > 0}
                    type="button" aria-pressed={selected?.id === event.id} disabled={busy}
                    title={issues.length ? issues.join('\n') : undefined}
                    onclick={() => { selectedId = event.id; player.stop(); }}>
                    <small>{frame}</small>
                    <span class="original-text">{originalText(event).trim() || text.empty}</span>
                    {#if issues.length}
                        <span class="issue" role="img" aria-label={issues.join(', ')}><ActionIcon type="warning" /></span>
                    {/if}
                </button>
            {/each}
        </nav>
        {#if selected}
            <nav class="languages" aria-label={text.languages}>
                <h3>{text.languages}<small>{languages.length}</small></h3>
                {#each languages as { id, name }, index (id)}
                    {@const state = status(selected, id)}
                    <button class="language" class:has-issue={state !== text.current}
                        type="button" aria-pressed={target?.id === id} disabled={busy || index === 0}
                        title={state} aria-label={titleCase(name) + ' · ' + state}
                        onclick={() => { targetId = id; player.stop(); }}>
                        <span class="indicator" class:ready={state === text.current} aria-hidden="true">
                            {#if state === text.current}<ActionIcon type="check" />
                            {:else}<ActionIcon type="warning" />{/if}
                        </span>
                        <span class="language-name">
                            {titleCase(name)}{#if !index} · {text.sourceLabel}{/if}
                            {#if state !== text.current}<small aria-hidden="true">{state}</small>{/if}
                        </span>
                    </button>
                {/each}
            </nav>
            <div class="texts">
                {#each visible as { id, name }, index (selected.id + '/' + id)}
                    {@const key = selected.id + '/' + id}
                    {@const recording = recordings[key]}
                    {@const translationNeeded = needsTranslation(selected, id)}
                    {@const value = index === 0 ? originalText(selected) : translated(selected, id)}
                    {@const state = status(selected, id)}
                    <section>
                        <div class="language-heading">
                            <strong>{titleCase(name)}</strong>
                            <small>{index ? text.targetLabel : text.sourceLabel}</small>
                            {#if translationNeeded}<span class="warning">{text.needsTranslation}</span>{/if}
                        </div>
                        {#if index === 0}
                            <textarea aria-label={text.primary(titleCase(name))} maxlength={maxLength} rows="4" wrap="soft"
                                disabled={busy} {value} bind:this={originalEditor}
                                onfocus={(event) => lastFocusedEditor = event.currentTarget}
                                oninput={(event) => changeDraft(selected, { text: event.currentTarget.value })}></textarea>
                        {:else}
                            <textarea aria-label={titleCase(name)} maxlength={maxLength} rows="4" wrap="soft" disabled={busy}
                                {value} oninput={(event) => writeTranslation(selected, id, event.currentTarget.value, null)}></textarea>
                        {/if}
                        <div class="field-actions">
                            {#if index === 0}
                                <button type="button" disabled={!value.trim() || busy}
                                    onclick={() => run('check', [{ event: selected, code: id }])}><ActionIcon type="check"/>{text.check}</button>
                                <button type="button" disabled={!selectedTranslations.length || busy}
                                    onclick={() => run('translate', selectedTranslations)}><ActionIcon type="translate"/>{text.translateSelected}</button>
                                <ElevenLabsTagPicker editor={originalEditor} editorUsed={lastFocusedEditor === originalEditor}
                                    {value} {maxLength} disabled={busy} text={text.elevenLabsTags}
                                    onEdit={(next) => changeDraft(selected, { text: next })} />
                            {:else}
                                <button type="button" disabled={!originalText(selected).trim() || busy}
                                    onclick={() => run('translate', [{ event: selected, code: id }])}><ActionIcon type="translate"/>{text.translate}</button>
                                <button type="button" disabled={!translationNeeded || !value.trim() || !originalText(selected).trim() || busy}
                                    onclick={async () => { writeTranslation(selected, id, value, originalText(selected)); await flush(); }}>
                                    <ActionIcon type="check"/>{text.approveExisting}
                                </button>
                            {/if}
                        </div>
                        <div class="audio">
                            {#if recording}
                                {@const label = playing === key ? audioText.stopLanguage(name) : audioText.playLanguage(name)}
                                <button type="button" class="button primary play" title={label} aria-label={label} disabled={busy}
                                    onclick={() => player.toggle(selected.id, id)}><ActionIcon type={playing === key ? 'stop' : 'play'} /></button>
                                {#if !generating}
                                    <RecordingWaveform {loadAudio} eventId={selected.id} code={id} progress={playing === key ? playback : 0} unavailable={text.waveUnavailable}/>
                                {/if}
                            {/if}
                            {#if state !== text.current && (!translationNeeded || recording)}
                                <span class="warning">{translationNeeded ? text.needsGeneration : state}</span>
                            {/if}
                            <button type="button" class="button secondary generate" disabled={busy || translationNeeded || !value.trim()}
                                onclick={() => generate('single', selected, id)}><ActionIcon type="wave"/>{audioText.generate}</button>
                        </div>
                    </section>
                {/each}
            </div>
        {/if}
    </div>

    {#snippet actions()}
        <div class="footer">
            <strong>{text.projectScope}</strong>
            <button type="button" class="button secondary" disabled={!translationTasks('check').length || busy}
                onclick={() => run('check', translationTasks('check'))}><ActionIcon type="check"/>{text.checkAll}</button>
            <SplitButton bind:element={translationSplit}>
                {#snippet main()}
                    <button type="button" class="button secondary split-main" disabled={busy || !changedTranslations.length}
                        onclick={() => { more = null; run('translate', changedTranslations); }}>
                        <ActionIcon type="translate"/>{text.translateChanged(changedTranslations.length)}</button>
                {/snippet}
                {#snippet side()}
                    <button type="button" class="button secondary split-side" aria-expanded={more === 'translate'}
                        aria-label={text.moreTranslations} title={text.moreTranslations} disabled={busy || !allTranslations.length}
                        onclick={() => more = more === 'translate' ? null : 'translate'}><ActionIcon type="down"/></button>
                {/snippet}
                {#if more === 'translate'}
                    <button type="button" class="button secondary all" disabled={busy}
                        onclick={() => { more = null; run('translate', allTranslations); }}><ActionIcon type="translate"/>{text.translateAll}</button>
                {/if}
            </SplitButton>
            <div class="generation-actions">
                <SplitButton bind:element={split}>
                    {#snippet main()}
                        <button type="button" class="button primary split-main" disabled={busy || saving || (!plan?.changed && !dirty)}
                            onclick={() => { more = null; generate('changed'); }}>{text.generateChanged(plan?.changed ?? 0)}</button>
                    {/snippet}
                    {#snippet side()}
                        <button type="button" class="button primary split-side" aria-expanded={more === 'generate'} aria-label={text.more} title={text.more}
                            disabled={busy || !events.length} onclick={() => more = more === 'generate' ? null : 'generate'}><ActionIcon type="down"/></button>
                    {/snippet}
                    {#if more === 'generate'}
                        <button type="button" class="button secondary all" disabled={busy}
                            onclick={() => { more = null; generate('all'); }}><ActionIcon type="regenerate"/>{audioText.regenerateAll}</button>
                    {/if}
                </SplitButton>
            </div>
        </div>
    {/snippet}
</DialogFrame>

{#if progress}
    <ProgressDialog bind:this={progressDialog} caption={progress.caption} message={progress.message} step={progress.step}
        detail={aiProgressLabel(progress.model, language)} {language} />
{/if}

{#if proposal}
    <StandardDialog kind="question" size="wide" title={text.correction}
        labels={{ ...labels, no: text.reject, yes: text.accept }} closeOnDim={false} onResult={resolveCorrection}>
        {#snippet fields()}
            <div class="comparison">
                <section><strong>{text.original}</strong><p>{proposal.previous}</p></section>
                <section><strong>{text.proposed}</strong><p>{proposal.next}</p></section>
            </div>
        {/snippet}
    </StandardDialog>
{/if}

<style>
    .save-state, h3, .language-heading, .field-actions, .audio, .footer, nav button, .field-actions button {
        display: flex; align-items: center; gap: 10px;
    }
    .save-state { font-size: 13px; color: var(--muted); gap: 5px; }
    .saved :global(svg) { color: var(--notification-success); }
    .workspace { display: grid; grid-template-columns: 23% clamp(175px, 16%, 255px) minmax(0, 1fr);
        grid-template-rows: minmax(0,1fr); height: 100%; background: var(--canvas); }
    nav, .texts { min-width: 0; min-height: 0; overflow: auto; overscroll-behavior: contain; padding: 0 14px 14px; }
    nav { border-right: 1px solid var(--border); }
    .languages { background: color-mix(in srgb, var(--surface) 72%, var(--canvas)); padding-inline: 10px; }
    h3 { position: sticky; top: 0; z-index: 1; background: var(--canvas); margin: 0; padding: 19px 4px; justify-content: space-between; font-size: 17px; }
    .languages h3 { background: inherit; }
    h3 small, .language-heading small { border-radius: 20px; font-size: 12px; font-weight: 600; padding: 3px 9px;
        background: var(--selection); color: var(--accent-text); }
    nav button, .field-actions button { background: transparent; color: var(--text); border: 1px solid transparent;
        border-radius: var(--radius-control); text-align: start; padding: 9px; cursor: pointer; }
    nav button { width: 100%; margin-bottom: 4px; font-size: 14px; }
    .original { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 5px 8px; background: var(--surface);
        border-color: var(--border); padding: 12px; margin-bottom: 8px; }
    .original small { color: var(--muted); font-variant-numeric: tabular-nums; grid-column: 1; }
    .original-text { grid-column: 1 / -1; display: -webkit-box; -webkit-line-clamp: 3;
        -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; }
    .original .issue { grid-column: 2; grid-row: 1; }
    nav button:hover:enabled, nav button[aria-pressed=true], .field-actions button:hover:enabled { background: var(--selection); }
    .original[aria-pressed=true] { box-shadow: inset 4px 0 var(--accent); }
    .original[aria-pressed=true] small, .language[aria-pressed=true] { color: var(--accent-text); font-weight: 700; }
    .language:disabled { cursor: default; }
    nav .has-issue { border-color: var(--error-text); color: var(--text);
        background: color-mix(in srgb, var(--error-text) 17%, var(--surface)); }
    nav .has-issue:hover:enabled, nav .has-issue[aria-pressed=true] {
        background: color-mix(in srgb, var(--error-text) 25%, var(--surface)); }
    nav .has-issue[aria-pressed=true] { box-shadow: inset 4px 0 var(--accent); }
    .original.has-issue small, .language-name small { color: var(--error-text); font-weight: 700; }
    .language-name { min-width: 0; overflow-wrap: anywhere; }
    .language-name small { display: block; margin-block-start: 2px; }
    .issue, .has-issue .indicator { display: grid; place-items: center; flex: none; width: 23px; height: 23px;
        border-radius: 50%; background: var(--error-text); color: var(--surface); }
    .warning { color: var(--warning-text); }
    .indicator.ready { background: var(--notification-success); color: var(--surface); border-radius: 50%; }
    .texts { display: grid; grid-auto-rows: minmax(min-content, 1fr); gap: 16px; padding: 18px; }
    .texts section { min-width: 0; display: flex; flex-direction: column; gap: 9px; padding: clamp(12px,1.3vw,22px);
        background: var(--surface); border-radius: var(--radius-panel); border: 1px solid var(--border); }
    .language-heading strong { font-size: 19px; }
    .warning { font-size: 13px; }
    .language-heading .warning, .generate, .generation-actions { margin-inline-start: auto; }
    textarea { flex: 1 0 auto; display: block; width: 100%; min-height: 76px; padding: 10px 12px; border: 1px solid var(--border-strong);
        border-radius: var(--radius-control); background: var(--surface); color: var(--text); font: 15px/1.5 system-ui,sans-serif; resize: vertical; }
    .field-actions, .audio, .footer, .language-heading { flex-wrap: wrap; }
    .field-actions button { font-size: 14px; padding: 5px; font-weight: 550; gap: 6px; }
    .field-actions button:disabled { opacity: .5; cursor: not-allowed; }
    .field-actions button + button { border-left-color: var(--border); border-radius: 0; padding-left: 14px; }
    .audio { background: var(--canvas); border-radius: 10px; padding: 10px 12px; gap: 14px; }
    .button { min-height: 36px; font-size: 14px; padding: 7px 12px; gap: 7px; }
    .button.secondary { border-color: var(--border); }
    .play { border-radius: 50%; width: 36px; padding: 0; }
    .play :global(svg) { fill: currentColor; }
    .footer { width: 100%; }
    .footer strong { padding-right: 15px; border-right: 1px solid var(--border); }
    .all { position: absolute; bottom: calc(100% + 6px); right: 0; width: max-content; z-index: 3;
        box-shadow: 0 4px 16px var(--dialog-shadow); }
    .comparison { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 220px), 1fr)); gap: 12px; }
    .comparison section { min-width: 0; }
    .comparison p { white-space: pre-wrap; overflow-wrap: anywhere; max-height: 50dvh; overflow: auto; margin: 5px 0 0;
        border: 1px solid var(--border); background: var(--canvas); border-radius: var(--radius-control); padding: 8px; }
    @media (max-width: 960px) {
        .workspace { grid-template-columns: 28% minmax(0,1fr); grid-template-rows: minmax(0, 40%) minmax(0, 1fr); }
        .texts { grid-column: 2; grid-row: 1 / 3; padding: 10px; }
        .languages { border-top: 1px solid var(--border); }
        nav { padding-inline: 7px; }
        h3 { padding-block: 10px; }
        .footer strong { display: none; }
    }
    @media (max-height: 820px) {
        .texts { gap: 10px; padding-block: 10px; }
        .texts section { padding-block: 10px; gap: 5px; }
        textarea { height: 76px; }
        .audio { padding-block: 6px; }
    }
</style>
