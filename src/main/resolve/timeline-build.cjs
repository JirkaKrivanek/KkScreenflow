const { randomUUID } = require('node:crypto');
const { displayName } = require('../../project-names.cjs');
const { loadEditor } = require('../projects/editor.cjs');
const { openAudioStore } = require('../projects/narration-audio-store.cjs');
const { recordedNarration } = require('../projects/narration-generation.cjs');
const { fingerprint } = require('../projects/narration-text.cjs');
const { ResolveError } = require('./bridge.cjs');
const { outputModes } = require('../../timeline-output.cjs');
const { planTimelines } = require('./timeline-plan.cjs');
const { openBuildStore } = require('./timeline-assets.cjs');
const { writeTimeline } = require('./timeline-writer.cjs');

const normalized = (name) => displayName(name).toLowerCase();
const validName = (name) => name && name.length <= 200 && !/[\u0000-\u001f\u007f]/u.test(name);

async function allTimelines(project) {
    const result = [];
    const count = await project.GetTimelineCount();
    for (let index = 1; index <= count; index += 1) {
        const timeline = await project.GetTimelineByIndex(index);
        if (timeline) result.push({ timeline, id: await timeline.GetUniqueId(), name: await timeline.GetName() });
    }
    return result;
}

async function* poolItems(folder) {
    if (!folder) return;
    yield* await folder.GetClipList() ?? [];
    for (const child of await folder.GetSubFolderList() ?? []) yield* poolItems(child);
}

async function mediaAtPaths(pool, paths, folder) {
    const files = new Set(paths);
    const items = new Map();
    for await (const item of folder ? await folder.GetClipList() ?? [] : poolItems(await pool.GetRootFolder())) {
        const file = await item.GetClipProperty('File Path');
        if (files.has(file)) items.set(file, item);
        if (items.size === files.size) break;
    }
    return items;
}

async function containsMedia(folder, id) {
    for (const clip of await folder.GetClipList() ?? []) {
        if (await clip.GetMediaId() === id) return true;
    }
    return false;
}

async function importAssets(pool, paths, index, staged, folder, focusDestination) {
    const assets = paths.length ? await mediaAtPaths(pool, paths, folder) : new Map();
    const pending = [];
    let misplaced = false;
    function register(item, id, file) {
        staged.push(item);
        index.media.push({ id, path: file });
    }
    try {
        for (const file of paths) {
            if (assets.has(file)) continue;
            if (folder) await focusDestination();
            const [item] = await pool.ImportMedia([file]) ?? [];
            if (!item) throw new ResolveError('timeline-import-failed');
            const id = await item.GetMediaId();
            if (!id) throw new ResolveError('timeline-import-failed');
            if (folder) pending.push({ item, id, file });
            else register(item, id, file);
            assets.set(file, item);
        }
    } finally {
        if (pending.length) {
            const imported = new Set(pending.map(({ id }) => id));
            for (const clip of await folder.GetClipList() ?? []) {
                imported.delete(await clip.GetMediaId());
                if (!imported.size) break;
            }
            for (const { item, id, file } of pending) {
                if (!imported.has(id)) register(item, id, file);
            }
            misplaced = Boolean(imported.size);
        }
    }
    if (misplaced) throw new ResolveError('timeline-output-bin-failed');
    return assets;
}

async function removeUnusedMedia({ project, pool }, entries, keep) {
    if (!entries.some(({ id }) => !keep.has(id))) return entries;
    // Resolve's usage count is not a reliable ownership check. Inspect current audio item references.
    for (const { timeline } of await allTimelines(project)) {
        const tracks = await timeline.GetTrackCount('audio');
        for (let track = 1; track <= tracks; track += 1) {
            for (const item of await timeline.GetItemListInTrack('audio', track) ?? []) {
                const clip = await item.GetMediaPoolItem();
                if (clip) keep.add(await clip.GetMediaId());
            }
        }
    }
    const candidates = new Map(entries.filter(({ id }) => !keep.has(id)).map((row) => [row.id, row.path]));
    const deleted = new Set();
    if (!candidates.size) return entries;
    for await (const item of poolItems(await pool.GetRootFolder())) {
        const id = await item.GetMediaId();
        if (candidates.has(id) && candidates.get(id) === await item.GetClipProperty('File Path')) {
            // Require zero usage as well when the bridge exposes it. It can include references outside ordinary audio tracks.
            const usage = await item.GetClipProperty('Usage');
            if (String(usage).trim() === '0' && await pool.DeleteClips([item])) deleted.add(id);
        }
    }
    return entries.filter(({ id }) => !deleted.has(id));
}

