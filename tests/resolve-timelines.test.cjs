const assert = require('node:assert/strict');
const test = require('node:test');
const { createResolveTimelines } = require('../src/main/resolve/timelines.cjs');

function media(id, name, properties) {
    return {
        GetMediaId: async () => id,
        GetName: async () => name,
        GetClipProperty: async () => properties,
    };
}

function bin(name, clips, children = []) {
    return {
        GetUniqueId: async () => `bin-${name}`,
        GetName: async () => name,
        GetClipList: async () => clips,
        GetSubFolderList: async () => children,
    };
}

function fixture() {
    const video = { 'File Path': '/source.mov', 'Video Codec': 'H.264', FPS: '30', Frames: '140', Duration: '00:00:04:20' };
    const rootClip = media('root-clip', 'Capture.mov', video);
    const nestedClip = media('nested-clip', 'Capture.mov', video);
    const still = media('still', 'Still.png', { ...video, Frames: '1', Type: 'Still' });
    const audio = media('audio', 'Audio.wav', { ...video, 'Video Codec': '' });
    const timeline = media('timeline', 'Nested', { Type: 'Timeline' });
    const compound = media('compound', 'Group', { Type: 'Compound' });
    const nested = [nestedClip];
    const folders = bin('Master', [rootClip, still, audio, timeline, compound], [bin('Empty', []), bin('Project', [], [bin('Recordings', nested)])]);
    const names = ['Capture', 'Capture (2)'];
    const created = [];
    let activePool = 'working-pool';
    const pool = {
        GetUniqueId: async () => activePool,
        GetRootFolder: async () => folders,
        CreateTimelineFromClips: async (name, clips) => {
            created.push({ name, clips });
            names.push(name);
            return {};
        },
    };
    const project = {
        GetName: async () => 'Open Resolve project',
        GetMediaPool: async () => pool,
        GetTimelineCount: async () => names.length,
        GetTimelineByIndex: async (index) => ({ GetName: async () => names[index - 1] }),
    };
    const resolve = { GetProjectManager: async () => ({ GetCurrentProject: async () => project }) };
    return {
        adapter: createResolveTimelines(async () => resolve),
        nestedClip, nested, created,
        switchProject: () => { activePool = 'different-pool'; },
    };
}

test('lists nested video files and creates a new timeline with only the selected item', async () => {
    const { adapter, nestedClip, created } = fixture();
    const { poolId, root } = await adapter.readSourceTree();
    assert.deepEqual(root.clips.map(({ id, selectable }) => [id, selectable]), [
        ['root-clip', true], ['still', false], ['audio', false], ['timeline', false], ['compound', false],
    ]);
    assert.deepEqual(root.folders.map(({ id }) => id), ['bin-Project']);
    assert.equal(root.folders[0].folders[0].clips[0].id, 'nested-clip');

    assert.deepEqual(await adapter.createTimeline(poolId, 'nested-clip', 'capture'), { name: 'capture (3)' });
    assert.deepEqual(await adapter.createTimeline(poolId, 'nested-clip', 'capture'), { name: 'capture (4)' });
    assert.deepEqual(created.map(({ clips }) => clips), [[nestedClip], [nestedClip]]);
});

test('the background picker accepts pictures, videos, timelines and compounds while omitting audio', async () => {
    const { adapter } = fixture();
    const { root } = await adapter.readSourceTree('background');
    assert.deepEqual(root.clips.map(({ id, selectable }) => [id, selectable]), [
        ['root-clip', true], ['still', true], ['timeline', true], ['compound', true],
    ]);
});

test('rejects a stale clip and a switched Resolve project before creating a timeline', async () => {
    const { adapter, nested, switchProject, created } = fixture();
    const { poolId } = await adapter.readSourceTree();
    nested.pop();
    await assert.rejects(adapter.createTimeline(poolId, 'nested-clip', 'New'), { code: 'source-changed' });
    switchProject();
    await assert.rejects(adapter.createTimeline(poolId, 'root-clip', 'New'), { code: 'source-changed' });
    assert.deepEqual(created, []);
});
