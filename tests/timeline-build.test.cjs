const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { fileURLToPath } = require('node:url');
const { randomUUID } = require('node:crypto');
const { test } = require('node:test');
const { createProject } = require('../src/main/projects/projects.cjs');
const { createSettings } = require('../src/main/settings.cjs');
const { editProject, readEditor } = require('../src/main/projects/edit-history.cjs');
const { openAudioStore } = require('../src/main/projects/narration-audio-store.cjs');
const { fingerprint, sourceFingerprint } = require('../src/main/projects/narration-text.cjs');
const { pcmToWav, wavDuration } = require('../src/main/ai/wav-audio.cjs');
const { createResolveTimelines } = require('../src/main/resolve/timelines.cjs');
const { planTimelines } = require('../src/main/resolve/timeline-plan.cjs');
const { effectSettings } = require('../src/main/resolve/timeline-effects.cjs');
const { normalizeDeviceFrame } = require('../src/device-frame.cjs');
const { normalizeProjectOutput } = require('../src/project-output.cjs');
const { normalizeProjectMusic } = require('../src/project-music.cjs');
const { normalizeDucking } = require('../src/project-ducking.cjs');

const video = { 'File Path': '/capture.mov', 'Video Codec': 'H.264', FPS: '30', Frames: '120', Resolution: '1920x1080', 'Audio Ch': '2' };
const source = { poolId: 'pool', id: 'source', name: 'Capture' };
const template = { id: randomUUID(), name: 'Teaching', body: 'Speak clearly.' };
const modelId = 'gemini-3.8-flash-tts';
const voiceId = 'Kore';
const marker = { id: randomUUID(), frame: 75, note: 'Explanation', highlighted: true };
const event = { id: randomUUID(), type: 'voiceover', frame: 90, text: 'Ready.', instructionId: template.id,
    voice: { modelId, voiceId }, translations: { cs: { text: 'Hotovo.', source: sourceFingerprint('en', 'Ready.') } } };

function fakeResolve() {
    const timelines = [];
    const media = [];
    const deletedMedia = [];
    const destinations = new Map();
    let selected;
    let fail = false;
    let rejectedFreezePosition;
    let forceTimelineInRoot = false;
    let importCount = 0;
    function makeMedia(id, properties, seconds) {
        return {
            id, seconds,
            GetMediaId: async () => id,
            GetName: async () => id,
            GetClipProperty: async (key) => key ? properties[key] : properties,
        };
    }
    media.push(makeMedia(source.id, video));
    function makeFolder(id, name, parent) {
        const children = [];
        const folder = {
            children,
            GetUniqueId: async () => id,
            GetName: async () => name,
            GetClipList: async () => media.filter((clip) => destinations.get(clip) === (parent ? folder : undefined)),
            GetSubFolderList: async () => children,
        };
        parent?.children.push(folder);
        return folder;
    }
    const root = makeFolder('root', 'Master');
    const destination = makeFolder('output', 'Generated', root);
    let activeFolder = root;
    function createTimeline(name) {
        const id = randomUUID();
        const mediaItem = { ...makeMedia(`timeline:${id}`, { Type: 'Timeline', 'Audio Ch': '2' }), durationFrames: 40 };
        media.push(mediaItem);
        if (activeFolder !== root && !forceTimelineInRoot) destinations.set(mediaItem, activeFolder);
        const tracks = { video: ['V1'], audio: ['A1'] };
        const settings = { timelineFrameRate: '24', timelineResolutionWidth: '1280', timelineResolutionHeight: '720',
            timelineOutputResolutionWidth: '1280', timelineOutputResolutionHeight: '720' };
        const items = [];
        const markers = [];
        const timeline = {
            items, tracks, markers, id, mediaItem,
            GetMediaPoolItem: async () => mediaItem,
            GetName: async () => name,
            GetUniqueId: async () => id,
            SetName: async (next) => { name = next; return true; },
            GetSetting: async (key) => settings[key],
            SetSettings: async (next) => {
                Object.assign(settings, next);
                if (next.timelineOutputResMatchTimelineRes === '1') {
                    settings.timelineOutputResolutionWidth = settings.timelineResolutionWidth;
                    settings.timelineOutputResolutionHeight = settings.timelineResolutionHeight;
                }
                return true;
            },
            GetStartFrame: async () => 108000,
            GetEndFrame: async () => Math.max(108000, ...items.map(({ end }) => end)),
            GetTrackCount: async (type) => tracks[type].length,
            AddTrack: async (type) => Boolean(tracks[type].push('')),
            DeleteTrack: async (type, index) => {
                if (tracks[type].length === 1) throw new Error("Can't delete the last track");
                return Boolean(tracks[type].splice(index - 1, 1).length);
            },
            SetTrackName: async (type, index, label) => { tracks[type][index - 1] = label; return true; },
            GetItemListInTrack: async (type, index) => items.filter((item) => item.mediaType === (type === 'audio' ? 2 : 1) && item.trackIndex === index),
            AddMarker: async (...data) => !markers.some(([frame]) => frame === data[0]) && Boolean(markers.push(data)),
        };
        timelines.push(timeline);
        selected = timeline;
        return timeline;
    }
    const pool = {
        GetUniqueId: async () => 'pool',
        GetRootFolder: async () => root,
        GetCurrentFolder: async () => activeFolder,
        SetCurrentFolder: async (folder) => { activeFolder = folder; return true; },
        AddSubFolder: async (parent, name) => makeFolder(randomUUID(), name, parent),
        CreateEmptyTimeline: async (name) => createTimeline(name),
        ImportTimelineFromFile: async (file, { timelineName }) => {
            const xml = await fs.readFile(file, 'utf8');
            const source = fileURLToPath(xml.match(/src="([^"]+)"/u)[1].replaceAll('&amp;', '&'));
            const guide = makeMedia(randomUUID(), { 'File Path': source });
            media.push(guide);
            const timeline = createTimeline(timelineName);
            timeline.items.push({
                trackIndex: 1, mediaType: 2, GetMediaPoolItem: async () => guide,
                CopyAttributes: async ([target], options) => {
                    if (options.audioVolume !== true || options.keyframeTiming !== 0) return false;
                    target.volumeKeyframes = [...xml.matchAll(/<keyframe time="(\d+)\/30000s" value="([^"]+)dB"/gu)]
                        .map(([, time, volume]) => [Number(time) / 1000, Number(volume)]);
                    return true;
                },
            });
            return timeline;
        },
        DeleteTimelines: async (targets) => {
            for (const target of targets) {
                timelines.splice(timelines.indexOf(target), 1);
                media.splice(media.indexOf(target.mediaItem), 1);
                destinations.delete(target.mediaItem);
            }
            return true;
        },
        MoveClips: async (clips, folder) => { for (const clip of clips) destinations.set(clip, folder); return true; },
        ImportMedia: async ([file]) => {
            importCount += 1;
            const item = makeMedia(randomUUID(), { 'File Path': file, Usage: 0 }, wavDuration(await fs.readFile(file)));
            media.push(item);
            if (activeFolder !== root) destinations.set(item, activeFolder);
            return [item];
        },
        DeleteClips: async (targets) => {
            for (const target of targets) {
                deletedMedia.push(target.id);
                media.splice(media.indexOf(target), 1);
                destinations.delete(target);
            }
            return true;
        },
        AppendToTimeline: async ([info]) => {
            if (fail) return [];
            const length = info.endFrame === undefined
                ? (info.mediaPoolItem.durationFrames ?? Math.ceil(info.mediaPoolItem.seconds * 30))
                : info.endFrame - info.startFrame;
            const row = { ...info, end: info.recordFrame + length,
                GetStart: async () => row.recordFrame, GetEnd: async () => row.end,
                GetMediaPoolItem: async () => info.mediaPoolItem,
                SetSpeed: async ({ Percentage }) => {
                    if (Percentage === 0 && row.recordFrame === rejectedFreezePosition) {
                        throw new Error('Resolve refused a freeze at this position');
                    }
                    row.speed = Percentage;
                    return true;
                },
                SetPosition: async ({ startFrame }) => {
                    row.end += startFrame - row.recordFrame;
                    row.recordFrame = startFrame;
                    return true;
                },
                SetEnd: async (end) => { row.end = end; return true; },
                SetProperty: async (key, value) => { row[key] = value; return true; },
                SetProperties: async (properties) => { Object.assign(row, properties); return true; },
                SetFades: async (fades) => { row.fades = fades; return true; },
                GetFades: async () => row.fades,
                ImportFusionComp: async (file) => { row.fusion = await fs.readFile(file, 'utf8'); return {}; },
            };
            selected.items.push(row);
            return [row];
        },
    };
    const project = {
        GetName: async () => 'Demo in Resolve',
        GetMediaPool: async () => pool,
        GetTimelineCount: async () => timelines.length,
        GetTimelineByIndex: async (i) => timelines[i - 1],
        GetCurrentTimeline: async () => selected ?? {},
        SetCurrentTimeline: async (timeline) => { selected = timeline; return true; },
    };
    return {
        timelines, media, deletedMedia, createTimeline, pool, root, destination, get importCount() { return importCount; },
        addMedia: (id, properties, durationFrames) => media.push({ ...makeMedia(id, properties), durationFrames }),
        fail: () => { fail = true; },
        refuseFreezeAt: (frame) => { rejectedFreezePosition = frame; },
        disregardTimelineDestination: () => { forceTimelineInRoot = true; },
        resolve: { GetProjectManager: async () => ({ GetCurrentProject: async () => project }) },
    };
}

