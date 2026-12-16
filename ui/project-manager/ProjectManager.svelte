<script>
    import { onMount, tick } from 'svelte';
    import { languageOptions, locales } from '../locales/index.mjs';
    import config from '../../src/preferences-config.cjs';
    import BuildStamp from '../components/BuildStamp.svelte';
    import { notify } from '../components/notifications/notifications.mjs';
    import StandardDialog from '../components/dialogs/StandardDialog.svelte';
    import ProgressDialog from '../components/dialogs/ProgressDialog.svelte';
    import NewProjectDialog from './NewProjectDialog.svelte';
    import CloneProjectDialog from './CloneProjectDialog.svelte';
    import ActionIcon from '../components/ActionIcon.svelte';
    import ProjectScreen from '../project-editor/ProjectScreen.svelte';
    import SettingsDialog from '../settings/SettingsDialog.svelte';

    let { preferences, projects, resolve, ai, platform, buildInfo, onReload } = $props();
    const { themes } = config;
    let text = $derived(locales[$preferences.language]);
    let recents = $state([]);
    let project = $state(null);
    let newProject = $state(false);
    let cloneDialog = $state.raw(null);
    let settings = $state(false);
    let busy = $state(false);
    let missingRecent = $state(null);
    let recentList = $state();
    let newProjectButton = $state();
    let openingRecent = $state(false);
    let progressDialog = $state();

    onMount(() => {
        projects?.getRecent().then(({ value }) => { recents = value ?? []; }).catch(() => {});
    });

    function enter({ project: opened, recents: updated }) {
        newProject = false;
        cloneDialog = null;
        recents = updated;
        project = opened;
    }

    function reportFailure(code, title) {
        notify(text.projectErrors[code] ?? text.projectErrors['project-operation-failed'], { type: 'error', title });
    }

    async function open(operation, recent = null, onOpened = enter) {
        if (busy) return;
        busy = true;
        const timer = recent ? setTimeout(() => openingRecent = true, 250) : undefined;
        let result;
        try {
            result = await operation();
        } catch {
            result = { error: 'project-operation-failed' };
        } finally {
            clearTimeout(timer);
            if (openingRecent) {
                await tick();
                await progressDialog?.close();
                openingRecent = false;
            }
            busy = false;
        }
        if (recent && result.error === 'missing-directory') missingRecent = recent;
        else if (result.error) reportFailure(result.error, text.openFailed);
        else if (result.value) onOpened(result.value);
    }

    function cloneRecent(entry, trigger) {
        return open(() => projects.prepareRecentClone(entry.directory, entry.id), entry, (prefill) => {
            cloneDialog = { prefill, trigger };
        });
    }

    async function dismissClone() {
        const trigger = cloneDialog?.trigger;
        cloneDialog = null;
        await tick();
        trigger?.focus();
    }

    async function forget(entry) {
        if (busy) return;
        busy = true;
        const index = recents.findIndex(({ directory }) => directory === entry.directory);
        try {
            const result = await projects.forgetRecent(entry.directory, entry.id);
            if (result.error) reportFailure(result.error);
            else recents = result.value;
        } catch {
            reportFailure('project-operation-failed');
        } finally {
            busy = false;
        }
        await tick();
        const links = recentList?.querySelectorAll('.recent-project');
        (links?.[Math.min(index, links.length - 1)] ?? newProjectButton)?.focus();
    }

    function finishMissingRecent({ action }) {
        const entry = missingRecent;
        missingRecent = null;
        if (action === 'yes') void forget(entry);
    }

    async function back() {
        project = null;
        await tick();
        newProjectButton?.focus();
    }
</script>

