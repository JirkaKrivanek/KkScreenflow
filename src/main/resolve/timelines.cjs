const { displayName } = require('../../project-names.cjs');
const { ResolveError } = require('./bridge.cjs');
const { createTimelineBuilder } = require('./timeline-build.cjs');
const { backgroundKind } = require('./timeline-background.cjs');

async function* mediaItems(folder) {
    if (!folder) return;
    yield* await folder.GetClipList() ?? [];
    for (const subfolder of await folder.GetSubFolderList() ?? []) yield* mediaItems(subfolder);
}

function isVideoFile(properties) {
    return Boolean(properties?.['File Path'] && properties['Video Codec']
        && Number.parseFloat(properties.FPS) > 0 && Number(properties.Frames) > 1);
}

function isAudioFile(properties) {
    const audio = properties?.['Audio Codec'];
    return Boolean(properties?.['File Path'] && audio && audio !== 'None'
        && (!properties['Video Codec'] || properties['Video Codec'] === 'None'));
}

async function mediaTree(folder, mode, parents = []) {
    if (!folder) return null;
    const name = await folder.GetName();
    const path = [...parents, name];
    const id = await folder.GetUniqueId?.() || `path:${JSON.stringify(path)}`;
    const clips = [];
    const binsOnly = mode === 'bins';
    const folders = [];
    for (const [index, clip] of (binsOnly ? [] : await folder.GetClipList() ?? []).entries()) {
        const properties = await clip.GetClipProperty();
        const mediaId = await clip.GetMediaId();
        if (mode === 'audio' && (!mediaId || !isAudioFile(properties))) continue;
        if (mode === 'background' && (!mediaId || !backgroundKind(properties))) continue;
        clips.push({
            id: mediaId || `item:${index}`,
            name: await clip.GetName(),
            selectable: Boolean(mediaId && (mode === 'audio' || mode === 'background' || isVideoFile(properties))),
            duration: properties?.Duration ?? '',
            resolution: properties?.Resolution ?? '',
        });
    }
    for (const child of await folder.GetSubFolderList() ?? []) {
        const bin = await mediaTree(child, mode, path);
        if (bin) folders.push(bin);
    }
    return binsOnly || folders.length || clips.length ? { id, name, path, folders, clips } : null;
}

async function findBin(folder, id, parents = []) {
    if (!folder) return null;
    const path = [...parents, await folder.GetName()];
    if ((await folder.GetUniqueId?.() || `path:${JSON.stringify(path)}`) === id) return folder;
    for (const child of await folder.GetSubFolderList() ?? []) {
        const match = await findBin(child, id, path);
        if (match) return match;
    }
    return null;
}

async function nextTimelineName(project, base) {
    const used = new Set();
    const count = await project.GetTimelineCount();
    for (let index = 1; index <= count; index += 1) {
        const timeline = await project.GetTimelineByIndex(index);
        if (timeline) used.add(displayName(await timeline.GetName()).toLowerCase());
    }
    let name = base;
    for (let number = 2; used.has(name.toLowerCase()); number += 1) name = `${base} (${number})`;
    return name;
}

function createResolveTimelines(getResolve, editorProject, ai, settings) {
    let writing = false;

    async function activeMediaPool() {
        const resolve = await getResolve();
        const manager = await resolve.GetProjectManager();
        const project = await manager?.GetCurrentProject();
        if (!project) throw new ResolveError('no-resolve-project');
        const pool = await project.GetMediaPool();
        const poolId = await pool?.GetUniqueId();
        if (!poolId) throw new ResolveError('resolve-unavailable');
        return { project, pool, poolId };
    }

    async function selectedSource(poolId, clipId) {
        if (typeof poolId !== 'string' || typeof clipId !== 'string' || !poolId || !clipId) {
            throw new ResolveError('source-changed');
        }
        const current = await activeMediaPool();
        if (current.poolId !== poolId) throw new ResolveError('source-changed');
        for await (const clip of mediaItems(await current.pool.GetRootFolder())) {
            if (await clip.GetMediaId() !== clipId) continue;
            const properties = await clip.GetClipProperty();
            if (isVideoFile(properties)) return { ...current, clip, properties };
        }
        throw new ResolveError('source-changed');
    }

    async function selectedMusic(source, current) {
        if (source.poolId === current.poolId) {
            for await (const item of mediaItems(await current.pool.GetRootFolder())) {
                if (await item.GetMediaId() !== source.id) continue;
                if (isAudioFile(await item.GetClipProperty())) return item;
                break;
            }
        }
        throw new ResolveError('timeline-music-unavailable');
    }

    async function selectedVisual(source, current, field) {
        if (source.poolId === current.poolId) {
            for await (const item of mediaItems(await current.pool.GetRootFolder())) {
                if (await item.GetMediaId() !== source.id) continue;
                const properties = await item.GetClipProperty();
                const kind = backgroundKind(properties);
                if (kind) {
                    const channels = Number(properties['Audio Ch'] ?? properties['Audio Channels']);
                    const hasAudio = Number.isFinite(channels) ? channels > 0
                        : Boolean(properties['Audio Codec'] && properties['Audio Codec'] !== 'None');
                    return { item, kind, hasAudio };
                }
                break;
            }
        }
        throw new ResolveError(`timeline-${field}-unavailable`);
    }

    const builder = createTimelineBuilder({ activeMediaPool, selectedSource, selectedMusic, selectedVisual, editorProject, ai, settings, findBin });
    return {
        getBuildHistory: builder.getBuildHistory,
        async sourceProperties(poolId, clipId) {
            return (await selectedSource(poolId, clipId)).properties;
        },
        async readSourceTree(mode = 'video') {
            const { pool, poolId, project } = await activeMediaPool();
            const filter = typeof mode === 'boolean' ? (mode ? 'bins' : 'video') : mode;
            return { poolId, projectName: await project.GetName(), root: await mediaTree(await pool.GetRootFolder(), filter) };
        },
        async createTimeline(poolId, clipId, baseName, request, onProgress) {
            const base = displayName(baseName);
            if (!base || base.length > 200 || /[\u0000-\u001f\u007f]/u.test(base)) {
                throw new ResolveError('invalid-timeline-name');
            }
            if (writing) throw new ResolveError('resolve-busy');
            writing = true;
            try {
                if (request) return await builder.buildTimelines(poolId, clipId, base, request, onProgress);
                const current = await selectedSource(poolId, clipId);
                const name = await nextTimelineName(current.project, base);
                if ((await activeMediaPool()).poolId !== poolId) throw new ResolveError('source-changed');
                // This is the whole-clip call used by Blackmagic's current Electron sample.
                const timeline = await current.pool.CreateTimelineFromClips(name, [current.clip]);
                if (!timeline) throw new ResolveError('timeline-create-failed');
                return { name };
            } finally {
                writing = false;
            }
        },
    };
}

module.exports = { createResolveTimelines };