async function setup(t) {
    const parent = await fs.mkdtemp(join(tmpdir(), 'screenflow-timeline-'));
    t.after(() => fs.rm(parent, { recursive: true, force: true }));
    const project = await createProject(parent, 'Example', 'First');
    const location = { directory: project.directory, versionId: 'v1' };
    const commit = (kind, change) => editProject(location.directory, project.id, location.versionId, 'commit', { kind, ...change });
    await commit('source', { expected: null, source });
    await commit('voices', { expected: [], voices: [{ modelId, voiceId, label: voiceId, modelLabel: 'Gemini Flash' }] });
    await commit('events', { changes: [{ id: event.id, expected: null, event }] });
    await commit('markers', { expected: [], markers: [marker] });
    const store = await openAudioStore(location.directory, location.versionId);
    async function record(language, fill = language === 'cs' ? 1 : 0, seconds = 1) {
        const text = language === 'en' ? event.text : event.translations.cs.text;
        const samples = Buffer.alloc(48000 * seconds, fill);
        const signature = fingerprint({ text, language, modelId, voice: voiceId, instructions: template.body });
        await store.replace({ id: event.id, language, signature }, { bytes: pcmToWav([samples], samples.length) }, new AbortController().signal);
    }
    await record('en');
    await record('cs');
    const mock = fakeResolve();
    const adapter = createResolveTimelines(async () => mock.resolve, (id) => {
        assert.equal(id, project.id);
        return location;
    }, { read: () => ({ voiceInstructions: [template] }) }, createSettings(join(parent, 'settings')));
    const build = (mode, remove = [], name = 'Demo', onProgress) => adapter.createTimeline(source.poolId, source.id, name,
        { projectId: project.id, mode, remove, locale: 'cs' }, onProgress);
    return { mock, build, record, project, commit, adapter };
}

test('three output modes share timing where needed, import WAVs once and use real language names', async (t) => {
    const { mock, build } = await setup(t);
    const progress = [];
    assert.deepEqual((await build('separate', [], 'Demo', (update) => progress.push(update))).names, ['Demo – EN', 'Demo – CS']);
    assert.deepEqual(progress, [
        { stage: 'building', current: 1, total: 2, name: 'Demo – EN' },
        { stage: 'building', current: 2, total: 2, name: 'Demo – CS' },
        { stage: 'finishing' },
    ]);
    assert.deepEqual((await build('multitrack')).names, ['Demo']);
    assert.equal(mock.importCount, 2);
    const combined = mock.timelines.at(-1);
    assert.deepEqual(combined.tracks.audio, ['Zvuk záznamu', 'angličtina (EN)', 'čeština (CS)']);
    assert.deepEqual(combined.markers[0].slice(0, 4), [75, 'Yellow', 'Explanation', 'Explanation']);
    assert.deepEqual(combined.items.filter(({ trackIndex }) => trackIndex > 1).map(({ recordFrame }) => recordFrame), [108090, 108090]);
    assert.deepEqual((await build('audio-only', [], 'Publish')).names, ['Publish', 'Publish – CS – Audio']);
    const [main, alternate] = mock.timelines.slice(-2);
    assert.ok(main.items.some(({ mediaType }) => mediaType === 1));
    assert.ok(alternate.items.every(({ mediaType }) => mediaType === 2));
    assert.equal(await main.GetEndFrame(), await alternate.GetEndFrame());
    assert.equal(mock.importCount, 3);
    const bins = await mock.root.GetSubFolderList();
    assert.deepEqual(await Promise.all(bins.map((folder) => folder.GetName())), ['Generated', 'voiceover']);
    const wavs = await bins[1].GetClipList();
    assert.equal(wavs.length, 3);
    const referenced = mock.timelines.flatMap(({ items }) => items.map(({ mediaPoolItem }) => mediaPoolItem))
        .filter((item) => item.id !== source.id);
    assert.deepEqual(new Set(referenced), new Set(wavs));
    assert.ok(wavs.every((item) => !item.id.startsWith('timeline:')));
    assert.equal(await mock.pool.GetCurrentFolder(), mock.root);
});

test('builds ordered clips and continues click effects and narration across their seam', async (t) => {
    const { mock, build, commit, record } = await setup(t);
    mock.addMedia('next', { ...video, FPS: '24', Frames: '48', Resolution: '1280x720', 'Audio Ch': '0' });
    const first = { ...source, clipKey: 'original' };
    const second = { ...source, id: 'next', name: 'Next', clipKey: randomUUID() };
    await commit('clips', { expected: [first], clips: [first, second] });
    const click = { id: randomUUID(), type: 'click', variant: 'single', frame: 115, point: { x: 500, y: 400 } };
    await commit('events', { changes: [
        { id: click.id, expected: null, event: click },
        { id: event.id, expected: event, event: { ...event, frame: 110 } },
    ] });
    await build('multitrack');
    const [timeline] = mock.timelines;
    const clips = timeline.items.filter(({ mediaType }) => mediaType === 1);
    assert.deepEqual(clips.map(({ mediaPoolItem, recordFrame, end }) => [mediaPoolItem.id, recordFrame, end]),
        [[source.id, 108000, 108120], ['next', 108120, 108180]]);
    assert.match(clips[1].fusion, /CarryClickEvent1/);
    const narration = timeline.items.filter(({ mediaPoolItem }) => mediaPoolItem.seconds === 1);
    assert.equal(narration.length, 2);
    assert.ok(narration.every(({ recordFrame, end }) => recordFrame === 108110 && end === 108140));

    await record('cs', 1, 3);
    await assert.rejects(build('multitrack'), { code: 'timeline-voiceover-overflow' });
    assert.equal(mock.timelines.length, 1);
});

