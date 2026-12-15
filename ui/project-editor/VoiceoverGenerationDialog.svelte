<script>
    import { onMount, tick } from 'svelte';
    import { notify } from '../components/notifications/notifications.mjs';
    import ProgressDialog from '../components/dialogs/ProgressDialog.svelte';
    import { aiProgressLabel } from '../ai-progress.mjs';

    let { api, projectId, mode, target, events, languages, language, text, errors, onDone } = $props();
    let dialog;
    let progress = $state.raw(null);
    let stopping = $state(false);
    let mounted = true;
    let timer;
    const title = $derived(mode === 'single' ? text.single : text.title);
    const value = $derived(progress?.total ? progress.done / progress.total * 100 : 0);
    const message = $derived(progress?.total > 1 ? `${progress.done}/${progress.total}`
        : stopping ? text.stopping : progress ? title : text.preparing);

    function report(code) {
        notify(errors[code] ?? errors['project-operation-failed'], { type: 'error', title });
    }

    function showIssues(message, issues, type = 'error') {
        const details = issues.slice(0, 30).map(({ id, language: code, code: error }) => {
            const item = text.item(languages.find(({ id }) => id === code)?.name ?? code, (events.find((event) => event.id === id)?.frame ?? 0) + 1);
            return `${item} · ${errors[error] ?? errors['project-operation-failed']}`;
        });
        if (issues.length > details.length) details.push(text.moreIssues(issues.length - details.length));
        notify(message, { type, title, details, duration: details.length ? 0 : undefined });
    }

    async function finish(result) {
        if (!mounted) return;
        if (result) showIssues(result.state === 'cancelled' ? text.cancelled(result.succeeded, result.total)
            : text.finished(result.succeeded, result.total), result.errors ?? [], result.errors?.length ? 'error'
                : result.state === 'cancelled' ? 'info' : 'success');
        await tick();
        await dialog?.close();
        onDone();
    }

    async function start() {
        try {
            const result = await api.startNarration(projectId, mode, target);
            if (!mounted) return;
            if (result.error) report(result.error);
            else if (result.value.issues) showIssues(text.blocked, result.value.issues, 'warning');
            else {
                if (result.value.deliveryUnsupported) notify(text.deliveryUnsupported, { type: 'warning', title, duration: 8500 });
                progress = result.value.progress;
                if (progress.state === 'running') {
                    timer = setTimeout(poll, 120);
                    return;
                }
                await finish(progress);
                return;
            }
        } catch { if (mounted) report('project-operation-failed'); }
        await finish();
    }

    async function poll() {
        try {
            const result = await api.narrationProgress(projectId, progress.runId);
            if (!mounted) return;
            if (result.value) {
                progress = result.value;
                if (progress.state === 'running') timer = setTimeout(poll, 120);
                else await finish(progress);
                return;
            }
            report(result.error);
        } catch { if (mounted) report('project-operation-failed'); }
        await finish();
    }

    async function abort() {
        if (!progress?.runId || stopping) return;
        stopping = true;
        const result = await api.cancelNarration(projectId, progress.runId).catch(() => ({ error: 'project-operation-failed' }));
        if (result.error) {
            stopping = false;
            throw Error(result.error);
        }
    }

    onMount(() => {
        void start();
        return () => { mounted = false; clearTimeout(timer); };
    });
</script>

<ProgressDialog bind:this={dialog} caption={title} {message} {value} {language}
    detail={aiProgressLabel(progress?.current, language)}
    abort={progress?.state === 'running' ? { label: text.abort, action: abort } : undefined} />
