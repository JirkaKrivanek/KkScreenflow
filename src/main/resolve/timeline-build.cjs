const { randomUUID } = require('node:crypto');
const { displayName } = require('../../project-names.cjs');
const { loadEditor } = require('../projects/editor.cjs');
const { openAudioStore } = require('../projects/narration-audio-store.cjs');
const { recordedNarration } = require('../projects/narration-generation.cjs');
const { fingerprint } = require('../projects/narration-text.cjs');
const { ResolveError } = require('./bridge.cjs');
const { confirmResolve, timelineFailure } = require('./diagnostics.cjs');
const { outputModes } = require('../../timeline-output.cjs');
const { planTimelines, sourcePicture, sequencePicture, readSourceStarts, validateVoiceoverBounds } = require('./timeline-plan.cjs');
const { openBuildStore } = require('./timeline-assets.cjs');
const { writeTimeline } = require('./timeline-writer.cjs');

const normalized = (name) => displayName(name).toLowerCase();
const validName = (name) => name && name.length <= 200 && !/[\u0000-\u001f\u007f]/u.test(name);
const visualFields = ['background', 'intro', 'outro'];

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

async function mediaAtPaths(folder, paths) {
    const files = new Set(paths);
    const items = new Map();
    for (const item of await folder.GetClipList() ?? []) {
        const file = await item.GetClipProperty('File Path');
        if (files.has(file)) items.set(file, item);
        if (items.size === files.size) break;
    }
    return items;
}

async function voiceoverBin(pool, parent) {
    for (const child of await parent.GetSubFolderList() ?? []) {
        if (await child.GetName() === 'voiceover') return child;
    }
    const folder = await pool.AddSubFolder(parent, 'voiceover');
    if (!folder?.GetClipList) throw new ResolveError('timeline-import-failed');
    return folder;
}

async function sameFolder(current, target) {
    if (current === target) return true;
    const id = await target.GetUniqueId?.();
    return Boolean(id && await current?.GetUniqueId?.() === id);
}

async function containsMedia(folder, id) {
    for (const clip of await folder.GetClipList() ?? []) {
        if (await clip.GetMediaId() === id) return true;
    }
    return false;
}

async function importAssets(pool, folder, paths, index, staged, focusVoiceover) {
    if (!paths.length) return new Map();
    const assets = await mediaAtPaths(folder, paths);
    const pending = [];
    const misplaced = new Set();
    try {
        for (const file of paths) {
            if (assets.has(file)) continue;
            await focusVoiceover();
            const [item] = await pool.ImportMedia([file]) ?? [];
            if (!item) throw new ResolveError('timeline-import-failed');
            const id = await item.GetMediaId();
            if (!id) throw new ResolveError('timeline-import-failed');
            pending.push({ item, id, file });
            misplaced.add(id);
            assets.set(file, item);
        }
    } finally {
        if (pending.length) {
            for (const clip of await folder.GetClipList() ?? []) {
                misplaced.delete(await clip.GetMediaId());
                if (!misplaced.size) break;
            }
            for (const { item, id, file } of pending) {
                if (misplaced.has(id)) continue;
                staged.push(item);
                index.media.push({ id, path: file });
            }
        }
    }
    if (misplaced.size) throw new ResolveError('timeline-import-failed');
    return assets;
}