test('recording audio and background music use independent ducking per output language', async (t) => {
    const { mock, build, commit, record } = await setup(t);
    await record('cs', 1, 1.5);
    await commit('events', { changes: [{ id: event.id, expected: event, event: { ...event, frame: 30 } }] });
    const defaults = normalizeDucking();
    const settings = { ...defaults, ducking: true, normalVolume: -8, duckedVolume: -23,
        attack: 0.2, release: 0.3, startOffset: -0.5, endOffset: 0.1 };
    await commit('source-audio', { expected: defaults, sourceAudio: settings });
    await build('separate');
    const sourceAudio = ({ items }) => items.find(({ mediaType, mediaPoolItem }) => mediaType === 2 && mediaPoolItem.id === source.id);
    const english = [[0, -8], [15, -8], [21, -23], [63, -23], [72, -8], [119, -8]];
    const czech = [[0, -8], [15, -8], [21, -23], [78, -23], [87, -8], [119, -8]];
    assert.deepEqual(mock.timelines.map((timeline) => sourceAudio(timeline).volumeKeyframes), [english, czech]);

    mock.addMedia('music', { Type: 'Audio', 'File Path': '/music.wav', 'Audio Codec': 'PCM' }, 120);
    const withMusic = normalizeProjectMusic({
        source: { poolId: 'pool', id: 'music', name: 'Song', duration: '' },
        ducking: true, normalVolume: -14, duckedVolume: -31,
        attack: 0.1, release: 0.4, startOffset: -0.3, endOffset: 0.2,
    });
    await commit('music', { expected: normalizeProjectMusic(), music: withMusic });
    await build('multitrack');
    const shared = mock.timelines.at(-1);
    assert.deepEqual(sourceAudio(shared).volumeKeyframes, czech);
    assert.deepEqual(shared.items.find(({ mediaPoolItem }) => mediaPoolItem.id === 'music').volumeKeyframes,
        [[0, -14], [21, -14], [24, -31], [81, -31], [93, -14], [119, -14]]);
    assert.equal(mock.timelines.length, 3);
    const mediaPaths = await Promise.all(mock.media.map((item) => item.GetClipProperty('File Path')));
    assert.ok(mediaPaths.every((file) => !file?.includes('screenflow-volume-')));

    await commit('source-audio', { expected: settings, sourceAudio: { ...settings, ducking: false } });
    await build('multitrack');
    const sourceWithoutDucking = sourceAudio(mock.timelines.at(-1));
    assert.equal(sourceWithoutDucking.volumeKeyframes, undefined);
    assert.equal(sourceWithoutDucking.AudioVolume, -8);
});

test('short background music fills the selected range with fades and continuous voiceover ducking', async (t) => {
    const { mock, build, commit, project } = await setup(t);
    mock.addMedia('music', { Type: 'Audio', 'File Path': '/music.wav', 'Audio Codec': 'PCM' }, 72);
    mock.addMedia('intro', { ...video, 'Audio Ch': '0' }, 18);
    mock.addMedia('outro', { ...video, 'Audio Ch': '0' }, 24);
    const select = (id) => ({ id, poolId: source.poolId, name: id });
    const outputDefaults = normalizeProjectOutput();
    const output = { ...outputDefaults, intro: select('intro'), outro: select('outro'),
        musicOverIntro: true, musicOverOutro: true };
    await commit('output', { expected: outputDefaults, output });
    await commit('events', { changes: [{ id: event.id, expected: event, event: { ...event, frame: 30 } }] });
    const once = normalizeProjectMusic({ source: select('music'), ducking: true,
        startOffset: 0, endOffset: 0, attack: 0.1, release: 0.2 });
    await commit('music', { expected: normalizeProjectMusic(), music: once });
    const songClips = () => mock.timelines.at(-1).items.filter(({ mediaPoolItem }) => mediaPoolItem.id === 'music');
    const span = ({ recordFrame, end }) => [recordFrame - 108000, end - 108000];

    await build('multitrack');
    assert.deepEqual(songClips().map(span), [[0, 72]]);
    assert.equal(songClips()[0].fades, undefined);

    const repeated = { ...once, repeat: true };
    await commit('music', { expected: once, music: repeated });
    assert.deepEqual((await readEditor(project.directory, project.id, 'v1')).music, repeated);
    await build('multitrack');
    const clips = songClips();
    assert.deepEqual(clips.map(span), [[0, 72], [72, 144], [144, 162]]);
    assert.ok(clips.every(({ trackIndex }) => trackIndex === clips[0].trackIndex));
    assert.deepEqual(clips.map(({ fades }) => fades), [
        { FadeIn: 0, FadeOut: 30 }, { FadeIn: 30, FadeOut: 30 }, { FadeIn: 9, FadeOut: 9 },
    ]);
    assert.deepEqual(clips[0].volumeKeyframes, [[0, -18], [48, -18], [51, -30], [71, -30]]);
    assert.deepEqual(clips[1].volumeKeyframes, [[0, -30], [6, -30], [12, -18], [71, -18]]);
    assert.equal(clips[2].AudioVolume, -18);

    await commit('output', { expected: output, output: { ...output, musicOverIntro: false } });
    await build('multitrack');
    assert.deepEqual(songClips().map(span), [[18, 90], [90, 162]]);
    assert.deepEqual(songClips().map(({ fades }) => fades), [
        { FadeIn: 0, FadeOut: 30 }, { FadeIn: 30, FadeOut: 0 },
    ]);
});

test('legacy shared ducking carries over and source audio edits are independently undoable', async (t) => {
    const { project, commit } = await setup(t);
    const location = [project.directory, project.id, 'v1'];
    const file = join(project.directory, 'v1', 'version.json');
    const version = JSON.parse(await fs.readFile(file, 'utf8'));
    const music = normalizeProjectMusic({ ducking: true, normalVolume: -7, duckedVolume: -33 });
    version.data.settings.music = music;
    await fs.writeFile(file, JSON.stringify(version));
    const inherited = { ...normalizeDucking(music), normalVolume: 0 };
    assert.deepEqual((await readEditor(...location)).sourceAudio, inherited);

    const updatedMusic = { ...music, ducking: false };
    const musicEdit = await commit('music', { expected: music, music: updatedMusic });
    assert.deepEqual(musicEdit.sourceAudio, inherited);
    const next = { ...inherited, duckedVolume: -40 };
    const edited = await commit('source-audio', { expected: inherited, sourceAudio: next });
    assert.deepEqual(edited.music, updatedMusic);
    await assert.rejects(commit('source-audio', { expected: inherited, sourceAudio: next }), { code: 'project-source-audio-conflict' });
    await assert.rejects(commit('source-audio', { expected: next, sourceAudio: { ...next, attack: -1 } }),
        { code: 'invalid-project-source-audio' });
    assert.deepEqual((await editProject(...location, 'undo')).sourceAudio, inherited);
    const redone = await editProject(...location, 'redo');
    assert.deepEqual(redone.sourceAudio, next);
    assert.deepEqual(redone.music, updatedMusic);
});