{#if project}
<ProjectScreen {project} {resolve} {projects} {ai} {platform} backLabel={text.back} aiText={text.settings}
    instructionText={text.voiceInstructions} language={$preferences.language}
    text={text.editor} dialogs={text.dialogs} onBack={back} onRenamed={enter} showEffectsPreview={$preferences.showEffectsPreview}
    shortcuts={$preferences.editorShortcuts} onShortcuts={preferences.setEditorShortcuts}
    snapping={$preferences.snapping} onToggleSnapping={preferences.setSnapping}
    editorLayout={$preferences.editorLayout} onLayoutChange={preferences.setEditorLayout}
    projectInspectorTab={$preferences.projectInspectorTab} onProjectInspectorTabChange={preferences.setProjectInspectorTab}
    frameColorTab={$preferences.frameColorTab} onFrameColorTabChange={preferences.setFrameColorTab}
    onTogglePreview={preferences.setShowEffectsPreview} />
{:else}
<div class="manager-screen">
<header class="topbar">
    <div class="brand">
        <span class="wave" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span>
        <span>Kk Screenflow</span>
    </div>

    <div class="preferences">
        <label class="preference">
            <span>{text.language}</span>
            <span class="select-wrap">
                <select value={$preferences.language} onchange={(event) => preferences.setLanguage(event.currentTarget.value)}>
                    {#each languageOptions as option (option.code)}
                        <option value={option.code} lang={option.code}>{option.label}</option>
                    {/each}
                </select>
                <i class="chevron down" aria-hidden="true"></i>
            </span>
        </label>
        <label class="preference">
            <span>{text.appearance}</span>
            <span class="select-wrap theme-select">
                <i class="appearance-icon" class:light={$preferences.theme === 'light'} aria-hidden="true"></i>
                <select value={$preferences.theme} onchange={(event) => preferences.setTheme(event.currentTarget.value)}>
                    {#each themes as theme (theme)}
                        <option value={theme}>{text[theme]}</option>
                    {/each}
                </select>
                <i class="chevron down" aria-hidden="true"></i>
            </span>
        </label>
        <button class="button secondary settings-button" type="button" disabled={busy || !ai} onclick={() => settings = true}>
            <span aria-hidden="true">⚙</span>{text.settings.title}
        </button>
    </div>
</header>

<main class="project-manager">
    <section class="hero" aria-labelledby="page-title">
        <div class="equalizer" aria-hidden="true">
            {#each Array(12) as _}<i></i>{/each}
        </div>
        <div class="hero-content">
            <h1 id="page-title">{text.title}</h1>
            <div class="actions">
                <button bind:this={newProjectButton} class="button primary" type="button" disabled={busy} onclick={() => newProject = true}>
                    <i class="plus-icon" aria-hidden="true"></i>{text.create}
                </button>
                <button class="button secondary" type="button" disabled={busy} onclick={() => open(() => projects.pickAndOpen(text.chooseProjectTitle))}>
                    <i class="folder-icon" aria-hidden="true"></i>{text.open}
                </button>
                <button class="button secondary clone-project" type="button" disabled={busy} aria-haspopup="dialog"
                    onclick={(event) => cloneDialog = { trigger: event.currentTarget }}><ActionIcon type="copy" />{text.clone.title}</button>
            </div>
        </div>
    </section>

    <section aria-labelledby="recent-title" class="recent">
        <h2 id="recent-title">{text.recent}</h2>
        {#if recents.length}
            <ul class="recent-list" bind:this={recentList}>
                {#each recents as entry (entry.directory)}
                    <li>
                        <button class="recent-project" type="button" disabled={busy} onclick={() => open(() => projects.openRecent(entry.directory), entry)}>
                            <span class="project-icon" aria-hidden="true"><i class="folder-icon"></i></span>
                            <span class="project-label">
                                <strong>{entry.name}</strong>
                                <span>{entry.directory}</span>
                            </span>
                            <i class="chevron" aria-hidden="true"></i>
                        </button>
                        <div class="recent-actions">
                            <button class="clone-recent" type="button" disabled={busy} title={text.clone.title} aria-haspopup="dialog"
                                aria-label={text.clone.named(entry.name)} onclick={(event) => cloneRecent(entry, event.currentTarget)}><ActionIcon type="copy" /></button>
                            <button class="forget-recent" type="button" disabled={busy} title={text.removeRecent}
                                aria-label={text.removeNamedRecent(entry.name)} onclick={() => forget(entry)}>
                                <span aria-hidden="true">×</span>
                            </button>
                        </div>
                    </li>
                {/each}
            </ul>
        {:else}
            <p class="empty">{text.noRecent}</p>
        {/if}
    </section>
</main>

<footer class="build-footer">
    <BuildStamp {buildInfo} language={$preferences.language} versionLabel={text.version} builtLabel={text.builtAt} />
    <button class="reload-button" type="button" title={text.reloadInterface} aria-label={text.reloadInterface}
        disabled={busy} onclick={() => onReload($preferences)}><span aria-hidden="true">↻</span></button>
</footer>
</div>

{#if newProject}
    <NewProjectDialog {projects} {text} onCreated={enter} onDismiss={() => newProject = false} />
{:else if cloneDialog}
    <CloneProjectDialog {projects} {text} prefill={cloneDialog.prefill} onCreated={enter} onDismiss={dismissClone} />
{:else if settings}
    <SettingsDialog api={ai} text={text.settings} labels={text.dialogs} instructionText={text.voiceInstructions} language={$preferences.language}
        {platform} onShortcuts={preferences.setEditorShortcuts}
        onDismiss={() => settings = false} />
{:else if openingRecent}
    <ProgressDialog bind:this={progressDialog} caption={text.openProgress} message={text.validatingProject} />
{:else if missingRecent}
    <StandardDialog kind="question" title={text.missingRecentTitle} labels={{ ...text.dialogs, no: text.keepRecent }}
        confirmLabel={text.removeRecent} message={text.missingRecentMessage(missingRecent.name)} closeOnDim onResult={finishMissingRecent} />
{/if}
{/if}

<style>
    .manager-screen { display: flex; flex-direction: column; min-height: 100vh; }

    .build-footer {
        display: flex;
        align-items: center;
        justify-content: flex-end;
        gap: 7px;
        margin-block-start: auto;
        padding: 0 var(--page-gutter) 12px;
        color: var(--muted);
        font-size: 11px;
        font-variant-numeric: tabular-nums;
        text-align: end;
    }

    .reload-button {
        display: grid;
        flex: 0 0 28px;
        place-items: center;
        height: 28px;
        padding: 0;
        border: 0;
        border-radius: 6px;
        background: transparent;
        color: inherit;
        font-size: 18px;
        line-height: 1;
        cursor: pointer;
    }

    .reload-button:hover:not(:disabled) { background: var(--selection); color: var(--text); }
    .reload-button:disabled { opacity: .55; cursor: not-allowed; }

    .topbar, .project-manager {
        width: min(1120px, calc(100% - var(--page-gutter) * 2));
        margin-inline: auto;
    }

    .topbar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: 12px 24px;
        min-height: 74px;
        padding-block: 12px;
        border-bottom: 1px solid var(--border);
    }

    .brand, .preferences, .preference {
        display: flex;
        align-items: center;
    }

    .brand {
        gap: 14px;
        font-size: 19px;
        font-weight: 720;
        letter-spacing: -.025em;
        white-space: nowrap;
    }

    .brand > span:last-child {
        border-inline-start: 1px solid var(--border-strong);
        padding-inline-start: 14px;
    }

    .wave {
        display: flex;
        align-items: center;
        gap: 3px;
        height: 28px;
        color: var(--accent-text);
    }

    .wave i {
        width: 3px;
        height: 12px;
        border-radius: 2px;
        background: currentColor;
    }

    .wave i:nth-child(2), .wave i:nth-child(4) { height: 19px; }
    .wave i:nth-child(3) { height: 26px; }

    .preferences {
        flex-wrap: wrap;
        gap: 8px 20px;
    }

    .settings-button { min-height: 36px; gap: 6px; padding: 5px 10px; font-size: 13px; }
    .settings-button span { font-size: 16px; line-height: 1; }

    .preference {
        gap: 8px;
        font-size: 13px;
        font-weight: 540;
        color: var(--muted);
    }

    .select-wrap {
        position: relative;
        display: inline-flex;
        color: var(--text);
    }

    select {
        appearance: none;
        min-height: 36px;
        min-width: 104px;
        padding: 5px 30px 5px 10px;
        border: 1px solid var(--border-strong);
        border-radius: var(--radius-control);
        background: var(--surface);
        color: inherit;
        font: inherit;
        cursor: pointer;
    }

    .theme-select select { padding-inline-start: 30px; }

    .appearance-icon {
        position: absolute;
        inset-inline-start: 12px;
        top: 50%;
        width: 10px;
        height: 10px;
        border-radius: 50%;
        box-shadow: -3px 2px 0 1px currentColor;
        transform: translateY(-62%);
        pointer-events: none;
    }

    .appearance-icon.light {
        border: 1.5px solid currentColor;
        box-shadow: none;
        transform: translateY(-50%);
    }

    .chevron {
        display: inline-block;
        flex: none;
        width: 8px;
        height: 8px;
        border: solid currentColor;
        border-width: 0 1.5px 1.5px 0;
        transform: rotate(-45deg);
    }

    .chevron.down {
        position: absolute;
        inset-inline-end: 12px;
        top: calc(50% - 5px);
        transform: rotate(45deg);
        pointer-events: none;
    }

    .project-manager {
        padding-block: clamp(20px, 4vw, 36px) 28px;
    }

    .hero {
        position: relative;
        isolation: isolate;
        overflow: hidden;
        padding: clamp(24px, 5vw, 48px);
        border: 1px solid var(--border);
        border-radius: var(--radius-panel);
        background: var(--surface);
    }

    .hero-content { position: relative; z-index: 1; }

    h1 {
        margin: 0;
        font-size: clamp(34px, 5vw, 58px);
        line-height: 1.05;
        letter-spacing: -.045em;
        font-weight: 760;
    }

    .actions {
        display: flex;
        flex-wrap: wrap;
        gap: 12px;
        margin-top: 25px;
    }

    .equalizer {
        position: absolute;
        inset: 0 0 0 auto;
        display: flex;
        align-items: flex-end;
        gap: 8px;
        width: 40%;
        padding: 20px 12px 0 9%;
        overflow: hidden;
        color: var(--art);
        background-image: linear-gradient(to right, var(--grid) 1px, transparent 1px),
            linear-gradient(to bottom, var(--grid) 1px, transparent 1px);
        background-size: 27px 27px;
        mask-image: linear-gradient(to right, transparent, #000 32%);
        pointer-events: none;
    }

    .equalizer i {
        flex: 1 1 0;
        min-width: 4px;
        height: 24%;
        border-radius: 5px 5px 0 0;
        background: linear-gradient(to bottom, currentColor, transparent);
    }

    .equalizer i:nth-child(2), .equalizer i:nth-child(11) { height: 35%; }
    .equalizer i:nth-child(3), .equalizer i:nth-child(12) { height: 43%; }
    .equalizer i:nth-child(4), .equalizer i:nth-child(10) { height: 54%; }
    .equalizer i:nth-child(5), .equalizer i:nth-child(7) { height: 71%; }
    .equalizer i:nth-child(6) { height: 64%; }
    .equalizer i:nth-child(8) { height: 84%; }
    .equalizer i:nth-child(9) { height: 66%; }

    .recent { margin-top: clamp(24px, 3.5vw, 34px); }

    h2 {
        margin: 0 0 13px;
        font-size: clamp(20px, 3vw, 28px);
        line-height: 1.2;
        letter-spacing: -.027em;
    }

    .recent-list {
        margin: 0;
        padding: 0;
        list-style: none;
        border: 1px solid var(--border);
        border-radius: var(--radius-panel);
        background: var(--surface);
    }

    .recent-list li + li { border-top: 1px solid var(--border); }
    .recent-list li { position: relative; }

    .recent-project {
        display: grid;
        grid-template-columns: auto minmax(0, 1fr) 65px;
        align-items: center;
        gap: 15px;
        width: 100%;
        min-height: 69px;
        padding: 11px 23px 11px 16px;
        border: 0;
        border-radius: var(--radius-control);
        background: transparent;
        color: var(--text);
        text-align: start;
        cursor: pointer;
    }

    .recent-project:hover { background: var(--selection); }
    .recent-project:focus-visible { outline-offset: -3px; }
    .recent-project .chevron { justify-self: end; color: var(--accent-text); }
    .recent-actions {
        position: absolute;
        inset-inline-end: 10px;
        inset-block-start: 50%;
        translate: 0 -50%;
        display: flex;
        gap: 4px;
        opacity: 0;
        pointer-events: none;
    }
    .recent-actions button {
        display: grid; place-items: center; width: 34px; height: 34px; padding: 0; border: 0;
        border-radius: var(--radius-control); background: transparent; color: var(--muted); cursor: pointer;
    }
    .recent-actions button:disabled { opacity: .55; cursor: default; }
    .recent-actions .forget-recent { font-size: 23px; }
    .recent-list li:is(:hover, :focus-within) .recent-actions { opacity: 1; pointer-events: auto; }
    .recent-list li:is(:hover, :focus-within) .chevron { visibility: hidden; }
    .recent-actions button:hover:enabled { background: var(--selection); color: var(--text); }
    @media (hover: none) {
        .recent-actions { opacity: 1; pointer-events: auto; }
        .recent-project .chevron { visibility: hidden; }
    }

    .project-icon {
        display: grid;
        place-items: center;
        width: 42px;
        height: 42px;
        border-radius: var(--radius-control);
        background: var(--icon-surface);
        color: var(--text);
    }

    .project-label { display: grid; gap: 3px; overflow-wrap: anywhere; }
    .project-label strong { font-size: 15px; font-weight: 680; }
    .project-label > span { color: var(--muted); font-size: 13px; }

    .empty {
        margin: 0;
        padding: 19px 16px;
        border: 1px solid var(--border);
        border-radius: var(--radius-panel);
        background: var(--surface);
        color: var(--muted);
    }

    @media (max-width: 740px) {
        .equalizer { opacity: .46; }
    }

    @media (max-width: 570px) {
        .topbar { justify-content: flex-start; }
        .preferences { flex-basis: 100%; }
        .equalizer { display: none; }
    }

    @media (max-width: 400px) {
        .actions { display: grid; }
        .preferences { column-gap: 12px; }
    }
</style>