async function removeUnusedMedia({ project, pool }, entries, keep) {
    if (!entries.some(({ id }) => !keep.has(id))) return entries;
    // Resolve's usage count is not a reliable ownership check. Inspect current audio item references.
    for (const { timeline } of await allTimelines(project)) {
        const tracks = await timeline.GetTrackCount('audio');
        for (let track = 1; track <= tracks; track += 1) {
            for (const item of await timeline.GetItemListInTrack('audio', track) ?? []) {
                let clip;
                try {
                    clip = await item.GetMediaPoolItem();
                } catch (error) {
                    // The Workflow Integration bridge rejects the call for items with no source media.
                    if (error?.message?.includes('GetMediaPoolItem: Error response (errorStr:Item is not a media)')) continue;
                    throw error;
                }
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

async function visualTimelineIds(existing, output, poolId) {
    const sources = new Set(visualFields.map((field) => output?.[field])
        .filter((source) => source?.poolId === poolId).map(({ id }) => id));
    const dependencies = new Set();
    if (!sources.size) return dependencies;
    for (const { id, timeline } of existing) {
        const item = await timeline.GetMediaPoolItem?.();
        if (sources.has(await item?.GetMediaId?.())) dependencies.add(id);
    }
    return dependencies;
}

function createTimelineBuilder({ activeMediaPool, selectedSource, selectedMusic, selectedVisual, editorProject, ai, settings, findBin }) {
    async function readProject(id, poolId, clipId) {
        const { directory, versionId } = editorProject(id);
        const data = await loadEditor(directory, versionId);
        if (data.source?.poolId !== poolId || data.source?.id !== clipId) throw new ResolveError('source-changed');
        return { directory, versionId, data };
    }

    return {
        async getBuildHistory(projectId, poolId, clipId) {
            const { directory, data } = await readProject(projectId, poolId, clipId);
            const current = await activeMediaPool();
            if (current.poolId !== poolId) throw new ResolveError('source-changed');
            const log = openBuildStore(directory, poolId, projectId, settings).read();
            const owned = new Set(log.timelines.map(({ id }) => id));
            const existing = await allTimelines(current.project);
            const dependencies = await visualTimelineIds(existing, data.output, poolId);
            return existing.filter(({ id }) => !dependencies.has(id) && owned.has(id)).map(({ id, name }) => ({ id, name }));
        },
        async buildTimelines(poolId, clipId, baseName, request, onProgress) {
            const base = displayName(baseName);
            if (!validName(base)) throw new ResolveError('invalid-timeline-name');
            if (!outputModes.includes(request?.mode)) throw new ResolveError('invalid-timeline-mode');
            const { directory, versionId, data: storedData } = await readProject(request.projectId, poolId, clipId);
            const output = await selectedSource(poolId, clipId);
            const sourceInputs = new Map([[clipId, output]]);
            const sources = [];
            if (storedData.clipSequence) {
                for (const clip of storedData.clips) {
                    if (!sourceInputs.has(clip.id)) sourceInputs.set(clip.id, await selectedSource(clip.poolId, clip.id));
                    sources.push(sourceInputs.get(clip.id));
                }
            }
            const sequence = sources.length ? await sequencePicture(storedData, sources) : null;
            const data = sequence?.data ?? storedData;
            const visuals = {};
            for (const field of visualFields) {
                if (data.output[field]) visuals[field] = await selectedVisual(data.output[field], output, field);
            }
            const music = data.music.source ? await selectedMusic(data.music.source, output) : undefined;
            const choice = data.outputBin;
            const destination = choice?.poolId === poolId ? await findBin(await output.pool.GetRootFolder(), choice.id) : null;
            if (choice && !destination) throw new ResolveError('timeline-output-bin-unavailable');
            const store = openBuildStore(directory, poolId, request.projectId, settings);
            const index = store.read();
            const starts = !sequence && (data.events.length || data.markers.length)
                ? await readSourceStarts(output.properties) : undefined;
            const source = sequence ?? sourcePicture(data, output.properties, starts);
            const recordings = [];
            let skippedVoiceovers = 0;
            if (data.events.some(({ type }) => type === 'voiceover')) {
                const audio = await openAudioStore(directory, versionId);
                const { issues, ready } = recordedNarration(data, ai.read(), audio.items);
                validateVoiceoverBounds(ready, source);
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
                    const approval = fingerprint([request.projectId, versionId, poolId, clipId, choice?.id, base, request.mode,
                        data.languages, data.output, data.clips, data.events.filter(({ mode }) => mode === 'cut'), issues]);
                    if (request.voiceoverApproval !== approval) return { voiceoverReview: { issues, approval } };
                    skippedVoiceovers = issues.length;
                }
            }
            const plans = planTimelines(data, recordings, output.properties, base, request.mode, starts, source);
            const paths = [...new Set(recordings.map(({ path }) => path))];
            const existing = await allTimelines(output.project);
            const dependencies = await visualTimelineIds(existing, data.output, poolId);
            const owned = new Set(index.timelines.map(({ id }) => id));
            const approved = new Set(Array.isArray(request.remove) ? request.remove.filter((id) => typeof id === 'string') : []);
            const removals = new Map(existing.filter(({ id }) => !dependencies.has(id) && owned.has(id) && approved.has(id))
                .map((entry) => [entry.id, entry]));
            const names = namesFor(plans, existing, removals);
            const staged = [];
            const added = [];
            const renamed = [];
            const previous = await output.project.GetCurrentTimeline();
            // Workflow Integration can return an empty object when no timeline is selected.
            const previousId = await previous?.GetUniqueId?.();
            const previousFolder = await output.pool.GetCurrentFolder();
            const timelineFolder = destination ?? previousFolder ?? await output.pool.GetRootFolder();
            let focusedFolder;
            async function focusFolder(folder, errorCode) {
                await checkCurrent();
                if (await sameFolder(await output.pool.GetCurrentFolder(), folder)) return;
                if (!await output.pool.SetCurrentFolder(folder)) throw new ResolveError(errorCode);
                focusedFolder = folder;
            }
            const language = request.locale === 'cs' ? 'cs' : 'en';
            const label = new Intl.DisplayNames(language, { type: 'language' });
            const labels = {
                languages: Object.fromEntries(data.languages.map((code) => [code, `${label.of(code)} (${code.toUpperCase()})`])),
                ...(language === 'cs' ? { source: 'Zvuk záznamu', padding: 'Délka videa (ticho)', music: 'Podkladová hudba',
                    background: 'Pozadí', bookends: 'Zvuk úvodu a závěru', marker: 'Značka' }
                    : { source: 'Source audio', padding: 'Video length (silence)', music: 'Background music',
                        background: 'Background', bookends: 'Intro and outro audio', marker: 'Marker' }),
            };
            async function checkCurrent(timeline) {
                const active = await activeMediaPool();
                if (active.poolId !== poolId) throw new ResolveError('source-changed');
                if (timeline && await (await active.project.GetCurrentTimeline())?.GetUniqueId?.() !== await timeline.GetUniqueId()) {
                    throw new ResolveError('timeline-switched');
                }
            }
            let committed = false;
            let failureContext = 'Media Pool';
            try {
                await checkCurrent();
                const audioFolder = await voiceoverBin(output.pool, timelineFolder);
                const focusVoiceover = () => focusFolder(audioFolder, 'timeline-import-failed');
                const assets = await importAssets(output.pool, audioFolder, paths, index, staged, focusVoiceover);
                let timing;
                let silence;
                for (const [i, plan] of plans.entries()) {
                    failureContext = `[${i + 1}/${plans.length}] ${names[i]}`;
                    onProgress?.({ stage: 'building', current: i + 1, total: plans.length, name: names[i] });
                    if (!plan.video && !silence) {
                        const duration = timing.introDuration + plan.duration + timing.outroDuration;
                        const file = await store.silence(duration, plan.fps);
                        const padding = await importAssets(output.pool, audioFolder, [file], index, staged, focusVoiceover);
                        silence = padding.get(file);
                        assets.set(file, silence);
                    }
                    await focusFolder(timelineFolder, 'timeline-output-bin-failed');
                    const timeline = await confirmResolve('MediaPool.CreateEmptyTimeline',
                        () => output.pool.CreateEmptyTimeline(`Screenflow ${randomUUID()}`));
                    added.push(timeline);
                    timing = await writeTimeline(output, timeline, plan, assets, checkCurrent, labels,
                        { music, musicSettings: data.music, sourceAudio: data.sourceAudio, visuals, timing,
                            silence: plan.video ? undefined : silence });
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
                onProgress?.({ stage: 'finishing' });
                failureContext = 'Timeline finalization';
                await checkCurrent(added.at(-1));
                for (const row of removals.values()) {
                    if (names.some((name) => normalized(name) === normalized(row.name))) {
                        await confirmResolve(`Timeline.SetName · backup ${row.name}`,
                            () => row.timeline.SetName(`Screenflow backup ${randomUUID()}`));
                        renamed.push(row);
                    }
                }
                for (const [i, timeline] of added.entries()) {
                    await confirmResolve(`Timeline.SetName · ${names[i]}`, () => timeline.SetName(names[i]));
                    const id = await confirmResolve(`Timeline.GetUniqueId · ${names[i]}`, () => timeline.GetUniqueId());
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
            } catch (error) {
                throw timelineFailure(error, failureContext);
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
                if (previousFolder && focusedFolder) {
                    try {
                        const active = await activeMediaPool();
                        if (active.poolId === poolId && await sameFolder(await output.pool.GetCurrentFolder(), focusedFolder)) {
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