test('a saved frame covers every video segment including an explicit freeze without affecting audio or timing', async (t) => {
    const { mock, build, commit } = await setup(t);
    const freeze = { id: randomUUID(), type: 'freeze', frame: 119, durationMs: 200 };
    await commit('events', { changes: [{ id: freeze.id, expected: null, event: freeze }] });
    await build('multitrack');
    const original = mock.timelines[0];
    assert.ok(original.items.every(item => !item.fusion));
    const frame = normalizeDeviceFrame({ enabled: true, bezelColor: '#FF0000', outerLineWidth: 0 });
    await commit('device-frame', { expected: normalizeDeviceFrame(), frame });
    for (const mode of ['separate', 'multitrack', 'audio-only']) await build(mode);
    for (const timeline of mock.timelines.slice(1)) {
        assert.equal(await timeline.GetEndFrame(), await original.GetEndFrame());
        const videoItems = timeline.items.filter(item => item.mediaType === 1);
        assert.equal(await timeline.GetSetting('timelineResolutionWidth'), videoItems.length ? '1920' : '1280');
        assert.equal(await timeline.GetSetting('timelineResolutionHeight'), videoItems.length ? '1080' : '720');
        assert.equal(await timeline.GetSetting('timelineOutputResolutionWidth'), videoItems.length ? '1920' : '1280');
        assert.equal(await timeline.GetSetting('timelineOutputResolutionHeight'), videoItems.length ? '1080' : '720');
        assert.deepEqual(videoItems.map(item => item.end), timeline === mock.timelines.at(-1) ? [] : [108119, 108125, 108126]);
        for (const item of videoItems) {
            assert.match(item.fusion, /Bezel = Background[^\n]*TopLeftRed = Input \{ Value = 1 \}/u);
            assert.match(item.fusion, /Bezel = Background[^\n]*Depth = Input \{ Value = 4 \}/u);
            assert.match(item.fusion, /Canvas = Background[^\n]*Depth = Input \{ Value = 4 \}/u);
            assert.match(item.fusion, /MediaOut1 = MediaOut[^\n]*SourceOp = "Device"/u);
            assert.doesNotMatch(item.fusion, /OuterLine|InnerLine|Zoom|Click/u);
        }
        assert.ok(timeline.items.filter(item => item.mediaType === 2).every(item => !item.fusion));
    }
});

test('a freeze refused at its record frame is created off the edit and moved back intact', async (t) => {
    const { mock, build, commit } = await setup(t);
    const freeze = { id: randomUUID(), type: 'freeze', frame: 30, durationMs: 200 };
    await commit('events', { changes: [{ id: freeze.id, expected: null, event: freeze }] });
    mock.refuseFreezeAt(108030);

    await build('multitrack');
    const timeline = mock.timelines[0];
    const items = await timeline.GetItemListInTrack('video', 1);
    assert.deepEqual(items.map(({ recordFrame, end }) => [recordFrame, end]),
        [[108000, 108030], [108030, 108036], [108036, 108126]]);
    assert.equal(items[1].speed, 0);
    assert.equal(items[1].startFrame, 30);
    assert.equal(await timeline.GetEndFrame(), 108126);
});

test('replacement only removes owned approved timelines and retires only their unreferenced WAVs', async (t) => {
    const { mock, build, record, project, adapter } = await setup(t);
    const manual = mock.createTimeline('Manual');
    await build('multitrack');
    const previous = mock.timelines.at(-1);
    const recordings = mock.media.filter(({ seconds }) => Number.isFinite(seconds));
    assert.deepEqual(await adapter.getBuildHistory(project.id, source.poolId, source.id), [{ id: previous.id, name: 'Demo' }]);
    // Another timeline reuses the English asset. It must survive when the Czech asset is superseded.
    manual.items.push({ mediaType: 2, trackIndex: 1, GetMediaPoolItem: async () => {
        throw new Error('GetMediaPoolItem: Error response (errorStr:Item is not a media) (errorCode:6)');
    } });
    manual.items.push({ mediaType: 2, trackIndex: 1, GetMediaPoolItem: async () => recordings[0] });
    await record('en', 7);
    await record('cs', 8);
    assert.equal((await build('multitrack', [previous.id, manual.id])).cleanupWarning, false);
    assert.deepEqual(await Promise.all(mock.timelines.map((timeline) => timeline.GetName())), ['Manual', 'Demo']);
    assert.deepEqual(mock.deletedMedia, [recordings[1].id]);
    assert.equal(await fs.stat(await recordings[1].GetClipProperty('File Path')).then((info) => info.isFile()), true);
});

test('output settings build a square video and loop a selected timeline under the recording without deleting it', async (t) => {
    const { mock, build, commit, adapter, project } = await setup(t);
    await build('multitrack');
    const background = mock.timelines[0];
    const defaults = normalizeProjectOutput();
    const output = { format: '1080p', orientation: 'square', background: { id: background.mediaItem.id, poolId: source.poolId, name: 'Demo' } };
    await assert.rejects(commit('output', { expected: defaults, output: { ...output, orientation: 'invalid' } }),
        { code: 'invalid-project-output' });
    assert.deepEqual((await commit('output', { expected: defaults, output })).output, { ...defaults, ...output });
    assert.deepEqual(await adapter.getBuildHistory(project.id, source.poolId, source.id), []);
    await build('audio-only', [background.id]);
    assert.equal(mock.timelines[0], background);
    const [main, audio] = mock.timelines.slice(1);
    assert.equal(await main.GetSetting('timelineResolutionWidth'), '1080');
    assert.equal(await main.GetSetting('timelineOutputResolutionHeight'), '1080');
    assert.deepEqual(main.tracks.video, ['Pozadí', '']);
    const layers = main.items.filter(({ mediaType }) => mediaType === 1);
    const backgrounds = layers.filter(({ trackIndex }) => trackIndex === 1);
    assert.deepEqual(backgrounds.map(({ recordFrame, end }) => [recordFrame - 108000, end - 108000]),
        [[0, 40], [40, 80], [80, 120]]);
    assert.ok(backgrounds.every(item => item.mediaPoolItem === background.mediaItem && item.Scaling === 3));
    const recordings = layers.filter(({ trackIndex }) => trackIndex === 2);
    assert.equal(recordings.length, 1);
    assert.ok(recordings.every(({ fusion }) => /OutputCanvas = Background[^\n]*Depth = Input \{ Value = 4 \}/u.test(fusion)));
    assert.deepEqual(audio.tracks.video, ['V1']);
    assert.ok(audio.items.every(({ mediaType }) => mediaType === 2));
});