function namesFor(plans, existing, removals) {
    const occupied = new Set(existing.filter(({ id }) => !removals.has(id)).map(({ name }) => normalized(name)));
    return plans.map((plan) => {
        let name = plan.name;
        for (let index = 2; occupied.has(normalized(name)); index += 1) name = `${plan.name} (${index})`;
        occupied.add(normalized(name));
        return name;
    });
}

function createTimelineBuilder({ activeMediaPool, selectedSource, editorProject, ai, settings, findBin }) {
    async function readProject(id, poolId, clipId) {
        const { directory, versionId } = editorProject(id);
        const data = await loadEditor(directory, versionId);
        if (data.source?.poolId !== poolId || data.source?.id !== clipId) throw new ResolveError('source-changed');
        return { directory, versionId, data };
    }

    return {
        async getBuildHistory(projectId, poolId, clipId) {
            const { directory } = await readProject(projectId, poolId, clipId);
            const current = await activeMediaPool();
            if (current.poolId !== poolId) throw new ResolveError('source-changed');
            const log = openBuildStore(directory, poolId, projectId, settings).read();
            const owned = new Set(log.timelines.map(({ id }) => id));
            return (await allTimelines(current.project)).filter(({ id }) => owned.has(id)).map(({ id, name }) => ({ id, name }));
        },
        async buildTimelines(poolId, clipId, baseName, request) {
            const base = displayName(baseName);
            if (!validName(base)) throw new ResolveError('invalid-timeline-name');
            if (!outputModes.includes(request?.mode)) throw new ResolveError('invalid-timeline-mode');
            const { directory, versionId, data } = await readProject(request.projectId, poolId, clipId);
            const output = await selectedSource(poolId, clipId);
            const choice = data.outputBin;
            const destination = choice?.poolId === poolId ? await findBin(await output.pool.GetRootFolder(), choice.id) : null;
            if (choice && !destination) throw new ResolveError('timeline-output-bin-unavailable');
            const store = openBuildStore(directory, poolId, request.projectId, settings);
            const index = store.read();
            const recordings = [];
            let skippedVoiceovers = 0;
            if (data.events.some(({ type }) => type === 'voiceover')) {
                const audio = await openAudioStore(directory, versionId);
                const { issues, ready } = recordedNarration(data, ai.read(), audio.items);
                for (const { id, frame, retimeOffset, language, duration } of ready) {
                    let recording;
                    try {
                        recording = await audio.read(id, language);
                    } catch {
                        issues.push({ id, frame, language, code: 'voiceover-audio-unreadable' });
                        continue;
                    }
                    recordings.push({ frame, retimeOffset, language, duration, path: await store.voice(recording.bytes, language) });
                }
                if (issues.length) {
                    const approval = fingerprint([request.projectId, versionId, poolId, clipId, choice?.id, base, request.mode, data.languages, issues]);
                    if (request.voiceoverApproval !== approval) return { voiceoverReview: { issues, approval } };
                    skippedVoiceovers = issues.length;
                }
            }
            const plans = planTimelines(data, recordings, output.properties, base, request.mode);
            for (const plan of plans) {
                if (!plan.video) plan.silence = await store.silence(plan.duration, plan.fps);
            }
            const paths = [...new Set([...recordings.map((row) => row.path), ...plans.flatMap(({ silence }) => silence ? [silence] : [])])];
            const existing = await allTimelines(output.project);
            const owned = new Set(index.timelines.map(({ id }) => id));
            const approved = new Set(Array.isArray(request.remove) ? request.remove.filter((id) => typeof id === 'string') : []);
            const removals = new Map(existing.filter(({ id }) => owned.has(id) && approved.has(id)).map((entry) => [entry.id, entry]));
            const names = namesFor(plans, existing, removals);
            const staged = [];
            const added = [];
            const renamed = [];
            const previous = await output.project.GetCurrentTimeline();
            // Workflow Integration can return an empty object when no timeline is selected.
            const previousId = await previous?.GetUniqueId?.();
            const previousFolder = destination ? await output.pool.GetCurrentFolder() : null;
            const targetId = destination ? await destination.GetUniqueId?.() : null;
            const inDestination = async () => {
                const current = await output.pool.GetCurrentFolder();
                return targetId ? await current?.GetUniqueId?.() === targetId : current === destination;
            };
            async function focusDestination() {
                await checkCurrent();
                if (!await inDestination() && !await output.pool.SetCurrentFolder(destination)) {
                    throw new ResolveError('timeline-output-bin-failed');
                }
            }
            const language = request.locale === 'cs' ? 'cs' : 'en';
            const label = new Intl.DisplayNames(language, { type: 'language' });
            const labels = {
                languages: Object.fromEntries(data.languages.map((code) => [code, `${label.of(code)} (${code.toUpperCase()})`])),
                ...(language === 'cs' ? { source: 'Zvuk záznamu', padding: 'Délka videa (ticho)', marker: 'Značka' }
                    : { source: 'Source audio', padding: 'Video length (silence)', marker: 'Marker' }),
            };
            async function checkCurrent(timeline) {
                const active = await activeMediaPool();
                if (active.poolId !== poolId) throw new ResolveError('source-changed');
                if (timeline && await (await active.project.GetCurrentTimeline())?.GetUniqueId?.() !== await timeline.GetUniqueId()) {
                    throw new ResolveError('timeline-switched');
                }
            }
            let committed = false;
            try {
                await checkCurrent();
                const assets = await importAssets(output.pool, paths, index, staged, destination, focusDestination);
                for (const plan of plans) {
                    await checkCurrent();
                    if (destination) await focusDestination();
                    const timeline = await output.pool.CreateEmptyTimeline(`Screenflow ${randomUUID()}`);
                    if (!timeline) throw new ResolveError('timeline-create-failed');
                    added.push(timeline);
                    await writeTimeline(output, timeline, plan, assets, checkCurrent, labels);
                    if (destination) {
                        await checkCurrent(timeline);
                        const item = await timeline.GetMediaPoolItem?.();
                        const id = await item?.GetMediaId?.();
                        if (!id || (!await containsMedia(destination, id)
                            && (!await output.pool.MoveClips?.([item], destination) || !await containsMedia(destination, id)))) {
                            throw new ResolveError('timeline-output-bin-failed');
                        }
                    }
                }
                await checkCurrent(added.at(-1));
                for (const row of removals.values()) {
                    if (names.some((name) => normalized(name) === normalized(row.name))) {
                        if (!await row.timeline.SetName(`Screenflow backup ${randomUUID()}`)) throw new ResolveError('timeline-create-failed');
                        renamed.push(row);
                    }
                }
                for (const [i, timeline] of added.entries()) {
                    if (!await timeline.SetName(names[i])) throw new ResolveError('timeline-create-failed');
                    const id = await timeline.GetUniqueId();
                    if (!id) throw new ResolveError('timeline-create-failed');
                    index.timelines.push({ id, name: names[i] });
                }
                store.save(index);
                committed = true;
                let cleanupWarning = false;
                try {
                    await checkCurrent();
                    const removed = new Set();
                    for (const { id, timeline } of removals.values()) {
                        if (await output.pool.DeleteTimelines([timeline])) removed.add(id);
                        else cleanupWarning = true;
                    }
                    const latest = new Map((await allTimelines(output.project)).map(({ id, name }) => [id, name]));
                    index.timelines = index.timelines.filter(({ id }) => !removed.has(id) && latest.has(id))
                        .map(({ id }) => ({ id, name: latest.get(id) }));
                    const keep = new Set();
                    for (const asset of assets.values()) keep.add(await asset.GetMediaId());
                    index.media = await removeUnusedMedia(output, index.media, keep);
                    store.save(index);
                    const selected = added[0];
                    await output.project.SetCurrentTimeline(selected);
                } catch (error) {
                    cleanupWarning = true;
                    console.warn('Screenflow cleanup skipped:', error.message);
                }
                return { names, cleanupWarning, skippedVoiceovers };
            } finally {
                if (!committed) {
                    try {
                        const discarded = !added.length || await output.pool.DeleteTimelines(added);
                        for (const row of renamed) await row.timeline.SetName(row.name);
                        if (previousId && (await activeMediaPool()).poolId === poolId) await output.project.SetCurrentTimeline(previous);
                        if (discarded && staged.length) await output.pool.DeleteClips(staged);
                    } catch (error) {
                        console.warn('Screenflow could not roll back an incomplete build:', error.message);
                    }
                }
                if (previousFolder) {
                    try {
                        if ((await activeMediaPool()).poolId === poolId && await inDestination()) {
                            await output.pool.SetCurrentFolder(previousFolder);
                        }
                    } catch (error) {
                        console.warn('Screenflow could not restore the previous Media Pool bin:', error.message);
                    }
                }
            }
        },
    };
}

module.exports = { createTimelineBuilder };