test('intro and outro keep picture, sound, markers and audio-only versions aligned and protect a nested timeline', async (t) => {
    const { mock, build, commit, project, adapter } = await setup(t);
    await build('multitrack');
    const introTimeline = mock.timelines[0];
    mock.addMedia('ending', { Type: 'Compound', 'Audio Ch': '2' }, 24);
    mock.addMedia('still', { Type: 'Still' }, 60);
    mock.addMedia('music', { Type: 'Audio', 'File Path': '/music.wav', 'Audio Codec': 'PCM' }, 300);
    const selected = (id) => ({ id, poolId: source.poolId, name: id });
    const defaults = normalizeProjectOutput();
    const output = { ...defaults, intro: selected(introTimeline.mediaItem.id), outro: selected('ending') };
    const clips = (await adapter.readSourceTree('background')).root.clips;
    assert.ok([source.id, output.intro.id, output.outro.id, 'still'].every((id) => clips.some((clip) => clip.id === id)));
    assert.equal(clips.some(({ id }) => id === 'music'), false);
    await assert.rejects(commit('output', { expected: defaults, output: { ...output, musicOverIntro: 1 } }),
        { code: 'invalid-project-output' });
    await commit('output', { expected: defaults, output });
    assert.deepEqual(await adapter.getBuildHistory(project.id, source.poolId, source.id), []);
    const musicDefaults = normalizeProjectMusic();
    await commit('music', { expected: musicDefaults, music: { ...musicDefaults, source: selected('music') } });

    await build('audio-only', [introTimeline.id], 'Publish');
    assert.equal(mock.timelines[0], introTimeline);
    const [main, alternate] = mock.timelines.slice(1);
    const span = ({ recordFrame, end }) => [recordFrame - 108000, end - 108000];
    assert.deepEqual(main.items.filter(({ mediaType }) => mediaType === 1).map(span), [[0, 40], [40, 160], [160, 184]]);
    for (const timeline of [main, alternate]) {
        assert.equal(await timeline.GetEndFrame(), 108184);
        assert.equal(timeline.markers[0][0], 115);
        const audio = timeline.items.filter(({ mediaType }) => mediaType === 2);
        assert.deepEqual(audio.filter(({ mediaPoolItem }) =>
            [output.intro.id, output.outro.id].includes(mediaPoolItem.id)).map(span), [[0, 40], [160, 184]]);
        assert.deepEqual(span(audio.find(({ mediaPoolItem }) => mediaPoolItem.id === 'music')), [40, 160]);
        assert.deepEqual(span(audio.find(({ mediaPoolItem }) => mediaPoolItem.id === source.id)), [40, 160]);
        assert.ok(audio.some(({ recordFrame }) => recordFrame === 108130));
    }
    assert.deepEqual(alternate.tracks.video, ['V1']);

    let previous = output;
    for (const [musicOverIntro, musicOverOutro, expected] of [
        [true, false, [0, 160]], [false, true, [40, 184]], [true, true, [0, 184]],
    ]) {
        const next = { ...output, musicOverIntro, musicOverOutro };
        await commit('output', { expected: previous, output: next });
        await build('multitrack');
        const item = mock.timelines.at(-1).items.find(({ mediaPoolItem }) => mediaPoolItem.id === 'music');
        assert.deepEqual(span(item), expected);
        previous = next;
    }
    const missing = { ...previous, outro: selected('missing-clip') };
    await commit('output', { expected: previous, output: missing });
    const count = mock.timelines.length;
    await assert.rejects(build('multitrack'), { code: 'timeline-outro-unavailable' });
    assert.equal(mock.timelines.length, count);
});

test('the selected background extends under intro and outro independently', async (t) => {
    const { mock, build, commit } = await setup(t);
    mock.addMedia('loop', { Type: 'Compound' }, 70);
    mock.addMedia('intro', { ...video, 'Audio Ch': '0' }, 18);
    mock.addMedia('outro', { ...video, 'Audio Ch': '0' }, 24);
    const select = (id) => ({ id, poolId: source.poolId, name: id });
    const base = { ...normalizeProjectOutput(), background: select('loop'), intro: select('intro'), outro: select('outro') };
    const span = ({ recordFrame, end }) => [recordFrame - 108000, end - 108000];
    let previous = normalizeProjectOutput();
    for (const [backgroundUnderIntro, backgroundUnderOutro, expected] of [
        [false, false, [[18, 88], [88, 138]]],
        [true, false, [[0, 70], [70, 138]]],
        [false, true, [[18, 88], [88, 158], [158, 162]]],
        [true, true, [[0, 70], [70, 140], [140, 162]]],
    ]) {
        const output = { ...base, backgroundUnderIntro, backgroundUnderOutro };
        await commit('output', { expected: previous, output });
        await build('audio-only');
        const [main, audio] = mock.timelines.slice(-2);
        const picture = main.items.filter(({ mediaType }) => mediaType === 1);
        assert.deepEqual(picture.filter(({ trackIndex }) => trackIndex === 1).map(span), expected);
        assert.deepEqual(picture.filter(({ trackIndex }) => trackIndex === 2).map(span), [[0, 18], [18, 138], [138, 162]]);
        assert.equal(await main.GetEndFrame(), 108162);
        assert.equal(await audio.GetEndFrame(), 108162);
        assert.deepEqual(audio.tracks.video, ['V1']);
        previous = output;
    }
});

test('a failed replacement keeps the previous timeline intact', async (t) => {
    const { mock, build, record } = await setup(t);
    await build('multitrack');
    const previous = mock.timelines[0];
    const voiceovers = (await mock.root.GetSubFolderList())[1];
    const originalWavs = await voiceovers.GetClipList();
    await record('en', 7);
    mock.fail();
    await assert.rejects(build('multitrack', [previous.id]), {
        code: 'timeline-create-failed',
        details: ['[1/1] Demo', 'MediaPool.AppendToTimeline · V1 @ 108000 → undefined'],
    });
    assert.deepEqual(mock.timelines, [previous]);
    assert.equal(await previous.GetName(), 'Demo');
    assert.deepEqual(await voiceovers.GetClipList(), originalWavs);
    assert.equal(await mock.pool.GetCurrentFolder(), mock.root);
});

test('retiming maps markers and voiceovers across a hold and slowdown, and Fusion retains editable zoom and click tools', () => {
    const events = [
        { type: 'freeze', frame: 10, durationMs: 200 },
        { type: 'slowdown', frame: 20, durationFrames: 20, speed: 50 },
        { type: 'zoom', frame: 2, durationFrames: 20, scale: 150, point: { x: 700, y: 300 } },
        { type: 'click', frame: 2, variant: 'double', point: { x: 700, y: 300 } },
    ];
    const [plan] = planTimelines({ languages: ['en'], events, markers: [marker] },
        [{ duration: 1, frame: 40, language: 'en' }], video, 'Demo', 'separate');
    assert.deepEqual(plan.picture.segments.map(({ start, end, speed }) => [start, end, speed]),
        [[0, 10, 100], [10, 16, 0], [16, 26, 100], [26, 66, 50], [66, 146, 100]]);
    assert.equal(plan.picture.toOutput(75), 101);
    assert.equal(plan.tracks[0].lanes[0][0].start, 66);
    const settings = effectSettings(plan, plan.picture.segments[0], { width: 1920, height: 1080 });
    assert.match(settings, /ZoomCenter = XYPath/u);
    assert.match(settings, /Click2DiskMask = EllipseMask/u);
    assert.match(settings, /Click2DiskMask = EllipseMask[^\n]*Width = Input \{ SourceOp = "Click2DiskDiameter", Source = "Value" \}, Height = Input \{ SourceOp = "Click2DiskDiameter", Source = "Value" \}/u);
    assert.match(settings, /Click1DiskEdgeOpacity = BezierSpline/u);
    assert.match(settings, /Click1DiskShape = Merge/u);
    assert.match(settings, /Click2Disk = Merge/u);
    assert.match(settings, /MediaSource = Input \{ Value = FuID \{ "Timeline"/u);
    assert.match(settings, /MediaOut1 = MediaOut/u);
});

test('acceleration keeps short spans visible and maps skipped source frames to their output span', () => {
    const events = [
        { id: 'single', type: 'slowdown', frame: 2, durationFrames: 1, speed: 400 },
        { id: 'fast', type: 'slowdown', frame: 5, durationFrames: 8, speed: 400 },
    ];
    const recordings = [{ frame: 5, duration: 1, language: 'en' }, { frame: 6, duration: 1, language: 'en' }];
    const starts = Array.from({ length: 120 }, (_, frame) => frame / 30);
    for (const index of [undefined, starts]) {
        const [plan] = planTimelines({ languages: ['en'], events, markers: [] }, recordings, video, 'Demo', 'separate', index);
        const { picture } = plan;
        assert.deepEqual(picture.ranges.get('single'), { start: 2, end: 3 });
        assert.deepEqual(picture.ranges.get('fast'), { start: 5, end: 7 });
        assert.equal(picture.duration, 114);
        assert.equal(picture.toOutput(6, 12), 5);
        assert.equal(picture.toOutput(12), 6);
        assert.deepEqual(picture.fromOutput(5), { frame: 5, retimeOffset: 0 });
        assert.deepEqual(picture.fromOutput(6), { frame: 9, retimeOffset: 0 });
        assert.deepEqual(plan.tracks[0].lanes.map(([clip]) => [clip.start, clip.end]), [[5, 35], [5, 35]]);
    }
});

test('Fusion keys follow source-time on accelerated and slowed clips without triggering later zooms early', () => {
    const zoom = { type: 'zoom', frame: 410, durationFrames: 16, scale: 210, point: { x: 700, y: 300 } };
    const speed = { type: 'slowdown', frame: 100, durationFrames: 304, speed: 800 };
    const slowed = { type: 'slowdown', frame: 450, durationFrames: 40, speed: 50 };
    const fastClick = { type: 'click', frame: 132, variant: 'single', point: zoom.point };
    const slowClick = { ...fastClick, frame: 452, retimeOffset: 1 };
    const [plan] = planTimelines({ languages: ['en'], events: [zoom, speed, slowed, fastClick, slowClick], markers: [] },
        [], { FPS: 60, Frames: 600 }, 'Retime', 'separate');
    const raster = { width: 1920, height: 1080 };
    const fast = plan.picture.segments.find(({ speed }) => speed === 800);
    const slow = plan.picture.segments.find(({ speed }) => speed === 50);
    const fastSettings = effectSettings(plan, fast, raster);
    const slowSettings = effectSettings(plan, slow, raster);

    // At 800%, local output frame 44 would have been evaluated near frame 6 of the clip.
    // The first zoom key belongs after the accelerated clip ends, in both clocks.
    assert.match(fastSettings, /Zoom_size = BezierSpline[^\n]*\[352\] = \{ 1,[^\n]*\[480\] = \{ 2\.1,/u);
    assert.ok(352 > (fast.end - fast.start - 1) * 8);
    assert.match(fastSettings, /Click1DiskOpacity = BezierSpline[^\n]*\[24\] = \{ 0,[^\n]*\[32\] = \{/u);
    assert.match(slowSettings, /Click1DiskOpacity = BezierSpline[^\n]*\[2\] = \{ 0,[^\n]*\[2\.5\] = \{/u);
});

test('accelerated source video and audio stay aligned and markers on one frame are combined', async (t) => {
    const { mock, build, commit } = await setup(t);
    const fast = { id: randomUUID(), type: 'slowdown', frame: 75, durationFrames: 32, speed: 1600 };
    const second = { ...marker, id: randomUUID(), frame: 76, note: 'Second note', highlighted: false };
    await commit('markers', { expected: [marker], markers: [marker, second] });
    await commit('events', { changes: [{ id: fast.id, expected: null, event: fast },
        { id: event.id, expected: event, event: { ...event, frame: 60 } }] });
    await build('multitrack');
    const [timeline] = mock.timelines;
    assert.deepEqual(timeline.items.filter(({ speed }) => speed === 1600)
        .map(({ mediaType, recordFrame, end }) => [mediaType, recordFrame, end]),
    [[1, 108075, 108077], [2, 108075, 108077]]);
    assert.deepEqual(timeline.markers, [[75, 'Yellow', marker.note, `${marker.note}\n${second.note}`, 1,
        `screenflow:${marker.id},${second.id}`]]);
});

test('exported long click preserves its hold and horizontal and vertical size even in a portrait comp', () => {
    const [plan] = planTimelines({ languages: ['en'], events: [
        { type: 'click', frame: 2, variant: 'long', point: { x: 540, y: 960 } },
    ], markers: [] }, [], video, 'Demo', 'separate');
    const settings = effectSettings(plan, plan.picture.segments[0], { width: 1080, height: 1920 });
    const diameter = settings.split('\n').find((line) => line.startsWith('Click1DiskDiameter ='));
    const key = (frame) => Number(diameter.match(new RegExp(`\\[${frame}\\] = \\{ ([0-9.]+),`))?.[1]);
    assert.ok(key(4) > key(2));
    assert.equal(key(4), key(12));
    assert.ok(key(13) > key(12));
    assert.match(settings, /Click1DiskMask = EllipseMask[^\n]*Width = Input \{ SourceOp = "Click1DiskDiameter"[^\n]*Height = Input \{ SourceOp = "Click1DiskDiameter"/u);
    assert.doesNotMatch(settings, /Click2Disk = Merge/u);
});

test('export resolves the project click style and generates all five native Fusion graphs', () => {
    const styles = [undefined, 'pulse', 'ring', 'spark', 'burst', 'expand'];
    const events = styles.map((style, index) => ({
        type: 'click', variant: 'single', frame: 2 + index * 20, point: { x: 700, y: 300 }, style,
    }));
    const [plan] = planTimelines({ languages: ['en'], events, markers: [], clickStyle: 'ring' },
        [], video, 'Styles', 'separate');
    assert.deepEqual(plan.effects.map(({ style }) => style), ['ring', ...styles.slice(1)]);
    const settings = effectSettings(plan, plan.picture.segments[0], { width: 1920, height: 1080 });
    for (const [index, node, type] of [
        [1, 'RingHole', 'EllipseMask'], [2, 'CoreMask', 'EllipseMask'], [3, 'RingHole', 'EllipseMask'],
        [4, 'DiamondMask', 'RectangleMask'], [4, 'Ray1Center', 'XYPath'], [5, 'Drop7Mask', 'EllipseMask'],
        [6, 'DiskMask', 'EllipseMask'],
    ]) assert.ok(settings.includes(`Click${index}${node} = ${type}`));
    assert.match(settings, /Click3RingHole = EllipseMask[^\n]*FuID \{ "Subtract" \}/u);
    assert.doesNotMatch(settings, /Click6CoreMask/u);
});

test('light click fills cannot cover the dark perimeter on any Fusion style', () => {
    const events = ['expand', 'pulse', 'ring', 'spark', 'burst'].map((style, i) => ({
        type: 'click', variant: 'single', frame: 2 + i * 20, point: { x: 700, y: 300 }, style,
        appearance: { color: '#FFFFFF', softEdge: i === 4 ? 0 : .01 },
    }));
    const [plan] = planTimelines({ languages: ['en'], events, markers: [] }, [], video, 'Edges', 'separate');
    const graph = effectSettings(plan, plan.picture.segments[0], { width: 1920, height: 1080 });
    const node = name => graph.split('\n').find(line => line.startsWith(name + ' = '));
    for (const name of ['Click1Disk', 'Click2Core', 'Click3Ring', 'Click4Ray1', 'Click4Diamond', 'Click5Drop7']) {
        assert.ok(node(name + 'EdgeCutout').includes(`"Subtract" } }, EffectMask = Input { SourceOp = "${name}EdgeMask"`));
        assert.ok(node(name + 'EdgeColor').includes(`SourceOp = "${name}EdgeCutout"`));
        assert.ok(node(name).includes(`Foreground = Input { SourceOp = "${name}EdgeColor"`));
    }
    assert.match(node('Click5Drop7EdgeMask'), /SoftEdge = Input \{ Value = 0 /);
    const key = name => Number(node('Click1Disk' + name).match(/\[4\] = \{ ([\d.]+)/)[1]);
    const thickness = (key('EdgeDiameter') - key('Diameter')) * 1920 / 2;
    assert.ok(thickness > 4.9 && thickness < 5);
    assert.ok(key('EdgeOpacity') > .9 && key('Opacity') < .48);
});

test('click appearance scales the masks and applies opacity after compositing both pulses', () => {
    const clickAppearance = { size: 200, color: '#0040FF', alpha: 35, softEdge: .02 };
    const click = { type: 'click', variant: 'double', style: 'ring', frame: 2, point: { x: 700, y: 300 } };
    const events = [click, { ...click, frame: 30, variant: 'single', appearance: { size: 10, alpha: 0 } }];
    const [plan] = planTimelines({ languages: ['en'], events, markers: [], clickAppearance },
        [], video, 'Appearance', 'separate');
    assert.deepEqual(plan.effects.map(({ appearance }) => appearance),
        [clickAppearance, { ...clickAppearance, size: 10, alpha: 0 }]);
    const settings = effectSettings(plan, plan.picture.segments[0], { width: 1920, height: 1080 });
    const readNode = (name) => settings.split('\n').find((line) => line.startsWith(`${name} = `));
    const diameter = (name, frame) => Number(readNode(name).split(`[${frame}] = { `)[1].split(',')[0]);
    assert.ok(Math.abs(diameter('Click1RingDiameter', 2) / diameter('Click3RingDiameter', 30) - 20) < .001);
    for (const mask of ['Click1RingMask', 'Click1RingHole']) {
        assert.match(readNode(mask), /SoftEdge = Input \{ Value = 0\.02 \}/u);
    }
    assert.match(readNode('Click1RingColor'), /TopLeftRed = Input \{ Value = 0 \}.*TopLeftGreen = Input \{ Value = 0\.2509804 \}.*TopLeftBlue = Input \{ Value = 1 \}/u);
    for (const name of ['Click1RingColor', 'ClickEvent1Canvas']) {
        assert.match(readNode(name), /Depth = Input \{ Value = 4 \}/u);
    }
    assert.ok(diameter('Click1RingEdgeDiameter', 2) > diameter('Click1RingDiameter', 2));
    assert.ok(diameter('Click1RingEdgeHoleDiameter', 6) < diameter('Click1RingHoleDiameter', 6));
    for (const suffix of ['Mask', 'Cutout', 'Hole', 'Inset']) {
        assert.match(readNode('Click1RingEdge' + suffix), /SoftEdge = Input \{ Value = 0\.0021982 /u);
    }
    assert.match(readNode('Click1RingEdgeInset'), /"Subtract".*SourceOp = "Click1RingEdgeHole"/u);
    assert.match(readNode('Click1RingEdgeInner'), /SourceOp = "Click1RingShape".*SourceOp = "Click1RingEdgeInnerColor".*SourceOp = "Click1RingOpacity"/u);
    assert.match(readNode('Click1Ring'), /SourceOp = "Click1RingEdgeInner".*SourceOp = "Click1RingEdgeColor".*SourceOp = "Click1RingOpacity"/u);
    assert.match(readNode('Click2RingShape'), /Background = Input \{ SourceOp = "Click1Ring"/u);
    assert.match(readNode('ClickEvent1'), /Foreground = Input \{ SourceOp = "Click2Ring".*Blend = Input \{ Value = 0\.35 \}/u);
    assert.match(readNode('ClickEvent2'), /Blend = Input \{ Value = 0 \}/u);
});

test('removed languages never require WAVs and cached audio remains usable after the preferred voice is removed', async (t) => {
    const { mock, build, commit } = await setup(t);
    await commit('languages', { expected: ['en', 'cs'], languages: ['en', 'cs', 'de'] });
    const rejected = await build('separate');
    assert.deepEqual(rejected.voiceoverReview.issues.map(({ frame, language, code }) => [frame, language, code]),
        [[event.frame, 'de', 'voiceover-text-missing']]);
    assert.equal(mock.timelines.length, 0);
    await commit('languages', { expected: ['en', 'cs', 'de'], languages: ['en', 'cs'] });
    await commit('voices', { expected: [{ modelId, voiceId, label: voiceId, modelLabel: 'Gemini Flash' }], voices: [] });
    assert.deepEqual((await build('separate')).names, ['Demo – EN', 'Demo – CS']);
    assert.equal(mock.importCount, 2);
});

test('a configured output bin receives timelines and keeps WAVs in its voiceover sub-bin', async (t) => {
    const { mock, build, commit, adapter } = await setup(t);
    const bin = { id: 'output', poolId: 'pool', name: 'Generated', path: ['Master', 'Generated'] };
    const { root } = await adapter.readSourceTree(true);
    assert.deepEqual(root.folders.map(({ id }) => id), ['output']);
    assert.deepEqual(root.clips, []);
    assert.equal((await adapter.readSourceTree()).root.folders.length, 0);
    await commit('output-bin', { expected: null, bin });
    mock.disregardTimelineDestination();
    assert.deepEqual((await build('multitrack')).names, ['Demo']);
    const contents = await mock.destination.GetClipList();
    assert.deepEqual(contents, [mock.timelines[0].mediaItem]);
    const [voiceovers] = await mock.destination.GetSubFolderList();
    assert.equal(await voiceovers.GetName(), 'voiceover');
    const wavs = await voiceovers.GetClipList();
    assert.equal(wavs.length, 2);
    assert.deepEqual(mock.timelines[0].items.map(({ mediaPoolItem }) => mediaPoolItem)
        .filter(({ id }) => id !== source.id), wavs);
    assert.equal(await mock.pool.GetCurrentFolder(), mock.root);
    await commit('output-bin', { expected: bin, bin: { ...bin, id: 'deleted' } });
    await assert.rejects(build('multitrack'), { code: 'timeline-output-bin-unavailable' });
    assert.equal(mock.timelines.length, 1);
});

test('with no configured output, the current bin gets its own voiceover sub-bin', async (t) => {
    const { mock, build } = await setup(t);
    await build('multitrack');
    const previous = mock.timelines[0];
    const previousWavs = await (await mock.root.GetSubFolderList())[1].GetClipList();
    await mock.pool.SetCurrentFolder(mock.destination);
    await build('multitrack');
    const current = mock.timelines[1];
    const [voiceovers] = await mock.destination.GetSubFolderList();
    assert.equal(await voiceovers.GetName(), 'voiceover');
    assert.deepEqual(await mock.destination.GetClipList(), [current.mediaItem]);
    const usedWavs = (timeline) => timeline.items.map(({ mediaPoolItem }) => mediaPoolItem)
        .filter(({ id }) => id !== source.id);
    assert.deepEqual(usedWavs(current), await voiceovers.GetClipList());
    assert.deepEqual(usedWavs(previous), previousWavs);
    assert.equal(mock.importCount, 4);
    assert.equal(await mock.pool.GetCurrentFolder(), mock.destination);
});

test('clicks and narration inside a freeze start at their saved output offset', () => {
    const events = [
        { id: 'hold', type: 'freeze', frame: 10, durationMs: 2000 },
        { id: 'slow', type: 'slowdown', frame: 15, durationFrames: 10, speed: 50 },
        { id: 'click', type: 'click', frame: 10, retimeOffset: 30, variant: 'single', point: { x: 100, y: 120 } },
    ];
    const [plan] = planTimelines({ languages: ['en'], events, markers: [] }, [
        { duration: .5, frame: 10, retimeOffset: 36, language: 'en' },
    ], video, 'Demo', 'separate');
    assert.equal(plan.picture.duration, 190);
    assert.deepEqual(plan.picture.fromOutput(40), { frame: 10, retimeOffset: 30 });
    assert.equal(plan.tracks[0].lanes[0][0].start, 46);
    const hold = plan.picture.segments.find(({ speed }) => speed === 0);
    assert.deepEqual([hold.start, hold.end], [10, 70]);
    const settings = effectSettings(plan, hold, { width: 1920, height: 1080 });
    assert.match(settings, /Click1DiskOpacity = BezierSpline[^\n]*\[29\] = \{ 0,[^\n]*\[30\] = \{ 0\.1487109/u);
});

test('a stale WAV is described per language and only skipped after the same issues are explicitly approved', async (t) => {
    const { mock, build, commit, adapter, project } = await setup(t);
    const next = { ...event, translations: { cs: { ...event.translations.cs, text: 'Už je hotovo.' } } };
    await commit('events', { changes: [{ id: event.id, expected: event, event: next }] });
    const { voiceoverReview } = await build('multitrack', [], 'Demo', () => assert.fail('No timeline should be built before review'));
    assert.deepEqual(voiceoverReview.issues.map(({ frame, language, code }) => [frame, language, code]),
        [[event.frame, 'cs', 'voiceover-recording-stale']]);
    assert.equal(mock.timelines.length, 0);
    const request = { projectId: project.id, mode: 'multitrack', voiceoverApproval: voiceoverReview.approval };
    const differentName = await adapter.createTimeline(source.poolId, source.id, 'Different', request);
    assert.ok(differentName.voiceoverReview);
    const created = await adapter.createTimeline(source.poolId, source.id, 'Demo', request);
    assert.equal(created.skippedVoiceovers, 1);
    assert.equal(mock.timelines.length, 1);
    assert.equal(mock.importCount, 1);
});

test('variable-rate screen capture aligns Fusion masks, clicks, holds, zooms and narration with editor time', async () => {
    const { sourceClock, outputClock } = await import('../ui/project-editor/source-time.mjs');
    const starts = [0, .04, .08, .10, .4, .45, .6, .9, .92, .95, .96, .97];
    const events = [
        { type: 'click', frame: 3, variant: 'single', point: { x: 924, y: 851 } },
        { type: 'freeze', id: 'hold', frame: 4, durationMs: 1000 },
        { type: 'click', frame: 4, retimeOffset: 8, variant: 'single', point: { x: 239, y: 144 } },
        { type: 'zoom', frame: 4, retimeOffset: 4, durationFrames: 5, scale: 180, point: { x: 242, y: 150 } },
        { type: 'click', frame: 11, variant: 'single', point: { x: 50, y: 50 } },
    ];
    const [plan] = planTimelines({ languages: ['cs'], events, markers: [{ frame: 11 }] },
        [{ language: 'cs', frame: 4, retimeOffset: 8, duration: .1 }], { FPS: 10, Frames: 10 }, 'VFR', 'separate', starts);
    const clock = outputClock(sourceClock({ fps: 10, frames: 10 }, { starts, end: 1 }, 1), events, 10);
    assert.deepEqual(events.map(e => clock.eventPosition(e) * 10), [1, 4, 12, 8, 19]);
    assert.equal(plan.tracks[0].lanes[0][0].start, 12);
    for (let frame = 0; frame < 20; frame++) {
        const anchor = clock.picture.fromOutput(frame);
        assert.equal(plan.picture.toOutput(anchor.frame, anchor.retimeOffset), frame);
    }
    const [first, hold, last] = plan.picture.segments.map(s => effectSettings(plan, s, { width: 2752, height: 2064 }));
    assert.match(first, /Click1DiskOpacity = BezierSpline[^\n]*\[1\] = \{ 0\.1487109,/u);
    assert.match(hold, /Click2DiskOpacity = BezierSpline[^\n]*\[8\] = \{ 0\.1487109,/u);
    assert.match(last, /Click1DiskOpacity = BezierSpline[^\n]*\[-2\] = \{ 0\.1487109,/u);
    assert.match(last, /Click2DiskOpacity = BezierSpline[^\n]*\[5\] = \{ 0\.1487109,/u);
    assert.match(hold, /MaskWidth = Input \{ Value = 2752 \}, MaskHeight = Input \{ Value = 2064 \}/u);
    assert.match(hold, /Background \{ Inputs = \{ UseFrameFormatSettings = Input \{ Value = 0 \}, Width = Input \{ Value = 2752 \}, Height = Input \{ Value = 2064 \}/u);
    assert.match(hold, /Center = Input \{ Value = \{ 0.0870276, 0.9299903 \}/u);
});

test('indexed export maps zoom boundaries and slowdown source lengths to Resolve time', () => {
    const starts = [0, .1, .2, .5, .6, .7, .8, .9];
    const plan = (events) => planTimelines({ languages: ['en'], events, markers: [] }, [],
        { FPS: 10, Frames: 10 }, 'VFR', 'separate', starts)[0];
    assert.equal(plan([{ type: 'zoom', frame: 1, durationFrames: 2 }]).effects[0].durationFrames, 4);
    const { picture } = plan([{ type: 'slowdown', frame: 1, durationFrames: 2, speed: 50 }]);
    assert.equal(picture.toOutput(3), 9);
    assert.equal(picture.toOutput(4), 10);
    assert.equal(picture.duration, 14);
});

test('Resolve outputs omit source picture and audio from multiple cuts and retain full narration', async (t) => {
    const { mock, build, commit } = await setup(t);
    const cut = (frame, durationFrames) => ({
        id: randomUUID(), type: 'retime', mode: 'cut', frame, durationFrames, durationMs: 1000, speed: 100,
    });
    const moved = { ...event, frame: 45 };
    const zoom = { id: randomUUID(), type: 'zoom', frame: 25, easing: 'ease-in-out',
        durationFrames: 30, scale: 150, point: { x: 700, y: 420 } };
    const cuts = [cut(0, 10), cut(30, 10), cut(50, 20), cut(115, 5)];
    await commit('events', { changes: [
        { id: event.id, expected: event, event: moved },
        ...[...cuts, zoom].map((event) => ({ id: event.id, expected: null, event })),
    ] });
    const defaults = normalizeDucking();
    await commit('source-audio', { expected: defaults,
        sourceAudio: { ...defaults, ducking: true, normalVolume: -18, duckedVolume: -30 } });
    for (const mode of ['separate', 'multitrack', 'audio-only']) await build(mode, [], mode);
    const spans = [[10, 30, 0, 20], [40, 50, 20, 30], [70, 115, 30, 75]];
    for (const timeline of mock.timelines) {
        assert.equal(await timeline.GetEndFrame(), 108075);
        assert.deepEqual(timeline.markers.map(([at]) => at), [35]);
        const original = timeline.items.filter((item) => item.mediaPoolItem.id === source.id);
        const ranges = (mediaType) => original.filter((item) => item.mediaType === mediaType)
            .map(({ startFrame, endFrame, recordFrame, end }) => [startFrame, endFrame, recordFrame - 108000, end - 108000]);
        assert.deepEqual(ranges(2), spans);
        assert.deepEqual(original.filter(({ mediaType }) => mediaType === 2).map(({ volumeKeyframes }) => volumeKeyframes), [
            [[0, -18], [13, -18], [19, -26]],
            [[0, -27.33333], [2, -30], [9, -30]],
            [[0, -30], [31, -30], [44, -22.57143]],
        ]);
        if (ranges(1).length) assert.deepEqual(ranges(1), spans);
        const narration = timeline.items.filter((item) => item.mediaPoolItem.seconds === 1);
        assert.ok(narration.length);
        assert.ok(narration.every(({ recordFrame, end }) => recordFrame === 108025 && end === 108055));
    }
    const [plan] = planTimelines({ languages: ['en'], events: [...cuts, zoom], markers: [] },
        [], video, 'Zoom splice', 'separate');
    assert.equal(plan.picture.toOutput(zoom.frame), 15);
    assert.equal(plan.effects.find(({ id }) => id === zoom.id).durationFrames, 30);
});
