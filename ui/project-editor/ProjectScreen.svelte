<script>
    import { onMount, setContext, tick } from 'svelte';
    import { createPointEdits, samePoint } from './point-edits.mjs';
    import StandardDialog from '../components/dialogs/StandardDialog.svelte';
    import { notify, notifications } from '../components/notifications/notifications.mjs';
    import ProgressDialog from '../components/dialogs/ProgressDialog.svelte';
    import ActionIcon from '../components/ActionIcon.svelte';
    import InstructionEditor from '../components/voice-instructions/InstructionEditor.svelte';
    import EditorPanel from './EditorPanel.svelte';
    import EventList from './EventList.svelte';
    import EventInspectorPanel from './EventInspectorPanel.svelte';
    import IconTabs from '../components/IconTabs.svelte';
    import ClickAppearanceFields from './ClickAppearanceFields.svelte';
    import ClickInspector from './ClickInspector.svelte';
    import ZoomInspector from './ZoomInspector.svelte';
    import RetimeInspector from './RetimeInspector.svelte';
    import NarrationInspector from './NarrationInspector.svelte';
    import VoiceoverGenerationDialog from './VoiceoverGenerationDialog.svelte';
    import VoiceoverTranslationsDialog from './VoiceoverTranslationsDialog.svelte';
    import ProjectInspector from './ProjectInspector.svelte';
    import FrameColorDialog from './FrameColorDialog.svelte';
    import deviceFrames from '../../src/device-frame.cjs';
    import clickEventModel from '../../src/click-event.cjs';
    import cursorModel from '../../src/cursor.cjs';
    import clickAppearanceModel from '../../src/click-appearance.cjs';
    import projectMusic from '../../src/project-music.cjs';
    import projectDucking from '../../src/project-ducking.cjs';
    import projectOutput from '../../src/project-output.cjs';
    import ProjectLanguagePicker from './ProjectLanguagePicker.svelte';
    import VoicePicker from '../settings/VoicePicker.svelte';
    import HistoryIcon from './HistoryIcon.svelte';
    import SourceClipDialog from './SourceClipDialog.svelte';
    import ClipList from './ClipList.svelte';
    import { createClipPreviews } from './clip-previews.mjs';
    import { sequenceSources, sequenceTiming, sequencePlayback, sequenceRetimePicture, storeSequenceItem } from './sequence-time.mjs';
    import SourcePreview from './SourcePreview.svelte';
    import MarkerInspector from './MarkerInspector.svelte';
    import SourceTimeline from './SourceTimeline.svelte';
    import ShortcutHelpDialog from './ShortcutHelpDialog.svelte';
    import EditorWorkspace from './EditorWorkspace.svelte';
    import { compareEvents, eventDurationLabel, eventJumpAnchor, longestVoiceovers, neighboringEvents, nextEventAtPlayhead, rasterSize } from './event-layout.mjs';
    import { sourceClock, outputGrid, outputClock, framesForDuration, editOutputZoom, draggedPlayheadAnchor } from './source-time.mjs';
    import { hasEditFocus, shortcutAction, shortcutTitle, shortcutAria, shortcutContextKey } from '../shortcuts.mjs';
    import { expandCut } from './cut-clock.mjs';
    import cutPlacement from '../../src/cut-placement.cjs';
    import projectEvents from '../../src/project-event.cjs';
    import projectMarkers from '../../src/project-markers.cjs';
    import projectNames from '../../src/project-names.cjs';
    import zoomEvents from '../../src/zoom-event.cjs';
    import retimeEvent from '../../src/retime-event.cjs';
    import { placeZoom, zoomInsertionAt, zoomMoveGaps, zoomPlacementAxis } from './zoom-placement.mjs';
    import { createRetimePlacement, placeRetime } from './retime-placement.mjs';
    import projectVoices from '../../src/project-voices.cjs';
    import projectLanguages from '../../src/project-languages.cjs';
    import timelineOutput from '../../src/timeline-output.cjs';
    import catalog from '../../src/main/ai/model-catalog.cjs';
    import { availableProjectVoices, pickerModelId, prioritizeVoice, voiceoverWarnings } from './voice-availability.mjs';
    import { recordingStatus } from './recording-status.mjs';
    import { detectScenes } from './video-worker.mjs';

    let { project, backLabel, text, dialogs, resolve, projects, platform, onBack, onRenamed, showEffectsPreview, onTogglePreview,
        editorLayout, onLayoutChange, ai, aiText, instructionText, language, shortcuts = {}, onShortcuts,
        snapping, onToggleSnapping, projectInspectorTab, onProjectInspectorTabChange,
        frameColorTab, onFrameColorTabChange,
    } = $props();
    const clickInspectorId = $props.id();
    setContext(shortcutContextKey, () => ({ platform, shortcuts }));
    const { sameEvent, shiftedFrame, containsFrame, canOffsetEvent } = projectEvents;
    const { makeMarker, shiftedMarkerFrame } = projectMarkers;
    const { zoomType, zoomEasing, minZoomScale, maxGestureScale, isZoom, validateZoomSequence } = zoomEvents;
    const { retimeType, isRetime, isCut, isSpeedChange, isFreeze, freezeLimits, clipSpeed, retimeSourceLimits } = retimeEvent;
    const { readVoiceRef, voiceKey } = projectVoices;
    const { outputModes, outputNames } = timelineOutput;
    let history = $state.raw({ canUndo: false, canRedo: false });
    let back;
    let clipButton = $state();
    let clip = $state.raw(null);
    let clips = $state.raw([]);
    let clipSequence = $state(false);
    let showClips = $state(false);
    let timelineName = $state('');
    let showTimelineDialog = $state(false);
    let timelineMode = $state(outputModes[0]);
    let timelineHistory = $state.raw([]);
    let timelineSelection = $state({});
    let timelineHistoryLoading = $state(false);
    let timelineHistoryError = $state('');
    let timelineDialogRequest = 0;
    let timelineReviewNotice;
    let timelineProgress = $state.raw(null);
    let timelineProgressDialog = $state();
    let recordingsRequest = 0;
    const timelineNames = $derived(outputNames(timelineName.trim(), languages, timelineMode));
    const timelineRemovals = $derived(timelineHistory.filter(({ id, name }) => timelineSelection[id]
        ?? timelineNames.some((proposed) => proposed.toLowerCase() === name.toLowerCase())).map(({ id }) => id));
    let showShortcutHelp = $state(false);
    let sceneScan = $state.raw(null);
    let sceneProgress = $state();
    let showTranslations = $state.raw(null);
    let generation = $state.raw(null);
    let voicePickerModel = $state();
    let showVoicePicker = $state(false);
    let showLanguagePicker = $state(false);
    let instructionEditor = $state.raw(null);
    let publishInstruction = $state.raw(null);
    let pending = $state('');
    let showPicker = $state(false);
    let frameColorField = $state.raw(null);
    let projectMediaPicker = $state.raw(null);
    let dialogOpen = $derived(showPicker || projectMediaPicker || showTimelineDialog || showVoicePicker
        || showLanguagePicker || instructionEditor || publishInstruction || showTranslations || generation || showShortcutHelp
        || pending === 'creating' || sceneScan || frameColorField);
    let preview;
    let timeline = $state();
    let media = $state.raw(null);
    let index = $state.raw(null);
    let mediaDuration = $state(0);
    let frame = $state(0);
    let retimeOffset = $state(0);
    let timelineView = $state.raw(null);
    let movePreview = $state.raw(null);
    let keyboardPreview = $state.raw(null);
    let previewLoading = $state(false);
    let indexPending = $state(false);
    let previewUnavailable = $state(false);
    let clipMedia = $state.raw(new Map());
    let clipMediaPending = $state(false);
    const previews = createClipPreviews((loaded, loading) => {
        clipMedia = loaded;
        clipMediaPending = loading;
    }, failPreview);
    const sequenceSource = $derived(clipSequence ? sequenceSources(clips, clipMedia) : null);
    const timing = $derived(sequenceTiming(sequenceSource, storedEvents, storedMarkers));
    let clock = $derived(clipSequence ? sequenceSource : indexPending ? null : sourceClock(media, index, mediaDuration));
    let display = $state.raw(null);
    const activeClip = $derived(sequenceSource?.byFrame(previewAnchor.frame));
    let raster = $derived(activeClip?.raster ?? rasterSize((activeClip ?? clip)?.resolution, display));
    let storedEvents = $state.raw([]);
    const events = $derived(clipSequence ? timing?.events ?? [] : storedEvents);
    const cuts = $derived(events.filter(isCut));
    const keptFrame = (target) => !cutPlacement.cutAt(cuts, target);
    const grid = $derived(clipSequence ? timing?.picture : outputGrid(clock, events, media?.fps));
    const playbackClock = $derived(clipSequence ? grid && sequencePlayback(clock, grid) : outputClock(clock, events, media?.fps, grid));
    const expandedCut = $derived(eventSelection.length === 1 ? cuts.find(({ id }) => id === eventSelection[0]) : null);
    const timelineClock = $derived(expandCut(playbackClock, clock, expandedCut));
    function makeRetimeClock(items, expandedId = expandedCut?.id) {
        const picture = clipSequence ? sequenceRetimePicture(clock, items.filter(isRetime)) : outputGrid(clock, items.filter(isRetime), media?.fps);
        if (!picture || picture.error) return null;
        const playback = clipSequence ? sequencePlayback(clock, picture) : outputClock(clock, items, media?.fps, picture, true);
        return { ...expandCut(playback, clock, items.find(({ id }) => id === expandedId)), fullPicture: picture };
    }

    function canMoveRetimedGroup(items, proposed) {
        if (clipSequence) return items.every((event) => storeSequenceItem(event, proposed.fullPicture, clock.fps));
        const nextCuts = items.filter(isCut);
        return nextCuts.length || !items.some((event) => isZoom(event)
            && proposed.fullPicture.toOutput(event.frame, event.retimeOffset) + event.durationFrames > proposed.fullPicture.duration);
    }
    const visibleEvents = $derived(events);
    const zoomAxis = $derived(zoomPlacementAxis(playbackClock, events));
    const newZoom = $derived(keptFrame(frame) ? zoomInsertionAt(playbackClock, zoomAxis, frame, retimeOffset) : null);
    const visibleMarkers = $derived(markers);
    const previewAnchor = $derived(movePreview ?? keyboardPreview ?? { frame, retimeOffset });
    let storedMarkers = $state.raw([]);
    const markers = $derived(clipSequence ? timing?.markers ?? [] : storedMarkers);
    let voices = $state.raw([]);
    let projectInstructions = $state.raw([]);
    let glossary = $state('');
    let outputBin = $state.raw(null);
    let deviceFrame = $state.raw(deviceFrames.normalizeDeviceFrame());
    let clickStyle = $state(clickEventModel.normalizeClickStyle());
    let cursor = $state.raw(cursorModel.normalizeCursor());
    let clickAppearance = $state.raw(clickAppearanceModel.normalizeClickAppearance());
    let clickInspectorTab = $state('click');
    const clickInspectorTabs = $derived([
        { id: 'click', icon: 'tap', label: text.clickAppearance.click },
        { id: 'effect', icon: 'sliders', label: text.clickAppearance.effect },
    ]);
    const hasClickOverride = (event) => event.type === 'click' && Boolean(event.style || event.appearance);
    let music = $state.raw(projectMusic.normalizeProjectMusic());
    let sourceAudio = $state.raw(projectDucking.normalizeDucking());
    let output = $state.raw(projectOutput.normalizeProjectOutput());
    let sourceHashes = $state.raw({});
    let recordings = $state.raw({});
    let recordingsLoaded = $state(false);
    const narrationEventsInOrder = $derived(events.filter(({ type }) => type === 'voiceover').sort(compareEvents));
    const narrationErrors = $derived({ ...aiText.errors, ...text.errors });
    let languages = $state.raw(projectLanguages.readProjectLanguages());
    const voiceoverDurations = $derived(longestVoiceovers(recordings, languages));
    const overflowVoiceovers = $derived(new Set(playbackClock
        ? narrationEventsInOrder.filter((event) => {
            const duration = voiceoverDurations.get(event.id) ?? 0;
            return playbackClock.eventPosition(event) + Math.ceil(duration * playbackClock.fps) / playbackClock.fps > playbackClock.duration + 1e-8;
        }).map(({ id }) => id) : []));
    const buildBlocked = $derived(overflowVoiceovers.size > 0);
    const languageNames = $derived(new Intl.DisplayNames(language, { type: 'language' }));
    const selectedLanguages = $derived(languages.map((id) => ({ id, name: languageNames.of(id) })));
    const availableLanguages = $derived(projectLanguages.projectLanguageCodes.filter((id) => !languages.includes(id))
        .map((id) => ({ id, name: languageNames.of(id) })).sort((a, b) => a.name.localeCompare(b.name, language)));
    let aiOptions = $state.raw(null);
    let aiReady = $state(false);
    const appInstructions = $derived(aiOptions?.voiceInstructions ?? []);
    const instructionIds = $derived(new Set([...projectInstructions, ...appInstructions].map(({ id }) => id)));
    let confirmedCatalogs = $state.raw({});
    const voiceModels = $derived(catalog.availableVoiceModels('speech', aiOptions?.hasKeyByProvider));
    const availableVoices = $derived(availableProjectVoices(voices, aiOptions?.hasKeyByProvider, confirmedCatalogs));
    const projectVoiceKeys = $derived(new Set(voices.map(voiceKey)));
    const availableKeys = $derived(new Set(availableVoices.map(voiceKey)));
    const warnings = $derived(new Map(narrationEventsInOrder
        .map((event) => [event.id, voiceoverWarnings(event, availableKeys, instructionIds, text, instructionText)])));
    const recordingWarnings = $derived.by(() => {
        const issues = new Map();
        if (!recordingsLoaded) return issues;
        for (const { id } of narrationEventsInOrder) {
            const details = selectedLanguages.flatMap(({ id: code, name }) => {
                const status = recordingStatus(recordings, id, code);
                return status === 'current' ? [] : [`${name} · ${text.narration.translation[status]}`];
            });
            if (details.length) issues.set(id, details.join(' · '));
        }
        return issues;
    });
    const timelineWarnings = $derived(new Map([...warnings].map(([id, warning]) =>
        [id, [warning, recordingWarnings.get(id), overflowVoiceovers.has(id) && text.errors['timeline-voiceover-overflow']]
            .filter(Boolean).join(' · ')])));
    const remoteVoiceModels = $derived(voiceModels.filter((model) => !model.voices
        && voices.some((voice) => voice.modelId === model.id)).map((model) => model.id).join(','));
    let retimeDraft = $state.raw(null);
    let eventSelection = $state.raw([]);
    let marqueeSelection = $state.raw(null);
    const selectedIds = $derived(new Set(marqueeSelection ?? eventSelection));
    const selected = $derived(selectedIds.size === 1 ? events.find((event) => selectedIds.has(event.id)) : undefined);
    const pointEdits = createPointEdits({
        find: id => events.find(event => event.id === id),
        commit: commitEvent,
        failed: () => reportError('point-save-failed'),
    });
    const displayedSelection = $derived(pointEdits.display(selected));
    const selectedRaster = $derived(selected && sequenceSource?.byFrame(selected.frame)?.raster || raster);
    let selectedMarkerId = $state(null);
    const selectedMarker = $derived(marqueeSelection ? undefined : markers.find(({ id }) => id === selectedMarkerId));
    const inspection = $derived(selectedMarker ?? selected);
    const neighbors = $derived(neighboringEvents(visibleEvents, selected));
    const markerNeighbors = $derived(neighboringEvents(visibleMarkers, selectedMarker));
    const revealAnchor = $derived(eventJumpAnchor(inspection, timelineClock, frame, retimeOffset, voiceoverDurations.get(inspection?.id)));
    const canReveal = $derived(Boolean(revealAnchor));
    let scaleDraft = $state.raw(null);
    let scaleControl = $derived(makeScaleControl(selected));
    let pendingWrite;
    let fieldWrites = Promise.resolve();
    const arrowsDown = new Set();
    const keyboardSettleMs = 100;
    let keyboardStep;
    let heldRevealKey;
    let revealUsedForDrag = false;
    let keyboardTimer;
    let active = false;

    onMount(() => {
        active = true;
        timelineName = project.name.slice(0, 200);
        back.focus();
        void readEditor();
        void readAiOptions();
        void readRecordings();
        syncShortcutContext();
        return () => {
            active = false;
            previews.close();
            dismissTimelineReview();
            sceneScan?.controller.abort();
            clearTimeout(keyboardTimer);
            window.kkInterface?.setShortcutContext?.('native');
        };
    });

    function syncShortcutContext() {
        const target = document.activeElement;
        const local = target?.closest('[data-shortcut-scope]')?.dataset.shortcutScope;
        const context = local === 'native' ? local : showPicker || projectMediaPicker ? 'mediaTree' : dialogOpen ? 'native'
            : local ?? (hasEditFocus({ target }) ? 'native' : 'editor');
        if (active) window.kkInterface?.setShortcutContext?.(context);
    }

    $effect(syncShortcutContext);

    $effect(() => {
        if (!playbackClock?.picture || keptFrame(frame) || containsFrame(expandedCut, frame)) return;
        const anchor = playbackClock.nearestAnchor(playbackClock.position(frame));
        frame = anchor.frame;
        retimeOffset = anchor.retimeOffset;
    });

    $effect(() => {
        const error = timing?.error ?? timelineClock?.retimeError ?? (timelineClock?.picture && events.some((event) => isSpeedChange(event) && event.speed > 100)
            ? validateZoomSequence(visibleEvents, playbackClock.picture) : undefined);
        if (error) reportError(error, undefined, { type: 'warning' });
    });

    async function readAiOptions() {
        try {
            const result = await ai?.readSettings();
            if (result?.value) aiOptions = result.value;
        } catch { /* The project remains editable when AI settings are unavailable. */ }
        finally { aiReady = true; }
    }

    async function readRecordings() {
        const request = ++recordingsRequest;
        try {
            const result = await projects?.narrationRecordings?.(project.id);
            if (active && request === recordingsRequest && result?.value) {
                recordings = result.value;
                recordingsLoaded = true;
            }
        } catch { /* Playback reports failures for individual recordings. */ }
    }

    function loadNarrationAudio(id, code) {
        return projects.narrationAudio(project.id, id, code);
    }

    async function openNarrationDialog(target, review) {
        await fieldWrites;
        await pendingWrite;
        if (!active || pending || dialogOpen || !narrationEventsInOrder.length) return;
        preview?.pause();
        if (target) {
            startNarration('single', target);
        } else {
            pending = 'reading';
            try {
                await readRecordings();
                if (active) {
                    if (review) dismissTimelineReview();
                    showTranslations = review ?? { id: selected?.id };
                }
            } finally {
                pending = '';
            }
        }
    }

    function startNarration(mode, target) {
        if (!pending && !generation) generation = { mode, target };
    }

    async function finishNarration() {
        await readRecordings();
        generation = null;
    }

    function saveNarrationTexts(changes) {
        if (clipSequence) {
            if (changes.some(({ expected }) => !sameEvent(expected, events.find(({ id }) => id === expected.id)))) {
                reportError('event-edit-conflict');
                return false;
            }
            changes = changes.map((change) => ({ ...change,
                expected: storedEvents.find(({ id }) => id === change.expected.id) }));
        }
        return commitEdit({ kind: 'narration-texts', primary: languages[0], changes });
    }

    async function changeGlossary(value) {
        await fieldWrites;
        await pendingWrite;
        return commitEdit({ kind: 'glossary', expected: glossary, glossary: value });
    }

    $effect(() => {
        const ids = remoteVoiceModels;
        const service = ai;
        let current = true;
        if (ids && service?.listVoices) void Promise.allSettled(ids.split(',').map(async (modelId) => {
            const result = await service.listVoices({ modelId });
            if (result.value) return [modelId, new Set(result.value.map(({ id }) => id))];
            if (['ai-authentication', 'ai-missing-permission', 'ai-elevenlabs-voices-permission', 'ai-model-unavailable'].includes(result.error)) {
                return [modelId, new Set()];
            }
        })).then((results) => {
            if (current) confirmedCatalogs = { ...confirmedCatalogs,
                ...Object.fromEntries(results.flatMap((result) => result.status === 'fulfilled' && result.value ? [result.value] : [])),
            };
        });
        return () => { current = false; };
    });

    $effect(() => {
        const sources = clipSequence ? clips : [];
        if (sources.length) previewUnavailable = false;
        previews.load(sources, resolve);
    });

    $effect(() => {
        if (clipSequence) return;
        const poolId = clip?.poolId;
        const clipId = clip?.id;
        const backend = resolve;
        let current = true;
        let token;
        media = null;
        index = null;
        display = null;
        mediaDuration = 0;
        frame = 0;
        retimeOffset = 0;
        previewUnavailable = false;
        previewLoading = Boolean(clipId);
        indexPending = false;
        if (clipId) void open();

        async function open() {
            try {
                if (!backend?.openPreview) {
                    if (current) failPreview('plugin-restart-required');
                    return;
                }
                const result = await backend.openPreview(poolId, clipId);
                token = result.value?.token;
                if (!current) {
                    if (token) backend.closePreview(token);
                    return;
                }
                if (result.error) {
                    failPreview(result.error);
                    return;
                }
                indexPending = true;
                media = result.value;
                previewLoading = false;
                const frames = await backend.indexPreview(token);
                if (current) index = frames.value ?? null;
            } catch (failure) {
                if (current && !token) failPreview(requestError(failure, 'preview-file-unavailable'));
            } finally {
                if (current) {
                    previewLoading = false;
                    indexPending = false;
                }
            }
        }

        return () => {
            current = false;
            clearTimeout(keyboardTimer);
            arrowsDown.clear();
            keyboardStep = undefined;
            if (token) backend.closePreview(token);
        };
    });

    function requestError(failure, fallback) {
        return /No handler registered for 'kk:(?:resolve|projects):/u.test(failure?.message ?? '')
            ? 'plugin-restart-required'
            : fallback;
    }

    function sameSource(left, right) {
        return left?.poolId === right?.poolId && left?.id === right?.id;
    }

    function restoreTimelinePlayhead(saved) {
        const source = sequenceSource?.clips.find((entry) => entry.clipKey === (saved?.clipKey ?? projectEvents.originalClip)
            && sameSource(entry, saved));
        if (source) placePlayhead(source.source + Math.min(saved.frame, source.count - 1), false, saved.retimeOffset);
        else if (!clipSequence && saved && sameSource(saved, clip)) placePlayhead(saved.frame, false, saved.retimeOffset);
    }

    function saveTimelineView({ scale, left, top, frame, retimeOffset }) {
        if (!clip) return;
        const source = sequenceSource?.byFrame(frame);
        const saved = source ? { id: source.id, poolId: source.poolId, clipKey: source.clipKey, frame: frame - source.source, retimeOffset }
            : { id: clip.id, poolId: clip.poolId, frame, retimeOffset };
        const previous = timelineView;
        if (previous?.scale === scale && previous.left === left && previous.top === top
            && sameSource(previous.source, saved) && previous.source?.clipKey === saved.clipKey
            && previous.source?.frame === saved.frame && previous.source?.retimeOffset === retimeOffset) return;
        timelineView = { scale, left, top, source: saved };
        projects?.saveTimelineView?.(project.id, timelineView);
    }

    async function leaveProject() {
        await fieldWrites;
        if (pending || pointEdits.busy) return;
        timeline?.saveView();
        return onBack();
    }

    function reportError(code, fallback = 'project-operation-failed', options) {
        return notify(text.errors[code] ?? text.errors[fallback], { type: 'error', ...options });
    }

    function failPreview(code) {
        previewUnavailable = true;
        reportError(code, 'preview-file-unavailable', { duration: code === 'plugin-restart-required' ? 0 : 8000 });
    }

    function dismissTimelineReview() {
        if (timelineReviewNotice) notifications.dismiss(timelineReviewNotice);
        timelineReviewNotice = undefined;
    }

    async function readEditor() {
        if (pending) return;
        pending = 'reading';
        try {
            const result = projects?.readEditor ? await projects.readEditor(project.id) : { error: 'plugin-restart-required' };
            if (result.error) {
                reportError(result.error);
                return;
            }
            voicePickerModel = result.value.voicePickerModel;
            timelineView = result.value.timelineView ?? null;
            syncEditor(result.value);
        } catch (failure) {
            reportError(requestError(failure, 'project-operation-failed'));
        } finally {
            pending = '';
        }
    }

    function syncEditor(value) {
        if (!sameSource(clip, value.source)) {
            dismissTimelineReview();
            clip = value.source;
        }
        const nextClips = value.clips ?? (value.source ? [{ ...value.source, clipKey: projectEvents.originalClip }] : []);
        if (JSON.stringify(clips) !== JSON.stringify(nextClips)) {
            dismissTimelineReview();
            clips = nextClips;
        }
        clipSequence = value.clipSequence === true;
        storedEvents = value.events;
        storedMarkers = value.markers ?? [];
        voices = value.preferredVoices ?? [];
        projectInstructions = value.voiceInstructions ?? [];
        glossary = value.glossary ?? '';
        outputBin = value.outputBin ?? null;
        deviceFrame = deviceFrames.normalizeDeviceFrame(value.frame);
        clickStyle = clickEventModel.normalizeClickStyle(value.clickStyle);
        cursor = cursorModel.normalizeCursor(value.cursor);
        clickAppearance = clickAppearanceModel.normalizeClickAppearance(value.clickAppearance);
        music = projectMusic.normalizeProjectMusic(value.music);
        sourceAudio = projectDucking.normalizeDucking(value.sourceAudio);
        output = projectOutput.normalizeProjectOutput(value.output);
        sourceHashes = value.sourceHashes ?? {};
        languages = projectLanguages.readProjectLanguages(value.languages);
        if (value.history) history = value.history;
        if (value.project) {
            if (timelineName === project.name.slice(0, 200)) timelineName = value.project.name.slice(0, 200);
            onRenamed(value);
        }
    }

    async function applyEdit(action, edit, dragPlayhead) {
        const errorOptions = action === 'commit' && edit?.kind === 'events' && edit.changes.some(({ expected, event }) =>
            expected?.point && event?.point && !samePoint(expected.point, event.point) && expected.frame === event.frame)
            ? { title: text.errors['point-save-failed'] } : undefined;
        const selectionAtStart = eventSelection;
        const markerAtStart = selectedMarker;
        const previousEvents = events;
        const previousClip = sequenceSource?.byFrame(frame);
        const previousFrame = frame - (previousClip?.source ?? 0);
        try {
            const result = projects?.edit ? await projects.edit(project.id, action, edit) : { error: 'plugin-restart-required' };
            if (result.error) {
                reportError(result.error, 'project-operation-failed', errorOptions);
                return false;
            }
            syncEditor(result.value);
            const applied = result.value.applied;
            if (applied?.kind === 'clips') {
                const nextClip = sequenceSource?.clips.find(({ clipKey }) => clipKey === previousClip?.clipKey);
                frame = nextClip ? nextClip.source + Math.min(nextClip.count - 1, previousFrame)
                    : Math.min(frame, Math.max(0, (sequenceSource?.count ?? 1) - 1));
                if (!nextClip) retimeOffset = 0;
                const remaining = new Set(storedEvents.map(({ id }) => id));
                eventSelection = eventSelection.filter((id) => remaining.has(id));
                if (!storedMarkers.some(({ id }) => id === selectedMarkerId)) selectedMarkerId = null;
            }
            if (applied?.kind === 'markers' || applied?.markers) {
                if (markerAtStart?.id === selectedMarkerId) {
                    if (!selectedMarker) selectedMarkerId = null;
                    else if (selectedMarker.frame !== markerAtStart.frame) placePlayhead(selectedMarker.frame);
                }
            }
            const narrationChanged = applied?.kind === 'events' && applied.changes.some(({ expected, event }) =>
                (event?.type === 'voiceover' || expected?.type === 'voiceover')
                && (!expected || !event || !sameEvent(expected, { ...event, frame: expected.frame, retimeOffset: expected.retimeOffset })));
            if (narrationChanged || ['clips', 'languages', 'instructions', 'glossary'].includes(applied?.kind)) {
                await readRecordings();
            }
            if (applied?.kind === 'events') {
                const change = (dragPlayhead?.group
                    ? applied.changes.find(({ id }) => id === dragPlayhead.anchorId) : null) ?? applied.changes[0];
                const previous = previousEvents.find(({ id }) => id === change.id);
                const next = events.find(({ id }) => id === change.id);
                const moved = previous && (previous.frame !== next?.frame || previous.retimeOffset !== next?.retimeOffset);
                if (next && dragPlayhead?.group) {
                    finishEventDrag(events.find(({ id }) => id === dragPlayhead.anchorId) ?? next, dragPlayhead, false);
                } else if (next && dragPlayhead) {
                    finishEventDrag(next, dragPlayhead, eventSelection === selectionAtStart && selectedMarker?.id === markerAtStart?.id);
                } else if (eventSelection === selectionAtStart && selectionAtStart.length < 2 && next && (!previous || (!selectedMarker && moved))) {
                    selectEvent(next);
                    const addedZoomOut = action === 'commit' && !previous && isZoom(next) && next.scale === minZoomScale;
                    if (!addedZoomOut) jumpToEvent(next);
                }
                const deleted = new Set(applied.changes.filter(({ event }) => !event).map(({ id }) => id));
                if (eventSelection.some((id) => deleted.has(id))) eventSelection = eventSelection.filter((id) => !deleted.has(id));
            }
            return true;
        } catch (failure) {
            reportError(requestError(failure, 'project-operation-failed'), 'project-operation-failed', errorOptions);
            return false;
        }
    }

    async function sourcePicked(source) {
        showPicker = false;
        if (source) {
            if (clip && source.poolId !== clip.poolId) reportError('source-changed');
            else await changeClips([...clips, { ...source, clipKey: crypto.randomUUID() }]);
        }
        await tick();
        clipButton.focus();
    }

    async function changeClips(next) {
        await finishKeyboardStep();
        await fieldWrites;
        await pendingWrite;
        preview?.pause();
        return commitEdit({ kind: 'clips', expected: clips, clips: next });
    }

    function moveClip(key, target) {
        const source = clips.find(({ clipKey }) => clipKey === key);
        const index = clips.findIndex(({ clipKey }) => clipKey === target);
        if (!source || index < 0 || key === target) return;
        const next = clips.filter(({ clipKey }) => clipKey !== key);
        next.splice(index, 0, source);
        void changeClips(next);
    }

    function closeClips(focus) {
        showClips = false;
        if (focus) clipButton.focus();
    }

    async function changeOutputBin(bin) {
        await fieldWrites;
        await pendingWrite;
        if (JSON.stringify(outputBin) !== JSON.stringify(bin)) await commitEdit({ kind: 'output-bin', expected: outputBin, bin });
    }

    function editDeviceFrame(field, value) {
        fieldWrites = fieldWrites.then(async () => {
            await pendingWrite;
            if (deviceFrame[field] === value) return true;
            const frame = deviceFrames.normalizeDeviceFrame({ ...deviceFrame, [field]: value });
            if (deviceFrame[field] === frame[field]) return true;
            return commitEdit({ kind: 'device-frame', expected: deviceFrame, frame });
        });
        return fieldWrites;
    }

    async function finishFrameColor(value) {
        const { field, trigger } = frameColorField;
        frameColorField = null;
        if (value) await editDeviceFrame(field, value);
        await tick();
        trigger?.focus();
    }

    function editClickStyle(value) {
        fieldWrites = fieldWrites.then(async () => {
            await pendingWrite;
            return value === clickStyle || commitEdit({ kind: 'click-style', expected: clickStyle, clickStyle: value });
        });
        return fieldWrites;
    }

    function editCursor(field, value) {
        fieldWrites = fieldWrites.then(async () => {
            await pendingWrite;
            if (cursor[field] === value) return true;
            return commitEdit({ kind: 'cursor', expected: cursor, cursor: { ...cursor, [field]: value } });
        });
        return fieldWrites;
    }

    function editClickAppearance(field, value) {
        fieldWrites = fieldWrites.then(async () => {
            await pendingWrite;
            if (clickAppearance[field] === value) return true;
            return commitEdit({ kind: 'click-appearance', expected: clickAppearance, clickAppearance: { ...clickAppearance, [field]: value } });
        });
        return fieldWrites;
    }

    function editEventClickAppearance(id, field, value) {
        return editFields(id, (event) => ({
            appearance: { ...event.appearance, [field]: value === clickAppearance[field] ? undefined : value },
        }));
    }

    function applyClickToAll() {
        fieldWrites = fieldWrites.then(async () => {
            await pendingWrite;
            return commitChanges(events.filter(hasClickOverride).map((event) => ({
                id: event.id, expected: event, event: { ...event, style: undefined, appearance: undefined },
            })));
        });
        return fieldWrites;
    }

    function editSourceAudio(field, value) {
        fieldWrites = fieldWrites.then(async () => {
            await pendingWrite;
            const next = projectDucking.normalizeDucking({ ...sourceAudio, [field]: value });
            if (JSON.stringify(next) === JSON.stringify(sourceAudio)) return true;
            return commitEdit({ kind: 'source-audio', expected: sourceAudio, sourceAudio: next });
        });
        return fieldWrites;
    }

    function editMusic(field, value) {
        fieldWrites = fieldWrites.then(async () => {
            await pendingWrite;
            const next = projectMusic.normalizeProjectMusic({ ...music, [field]: value });
            if (JSON.stringify(next) === JSON.stringify(music)) return true;
            return commitEdit({ kind: 'music', expected: music, music: next });
        });
        return fieldWrites;
    }

    function editOutput(field, value) {
        fieldWrites = fieldWrites.then(async () => {
            await pendingWrite;
            const next = projectOutput.normalizeProjectOutput({ ...output, [field]: value });
            if (JSON.stringify(next) === JSON.stringify(output)) return true;
            return commitEdit({ kind: 'output', expected: output, output: next });
        });
        return fieldWrites;
    }

    async function finishProjectMediaPicker(source) {
        const { mode, field, trigger } = projectMediaPicker;
        projectMediaPicker = null;
        if (source) {
            if (mode === 'bins') await changeOutputBin(source);
            else if (mode === 'audio') await editMusic('source', source);
            else await editOutput(field, source);
        }
        await tick();
        trigger.focus();
    }

    async function applyHistory(action) {
        await fieldWrites;
        if (pending || dialogOpen) return;
        if (!(action === 'undo' ? history.canUndo : history.canRedo)) return;
        pending = 'editing';
        try {
            await applyEdit(action);
        } finally {
            pending = '';
        }
    }

    async function shortcut(event) {
        if (event.target?.closest?.('.notifications')) return;
        const action = shortcutAction(event, platform, shortcuts);
        if (!action || dialogOpen) return;
        if (action === 'holdSnap') {
            event.preventDefault();
            timeline?.holdSnap(shortcutKey(event));
            return;
        }
        if (action === 'revealEvent') {
            event.preventDefault();
            if (!heldRevealKey && !event.repeat) {
                heldRevealKey = shortcutKey(event);
                revealUsedForDrag = Boolean(timeline?.isDraggingEvent());
                timeline?.setDragFollow(true);
            }
            return;
        }
        if (timeline?.isDraggingEvent()) return;
        if (action === 'undo' || action === 'redo') {
            event.preventDefault();
            await finishKeyboardStep();
            await applyHistory(action);
            return;
        }
        if (action === 'selectAtPlayhead') {
            event.preventDefault();
            if (pending || marqueeSelection) return;
            await finishKeyboardStep();
            const match = nextEventAtPlayhead(visibleEvents, timelineClock, frame, retimeOffset, voiceoverDurations, selected);
            if (match) selectEvent(match);
            return;
        }
        if (action === 'removeEvent') {
            if (!selectedMarker && !eventSelection.length) return;
            event.preventDefault();
            if (selectedMarker) await removeMarker();
            else await removeEvents();
            return;
        }
        if (action === 'previousEvent' || action === 'nextEvent') {
            if (!inspection) return;
            event.preventDefault();
            await navigateEvent(action === 'previousEvent' ? 'previous' : 'next');
            return;
        }
        if (action === 'togglePlayback') {
            if (!clock) return;
            event.preventDefault();
            if (!event.repeat) {
                await finishKeyboardStep();
                await preview?.togglePlayback();
            }
            return;
        }
        if (!clock) return;
        event.preventDefault();
        const key = shortcutKey(event);
        switch (action) {
            case 'previousFrame': step(key, -1); break;
            case 'nextFrame': step(key, 1); break;
            case 'previousSecond': step(key, -1, true); break;
            case 'nextSecond': step(key, 1, true); break;
            default:
                await finishKeyboardStep();
                if (!clock) return;
                if (action === 'previousStop' || action === 'nextStop') {
                    if (pending || !timelineClock) return;
                    const target = timeline?.navigationTarget(action === 'previousStop' ? -1 : 1);
                    if (target) placePlayhead(target.frame, true, target.retimeOffset);
                }
                else if (action === 'firstFrame') {
                    const first = timelineClock.anchorAt(0);
                    seek(first.frame, true, first.retimeOffset);
                }
                else if (action === 'lastFrame') {
                    const last = timelineClock.anchorAt(timelineClock.duration);
                    seek(last.frame, true, last.retimeOffset);
                }
                else if (action === 'toggleMarker') await changeMarkers();
                else if (action === 'toggleSnap') onToggleSnapping(!snapping);
                else await timeline?.zoom(action);
        }
    }

    function shortcutKey(event) {
        return event.code || event.key.toLowerCase();
    }

    async function changeMarkers(all = false) {
        await finishKeyboardStep();
        await fieldWrites;
        await pendingWrite;
        if (pending || dialogOpen || (all ? !visibleMarkers.length : !clock || !keptFrame(frame))) return;
        const existing = markers.find((marker) => marker.frame === frame);
        const next = all ? markers.filter((marker) => !visibleMarkers.includes(marker)) : existing ? markers.filter((marker) => marker !== existing)
            : [...markers, makeMarker(crypto.randomUUID(), frame)];
        await commitEdit({ kind: 'markers', expected: markers, markers: next });
    }

    async function scanSourceScenes() {
        await finishKeyboardStep();
        await fieldWrites;
        await pendingWrite;
        const source = activeClip;
        const scannedMedia = source?.media ?? media;
        if (!active || pending || dialogOpen || !scannedMedia || !clock || !timelineClock || clock.count < 2) return;
        preview?.pause();
        const { url } = scannedMedia;
        const timing = source?.clock ?? clock;
        const firstFrame = source ? 0 : timelineClock.anchorAt(0).frame;
        const lastFrame = source ? timing.count - 1 : timelineClock.anchorAt(timelineClock.duration).frame;
        const origin = timing.mediaTime(0);
        const first = timing.mediaTime(firstFrame);
        const last = timing.seekTime(lastFrame);
        const controller = new AbortController();
        const { signal } = controller;
        sceneScan = { controller, stage: 'scan', value: 0 };
        try {
            const times = await detectScenes(url, { start: first, end: last }, signal, (stage, value) => {
                sceneScan = { controller, stage, value };
            });
            if (!active || signal.aborted || (activeClip?.media ?? media)?.url !== url) return;
            const frames = times.filter(Number.isFinite).map((time) => timing.nearestFrame(time - origin))
                .filter((frame) => frame > 0).map((frame) => frame + (source?.source ?? 0));
            const existing = new Set(markers.map(({ frame }) => frame));
            const found = [...new Set(frames)].filter((frame) => !existing.has(frame) && keptFrame(frame)).map((frame) => makeMarker(crypto.randomUUID(), frame));
            const added = found.length;
            if (!added) {
                notify(text.sceneScan.empty);
                return;
            }
            sceneScan = { controller, stage: 'save', value: 100 };
            await commitEdit({ kind: 'markers', expected: markers, markers: [...markers, ...found] });
        } catch {
            if (active && !signal.aborted) reportError('scene-scan-failed');
        } finally {
            if (active) {
                await tick();
                await sceneProgress?.close();
                sceneScan = null;
            }
        }
    }

    function seek(target, reveal = true, offset = 0) {
        if (!clock) return;
        if (!selected?.point && !containsFrame(inspection, clock.clampFrame(target))) deselect();
        placePlayhead(target, reveal, offset);
    }

    function placePlayhead(target, reveal = true, offset = 0) {
        if (!clock) return;
        preview?.pause();
        const clamped = clock.clampFrame(target);
        const anchor = !keptFrame(clamped) && !containsFrame(expandedCut, clamped) && playbackClock?.picture
            ? playbackClock.nearestAnchor(playbackClock.position(clamped))
            : { frame: clamped, retimeOffset: offset };
        frame = anchor.frame;
        retimeOffset = anchor.retimeOffset;
        if (reveal) void timeline?.reveal();
    }

    function selectEvent(event) {
        retimeDraft = null;
        selectedMarkerId = null;
        eventSelection = [event.id];
    }

    function selectEvents(ids) {
        retimeDraft = null;
        marqueeSelection = null;
        selectedMarkerId = null;
        eventSelection = ids;
    }

    function selectAndJumpToEvent(event) {
        selectEvent(event);
        jumpToEvent(event);
    }

    function startEventDrag(followable) {
        preview?.pause();
        if (!heldRevealKey) return false;
        revealUsedForDrag = true;
        return followable;
    }

    function finishEventDrag(event, playhead, select = true) {
        if (select) selectEvent(event);
        if (!timelineClock) return;
        const anchor = draggedPlayheadAnchor(timelineClock, timelineClock.eventPosition(event), playhead, { frame, retimeOffset });
        placePlayhead(anchor.frame, false, anchor.retimeOffset);
        movePreview = null;
    }

    function selectMarker(marker, reveal = true) {
        retimeDraft = null;
        eventSelection = [];
        selectedMarkerId = marker.id;
        if (clock && marker.frame < clock.count) placePlayhead(marker.frame, reveal);
    }

    async function navigateEvent(direction) {
        await finishKeyboardStep();
        await fieldWrites;
        await pendingWrite;
        const neighbor = (selectedMarker ? markerNeighbors : neighbors)[direction];
        if (!pending && neighbor) {
            if (selectedMarker) selectMarker(neighbor);
            else selectAndJumpToEvent(neighbor);
        }
    }

    async function revealEvent() {
        await finishKeyboardStep();
        if (revealAnchor) placePlayhead(revealAnchor.frame, true, revealAnchor.retimeOffset);
    }

    function jumpToEvent(event) {
        if (timelineClock && event.frame < timelineClock.count) {
            const anchor = timelineClock.nearestAnchor(timelineClock.eventPosition(event));
            placePlayhead(anchor.frame, true, anchor.retimeOffset);
        }
    }

    function deselect() {
        retimeDraft = null;
        eventSelection = [];
        selectedMarkerId = null;
    }

    function playbackFrame(current, offset = 0) {
        if (!marqueeSelection && selectedIds.size < 2 && !selected?.point && !isCut(inspection) && !containsFrame(inspection, current)) deselect();
        frame = current;
        retimeOffset = offset;
        void timeline?.reveal();
    }

    function step(key, direction, seconds = false) {
        if (pending) return;
        clearTimeout(keyboardTimer);
        arrowsDown.add(key);
        if (!keyboardStep) {
            const anchor = inspection ? timelineClock.nearestAnchor(timelineClock.eventPosition(inspection)) : { frame, retimeOffset };
            keyboardStep = { clock, event: selected, marker: selectedMarker, ...anchor };
            preview?.pause();
        }
        const { event, marker } = keyboardStep;
        const delta = seconds ? direction : direction / timelineClock.fps;
        if (isRetime(event)) {
            stepRetime(keyboardStep, event, delta);
            return;
        }
        if (isZoom(event)) {
            stepZoom(keyboardStep, event, delta);
            return;
        }
        const origin = timelineClock.position(keyboardStep.frame, keyboardStep.retimeOffset);
        const targetTime = origin + delta;
        const target = timelineClock.picture || seconds ? timelineClock.nearestAnchor(targetTime)
            : { frame: keyboardStep.frame + direction, retimeOffset: 0 };
        let targetFrame = target.frame;
        if (marker || (event && !canOffsetEvent(event))) {
            if (!seconds && targetFrame === keyboardStep.frame) targetFrame += direction;
        }
        keyboardStep.frame = event ? shiftedFrame(event, targetFrame, clock.count, events)
            : marker ? shiftedMarkerFrame(marker, targetFrame, clock.count, markers, direction) : clock.clampFrame(targetFrame);
        keyboardStep.retimeOffset = keyboardStep.frame === target.frame && !marker && (!event || canOffsetEvent(event)) ? target.retimeOffset : 0;
        keyboardPreview = { frame: keyboardStep.frame, retimeOffset: keyboardStep.retimeOffset };
        timeline?.showKeyboardPosition(keyboardStep.frame, (event ?? marker)?.id, keyboardStep.retimeOffset);
    }

    function stepZoom(step, event, delta) {
        if (!zoomAxis) return;
        if (!step.gaps) {
            step.gaps = zoomMoveGaps(zoomAxis, event);
            step.time = timelineClock.eventPosition(event);
        }
        step.time = Math.max(0, Math.min(timelineClock.duration, step.time + delta));
        const placement = placeZoom(zoomAxis, step.gaps, event, step.time, 'start', step.gap);
        if (!placement) return;
        step.gap = placement.gap;
        step.zoom = { ...event, ...placement.edit };
        keyboardPreview = placement.edit;
        timeline?.showKeyboardPosition(step.zoom.frame, event.id, step.zoom.retimeOffset);
    }

    function stepRetime(step, event, delta) {
        if (!step.gaps) {
            const others = events.filter((other) => other.id !== event.id);
            step.gaps = createRetimePlacement(makeRetimeClock(others), others, event);
            step.time = timelineClock.eventPosition(event);
        }
        step.time = Math.max(0, Math.min(timelineClock.duration, step.time + delta));
        const placement = placeRetime(step.gaps, step.time, event, step.gap);
        if (!placement) return;
        const next = { ...event, ...placement.edit };
        const proposed = makeRetimeClock(events.map((other) => other.id === next.id ? next : other));
        if (!proposed) return;
        step.gap = placement.gap;
        step.retime = next;
        keyboardPreview = proposed.nearestAnchor(proposed.eventPosition(next));
        timeline?.showKeyboardRetime(next, proposed, keyboardPreview);
    }

    function clearRevealKey() {
        heldRevealKey = undefined;
        revealUsedForDrag = false;
        timeline?.setDragFollow(false);
    }

    function releaseShortcut(event) {
        const key = shortcutKey(event);
        timeline?.releaseSnap(key);
        if (key === heldRevealKey) {
            const reveal = inspection && !revealUsedForDrag && !timeline?.isDraggingEvent() && !dialogOpen && !hasEditFocus(event);
            clearRevealKey();
            if (reveal) void revealEvent();
        }
        if (!arrowsDown.delete(key) || arrowsDown.size) return;
        keyboardTimer = setTimeout(finishKeyboardStep, keyboardSettleMs);
    }

    function blurEditor() {
        clearRevealKey();
        void finishKeyboardStep();
    }

    async function finishKeyboardStep() {
        if (!keyboardStep) return;
        const final = keyboardStep;
        keyboardStep = undefined;
        clearTimeout(keyboardTimer);
        arrowsDown.clear();
        try {
            if (clock !== final.clock) return;
            if (isRetime(final.event)) {
                if (final.retime) await commitEvent(final.event, final.retime);
            } else if (isZoom(final.event)) {
                if (final.zoom) await commitEvent(final.event, final.zoom);
            } else if (final.event) await moveEvent(final.event, final.frame, final.retimeOffset);
            else if (final.marker) await moveMarker(final.marker, final.frame);
            else seek(final.frame, true, final.retimeOffset);
        } finally {
            if (!keyboardStep) {
                keyboardPreview = null;
                timeline?.clearKeyboardPosition();
            }
        }
    }

    async function moveEvent(event, target, offset = 0, dragPlayhead) {
        if (!clock || pending) return;
        const position = { frame: shiftedFrame(event, target, clock.count, events), retimeOffset: offset };
        const next = { ...event, ...position, retimeOffset: position.retimeOffset || undefined };
        if (!dragPlayhead && sameEvent(event, next)) {
            selectEvent(event);
            return;
        }
        await commitEvent(event, next, dragPlayhead);
    }

    async function moveEvents(changes, anchorId, playhead, originalEvents, originalClock, originalDurations, destination) {
        await fieldWrites;
        await pendingWrite;
        if (events !== originalEvents || timelineClock !== originalClock || voiceoverDurations !== originalDurations) {
            reportError('event-edit-conflict');
            return;
        }
        return commitChanges(changes, { ...playhead, group: true, anchorId }, destination.picture);
    }

    async function moveMarker(marker, target) {
        await fieldWrites;
        await pendingWrite;
        if (!clock || pending) return;
        const next = shiftedMarkerFrame(marker, target, clock.count, markers);
        if (next !== marker.frame && !await editMarker(marker.id, { frame: next })) return;
        const updated = markers.find(({ id }) => id === marker.id);
        if (updated) selectMarker(updated, false);
    }

    function editMarker(id, values) {
        fieldWrites = fieldWrites.then(async () => {
            await pendingWrite;
            const current = markers.find((marker) => marker.id === id);
            if (!current || Object.entries(values).every(([key, value]) => current[key] === value)) return false;
            if (values.frame !== undefined && (!clock || !keptFrame(values.frame) || markers.some((marker) => marker.id !== id && marker.frame === values.frame))) return false;
            const next = markers.map((marker) => marker === current ? { ...marker, ...values } : marker);
            return commitEdit({ kind: 'markers', expected: markers, markers: next });
        });
        return fieldWrites;
    }

    async function removeMarker() {
        const id = selectedMarkerId;
        await finishKeyboardStep();
        await fieldWrites;
        await pendingWrite;
        if (markers.some((marker) => marker.id === id)) {
            await commitEdit({ kind: 'markers', expected: markers, markers: markers.filter((marker) => marker.id !== id) });
        }
    }

    function commitEdit(edit, dragPlayhead) {
        if (pending) return false;
        if (clipSequence && edit.kind === 'markers') {
            const next = edit.markers.map((marker) => storeSequenceItem(marker, grid, clock.fps));
            if (next.some((marker) => !marker)) {
                reportError('timeline-event-outside-source');
                return false;
            }
            edit = { ...edit, expected: storedMarkers, markers: next };
        }
        pending = 'editing';
        pendingWrite = applyEdit('commit', edit, dragPlayhead).finally(() => {
            pending = '';
            pendingWrite = undefined;
        });
        return pendingWrite;
    }

    function commitChanges(changes, dragPlayhead, destination = grid) {
        if (clipSequence) {
            const next = [];
            for (const change of changes) {
                const displayed = events.find(({ id }) => id === change.id) ?? null;
                if (!sameEvent(displayed, change.expected)) {
                    reportError('event-edit-conflict');
                    return false;
                }
                const previous = storedEvents.find(({ id }) => id === change.id) ?? null;
                const event = change.event && storeSequenceItem(change.event, destination, clock.fps, previous, change.expected);
                if (change.event && !event) {
                    reportError('timeline-event-outside-source');
                    return false;
                }
                next.push({ id: change.id, expected: previous, event });
            }
            changes = next;
        }
        if (changes.length) return commitEdit({ kind: 'events', changes }, dragPlayhead);
    }

    function commitEvent(previous, next, dragPlayhead) {
        if (sameEvent(previous, next)) {
            if (dragPlayhead) finishEventDrag(next, dragPlayhead);
            return;
        }
        return commitChanges([{ id: (next ?? previous).id, expected: previous, event: next }], dragPlayhead);
    }

    function savePoint(id, change) {
        const previous = fieldWrites;
        fieldWrites = pointEdits.save(id, change, async () => {
            await previous;
            await pendingWrite;
            return !pending;
        });
        return fieldWrites;
    }

    function editFields(id, change, dragPlayhead) {
        if (change.point && Object.keys(change).length === 1) return savePoint(id, change.point);
        fieldWrites = fieldWrites.then(async () => {
            await pendingWrite;
            const event = events.find((entry) => entry.id === id);
            if (!event) return;
            const values = typeof change === 'function' ? change(event) : change;
            const next = { ...event, ...values };
            if (values.frame !== undefined && values.frame !== event.frame && !Object.hasOwn(values, 'retimeOffset')) {
                delete next.retimeOffset;
                if (!isCut(next) && !keptFrame(values.frame)) {
                    reportError('timeline-cut-start');
                    return false;
                }
                if (isZoom(event) && playbackClock.retimed) Object.assign(next,
                    editOutputZoom(playbackClock, events, event, playbackClock.position(values.frame)));
            }
            if (isCut(next) && !isCut(event)) {
                const clip = grid?.byFrame?.(next.frame);
                const limit = retimeSourceLimits(next, events, clip?.sourceEnd ?? clock.count, clip?.source);
                if (next.frame < limit.first || limit.maxDuration < 1) {
                    reportError('timeline-cut-overlap');
                    return false;
                }
                next.durationFrames = Math.min(next.durationFrames, limit.maxDuration);
            }
            if (isRetime(next) && next.mode !== event.mode && isFreeze(next) && next.holdOrder === undefined) {
                const holds = events.filter((other) => other.id !== id && isFreeze(other) && other.frame === next.frame);
                if (holds.length) next.holdOrder = Math.max(...holds.map((hold) => hold.holdOrder ?? 0)) + 1;
            }
            if (values.point) next.point = { ...event.point, ...values.point };
            return commitEvent(event, next, dragPlayhead);
        });
        return fieldWrites;
    }

    function previewScale(id, scale) {
        if (scale === null) {
            if (scaleDraft?.id === id) scaleDraft = null;
        } else {
            scaleDraft = { id, scale };
        }
    }

    function makeScaleControl(event) {
        if (!isZoom(event)) return null;
        return {
            scale: event.scale, min: minZoomScale, max: maxGestureScale,
            preview: scaleDraft?.id === event.id ? scaleDraft.scale : null,
            onPreview: (scale) => previewScale(event.id, scale),
            onChange: (scale) => editFields(event.id, { scale }),
        };
    }

    function resizeEvent(event, trim, dragPlayhead) {
        return editFields(event.id, trim, dragPlayhead);
    }

    async function removeEvents() {
        const ids = new Set(eventSelection);
        await finishKeyboardStep();
        await fieldWrites;
        await pendingWrite;
        return commitChanges(events.filter(({ id }) => ids.has(id))
            .map((expected) => ({ id: expected.id, expected, event: null })));
    }

    function createRetimeVariant({ mode }) {
        if (!retimeDraft || !clock || mode !== 'cut' || !keptFrame(retimeDraft.frame)) return false;
        const event = { ...retimeDraft, mode };
        const clip = grid?.byFrame?.(event.frame);
        const { first, maxDuration } = retimeSourceLimits(event, events, clip?.sourceEnd ?? clock.count, clip?.source);
        if (event.frame < first || maxDuration < 1) {
            reportError(maxDuration < 1 ? 'timeline-cut-empty' : 'timeline-cut-overlap');
            return false;
        }
        event.durationFrames = framesForDuration(clock, event.frame, 2, maxDuration);
        return commitEvent(null, event);
    }

    function addEvent(type) {
        if (!timelineClock || !raster || pending || !keptFrame(frame) || (type === zoomType && !newZoom)) return;
        preview?.pause();
        const id = crypto.randomUUID();
        const anchor = timelineClock.nearestAnchor(timelineClock.position(frame, retimeOffset));
        const base = { id, type, frame, ...(canOffsetEvent({ type }) && anchor.retimeOffset ? { retimeOffset: anchor.retimeOffset } : {}) };
        if (type === retimeType) {
            const event = { ...base, mode: 'slowdown', durationFrames: 1, durationMs: freezeLimits.initial, speed: clipSpeed.initial };
            const clip = grid?.byFrame?.(event.frame);
            const { first, maxDuration } = retimeSourceLimits(event, events, clip?.sourceEnd ?? clock.count, clip?.source);
            if (frame < first || maxDuration < 1 || frame >= clock.count) {
                deselect();
                retimeDraft = event;
                return;
            }
            event.durationFrames = framesForDuration(clock, frame, 2, maxDuration);
            void commitEvent(null, event);
            return;
        }
        if (type === 'voiceover') {
            void commitEvent(null, {
                ...base, text: '',
                voice: readVoiceRef(availableVoices[0]) ?? undefined,
                instructionId: (projectInstructions[0] ?? appInstructions[0])?.id,
            });
            return;
        }
        const center = { x: Math.floor(raster.width / 2), y: Math.floor(raster.height / 2) };
        if (type === 'click') {
            void commitEvent(null, { ...base, variant: 'single', point: center });
            return;
        }
        if (type === zoomType && newZoom) {
            void commitEvent(null, { ...base, ...newZoom, point: newZoom.point ?? center, easing: zoomEasing });
        }
    }

    async function openTimelineDialog() {
        await fieldWrites;
        await pendingWrite;
        if (!active || !clip || pending || dialogOpen || buildBlocked) return;
        dismissTimelineReview();
        preview?.pause();
        const request = ++timelineDialogRequest;
        showTimelineDialog = true;
        timelineSelection = {};
        timelineHistory = [];
        timelineHistoryError = '';
        timelineHistoryLoading = true;
        try {
            const result = await resolve?.getTimelineBuildHistory?.(project.id, clip.poolId, clip.id);
            if (request !== timelineDialogRequest) return;
            timelineHistory = result?.value ?? [];
            timelineHistoryError = result?.error ?? (result ? '' : 'plugin-restart-required');
        } catch (failure) {
            if (request === timelineDialogRequest) timelineHistoryError = requestError(failure, 'timeline-create-failed');
        } finally {
            if (request === timelineDialogRequest) {
                timelineHistoryLoading = false;
                if (timelineHistoryError) reportError(timelineHistoryError, 'timeline-create-failed');
            }
        }
    }

    function finishTimelineDialog({ action, value }) {
        showTimelineDialog = false;
        timelineDialogRequest += 1;
        if (action === 'confirm') void createTimeline(clip, value.trim(), {
            projectId: project.id, mode: timelineMode, locale: language, remove: [...timelineRemovals],
        });
    }

    function renameProject(value) {
        const name = projectNames.displayName(value);
        return name && name !== project.name ? commitEdit({ kind: 'name', expected: project.name, name }) : false;
    }

    function saveVoices(next) {
        return commitEdit({ kind: 'voices', expected: voices, voices: next });
    }

    async function rememberVoiceModel(modelId) {
        voicePickerModel = modelId;
        try {
            const result = await projects.saveVoicePickerModel(project.id, modelId);
            if (result.error) reportError(result.error);
        } catch (failure) {
            reportError(requestError(failure, 'project-operation-failed'));
        }
    }

    function addPreferredVoice(selection) {
        showVoicePicker = false;
        if (!selection) return;
        const model = voiceModels.find(({ id }) => id === selection.modelId);
        if (!model) return;
        const voice = { modelId: model.id, voiceId: selection.voice.id, label: selection.voice.label, modelLabel: model.label };
        if (projectVoiceKeys.has(voiceKey(voice))) return;
        if (confirmedCatalogs[model.id]) {
            confirmedCatalogs = { ...confirmedCatalogs, [model.id]: new Set([...confirmedCatalogs[model.id], voice.voiceId]) };
        }
        return saveVoices([...voices, voice]);
    }

    function removePreferredVoice(voice) {
        return saveVoices(voices.filter((item) => voiceKey(item) !== voiceKey(voice)));
    }

    function assignAllVoices(voice) {
        if (!availableKeys.has(voiceKey(voice))) return;
        const next = readVoiceRef(voice);
        return commitChanges(events.filter((event) => event.type === 'voiceover' && voiceKey(event.voice) !== voiceKey(voice))
            .map((event) => ({ id: event.id, expected: event, event: { ...event, voice: next } })));
    }

    function saveInstructions(instructions) {
        return commitEdit({ kind: 'instructions', expected: projectInstructions, instructions });
    }

    function finishLanguagePicker(code) {
        showLanguagePicker = false;
        if (code && availableLanguages.some(({ id }) => id === code)) {
            return commitEdit({ kind: 'languages', expected: languages, languages: [...languages, code] });
        }
    }

    function removeLanguage({ id }) {
        if (languages.length > 1 && languages.includes(id)) {
            return commitEdit({ kind: 'languages', expected: languages, languages: languages.filter((code) => code !== id) });
        }
    }

    function makePrimary({ id }) {
        if (languages.includes(id) && id !== languages[0]) {
            return commitEdit({ kind: 'languages', expected: languages, languages: [id, ...languages.filter((code) => code !== id)] });
        }
    }

    function finishInstructionEditor(entry) {
        const previous = instructionEditor.entry;
        instructionEditor = null;
        if (!entry || (previous?.name === entry.name && previous.body === entry.body)) return;
        return saveInstructions(previous
            ? projectInstructions.map((item) => item.id === entry.id ? entry : item)
            : [...projectInstructions, entry]);
    }

    function assignAllInstructions(entry) {
        return commitChanges(events.filter((event) => event.type === 'voiceover' && event.instructionId !== entry.id)
            .map((event) => ({ id: event.id, expected: event, event: { ...event, instructionId: entry.id } })));
    }

    async function finishPublish({ action }) {
        const entry = publishInstruction;
        publishInstruction = null;
        if (action !== 'yes') return;
        pending = 'publishing';
        try {
            const result = await ai?.publishVoiceInstruction(entry);
            if (result?.value) {
                aiOptions = result.value;
                void readRecordings();
            } else {
                notify(instructionText.publishFailed, { type: 'error' });
            }
        } catch {
            notify(instructionText.publishFailed, { type: 'error' });
        } finally {
            pending = '';
        }
    }

    const instructionActions = {
        onAdd: () => instructionEditor = { entry: null },
        onEdit: (entry) => instructionEditor = { entry },
        onRemove: (entry) => saveInstructions(projectInstructions.filter(({ id }) => id !== entry.id)),
        onApply: assignAllInstructions,
        onPublish: (entry) => { publishInstruction = entry; },
    };

    async function createTimeline(source, name, request) {
        await fieldWrites;
        await pendingWrite;
        if (!active || pending || dialogOpen || !sameSource(source, clip) || !name || buildBlocked) return;
        dismissTimelineReview();
        timelineProgress = { stage: 'preparing' };
        pending = 'creating';
        let result;
        try {
            result = resolve?.createTimeline
                ? await resolve.createTimeline(source.poolId, source.id, name, request, (progress) => {
                    if (active) timelineProgress = progress;
                })
                : { error: 'plugin-restart-required' };
        } catch (failure) {
            result = { error: requestError(failure, 'timeline-create-failed'), details: [failure.message] };
        } finally {
            await tick();
            await timelineProgressDialog?.close();
            timelineProgress = null;
            pending = '';
        }
        if (!active) return;
        if (result.error) {
            reportError(result.error, 'timeline-create-failed', { duration: 0, details: [
                `${name} · ${request.mode}`, result.error, ...(result.details ?? []),
            ] });
        } else if (result.value?.voiceoverReview) {
            const { issues, approval } = result.value.voiceoverReview;
            const detail = issues.slice(0, 30).map(({ frame, language: code, code: reason }) =>
                `${text.eventFrame(frame + 1)} · ${languageNames.of(code)} · ${narrationErrors[reason] ?? narrationErrors['project-operation-failed']}`);
            if (issues.length > detail.length) detail.push(text.buildMoreIssues(issues.length - detail.length));
            timelineReviewNotice = notify(text.buildVoiceoverReview(issues.length), {
                title: text.build, type: 'warning', duration: 0, details: detail,
                actions: [{ label: dialogs.cancel },
                    { label: text.narration.translation.title, run: () => void openNarrationDialog(null, issues[0]) },
                    { label: text.buildSkipVoiceovers, primary: true,
                    run: () => void createTimeline(source, name, { ...request, voiceoverApproval: approval }) }],
            });
        } else if (!result.value?.names?.length) {
            reportError('plugin-restart-required');
        } else {
            const { names, cleanupWarning, skippedVoiceovers } = result.value;
            if (cleanupWarning || skippedVoiceovers) {
                notify(text.created(names.join(', ')), { type: 'warning', duration: 0, details: [
                    ...(skippedVoiceovers ? [text.buildSkippedVoiceovers(skippedVoiceovers)] : []),
                    ...(cleanupWarning ? [text.buildCleanupWarning] : []),
                ] });
            }
        }
    }

</script>

<svelte:window onkeydown={shortcut} onkeyup={releaseShortcut} onblur={blurEditor} onpagehide={() => timeline?.saveView()}
    onpointerdowncapture={finishKeyboardStep} />
<svelte:document onfocusin={syncShortcutContext} onfocusout={() => queueMicrotask(syncShortcutContext)} />

<main class="editor">
    <header class="editor-header">
        <div class="project-heading">
            <button bind:this={back} class="button secondary back" type="button" disabled={Boolean(pending) || pointEdits.busy}
                onclick={leaveProject} aria-label={backLabel} title={backLabel}>
                <span aria-hidden="true">←</span> <span class="back-text">{text.projects}</span>
            </button>
        </div>
        <div class="clip-controls">
            <div class="clip-list-anchor">
                <button bind:this={clipButton} class="button secondary clip-button" disabled={Boolean(pending)} type="button"
                    aria-expanded={showClips} onclick={() => { preview?.pause(); showClips = !showClips; }}
                    title={text.clipList.title}>{text.clip}</button>
                {#if showClips}
                    <ClipList {clips} text={text.clipList} anchor={clipButton} disabled={Boolean(pending)} onClose={closeClips}
                        onAdd={() => { showClips = false; showPicker = true; }} onMove={moveClip}
                        onRemove={(key) => changeClips(clips.filter(({ clipKey }) => clipKey !== key))} />
                {/if}
            </div>
            <div class="history">
                <button class="button secondary" type="button" disabled={!history.canUndo || Boolean(pending)}
                    aria-label={text.undo} title={shortcutTitle(text.undo, 'undo', platform, shortcuts)}
                    aria-keyshortcuts={shortcutAria('undo', platform, shortcuts)} onclick={() => applyHistory('undo')}><HistoryIcon /></button>
                <button class="button secondary" type="button" disabled={!history.canRedo || Boolean(pending)}
                    aria-label={text.redo} title={shortcutTitle(text.redo, 'redo', platform, shortcuts)}
                    aria-keyshortcuts={shortcutAria('redo', platform, shortcuts)} onclick={() => applyHistory('redo')}><HistoryIcon redo /></button>
            </div>
            <div class="history">
                <button class="button secondary" type="button" aria-label={aiText.shortcuts.title} title={aiText.shortcuts.title}
                    aria-haspopup="dialog" onclick={() => { preview?.pause(); showShortcutHelp = true; }}>
                    <ActionIcon type="keyboard" />
                </button>
            </div>
        </div>
        <div class="output-actions">
            <button class="button secondary" class:recording-problems={recordingWarnings.size > 0} type="button"
                disabled={!narrationEventsInOrder.length || Boolean(pending)}
                title={recordingWarnings.size ? text.narration.translation.recordingsNeedAttention : undefined}
                aria-label={recordingWarnings.size
                    ? `${text.narration.translation.title} · ${text.narration.translation.recordingsNeedAttention}` : undefined}
                onclick={() => openNarrationDialog()}>
                {#if recordingWarnings.size}<ActionIcon type="warning" />{/if}
                {text.narration.translation.title}
            </button>
            <span title={buildBlocked ? text.errors['timeline-voiceover-overflow'] : undefined}>
                <button class="button primary build-timeline" disabled={!clip || Boolean(pending) || buildBlocked} type="button"
                    onclick={openTimelineDialog}>
                    {pending === 'creating' ? text.creating : text.build}
                </button>
            </span>
        </div>
    </header>

    {#snippet eventsPane()}
        <EventList events={visibleEvents} {selectedIds} {clock} {text} {warnings} canAdd={Boolean(clock && raster && !pending && keptFrame(frame))} canAddZoom={Boolean(newZoom)} {aiReady}
            onAdd={addEvent} onSelect={selectEvent} onDeselect={deselect} />
    {/snippet}
    {#snippet previewPane()}
        <SourcePreview bind:this={preview} projectName={project.name} clip={activeClip ?? clip} media={clipSequence ? activeClip?.media : media}
            sources={sequenceSource?.clips} {clock} timelineClock={playbackClock} scrubClock={timelineClock}
            frame={previewAnchor.frame} retimeOffset={previewAnchor.retimeOffset} {text} indexPending={clipSequence ? clipMediaPending : indexPending}
            {display} {raster} {selectedRaster} {platform} {shortcuts} selected={!movePreview && !keyboardPreview ? displayedSelection : null}
            {events} {visibleEvents} {clickStyle} {clickAppearance} {showEffectsPreview} {onTogglePreview} {scaleControl} editing={Boolean(pending) && !pointEdits.busy}
            {recordings} primaryLanguage={languages[0]} audioSettings={aiOptions?.audio} loadAudio={loadNarrationAudio}
            loading={clipSequence ? clipMediaPending : previewLoading} unavailable={previewUnavailable}
            onDuration={(duration) => mediaDuration = duration} onSeek={seek}
            onGeometry={(size) => display = size} onPoint={savePoint}
            onPlaybackFrame={playbackFrame} />
    {/snippet}
    {#snippet inspectorPane()}
        {#if selectedMarker}
            {@const inspecting = selectedMarker}
            <EventInspectorPanel event={inspecting} title={text.markerTitle} removeLabel={text.removeSelectedMarker}
                previousLabel={text.previousMarker} nextLabel={text.nextMarker} neighbors={markerNeighbors}
                {text} {platform} {shortcuts} {canReveal} busy={Boolean(pending)}
                onNavigate={navigateEvent} onReveal={revealEvent} onRemove={removeMarker}>
                {#key inspecting.id}
                    <MarkerInspector marker={inspecting} {clock} {text}
                        onEdit={(values) => editMarker(inspecting.id, values)}
                        onMove={(target) => moveMarker(inspecting, target)} />
                {/key}
            </EventInspectorPanel>
        {:else if selected?.type === 'click'}
            {@const inspecting = displayedSelection}
            <EventInspectorPanel event={inspecting} {neighbors} {text} {platform} {shortcuts} {canReveal} busy={Boolean(pending)}
                section={clickInspectorTab}
                onNavigate={navigateEvent} onReveal={revealEvent} onRemove={removeEvents}>
                {#snippet toolbar()}
                    <IconTabs id={clickInspectorId} label={text.clickAppearance.click} tabs={clickInspectorTabs}
                        selected={clickInspectorTab} onSelect={(tab) => clickInspectorTab = tab} />
                {/snippet}
                {#key inspecting.id}
                    {#each clickInspectorTabs as tab (tab.id)}
                        <div role="tabpanel" id={`${clickInspectorId}-panel-${tab.id}`}
                            aria-labelledby={`${clickInspectorId}-tab-${tab.id}`} hidden={clickInspectorTab !== tab.id} tabindex="0">
                            {#if clickInspectorTab === tab.id}
                                {#if tab.id === 'click'}
                                    <ClickInspector event={inspecting} {dialogs} {clock} raster={selectedRaster} {text} disabled={Boolean(pending)}
                                        onEdit={(values) => editFields(inspecting.id, values)} />
                                {:else}
                                    <ClickAppearanceFields {text} style={inspecting.style} disabled={Boolean(pending)}
                                        values={clickAppearanceModel.resolveClickAppearance(inspecting, clickAppearance)}
                                        inherited={text.clickStyle.inherited(text.clickStyle.options[clickStyle])}
                                        onStyle={(style) => editFields(inspecting.id, { style })}
                                        onChange={(field, value) => editEventClickAppearance(inspecting.id, field, value)} />
                                    {#if hasClickOverride(inspecting)}
                                        <button class="button secondary reset-click" type="button" disabled={Boolean(pending)}
                                            onclick={() => editFields(inspecting.id, { style: undefined, appearance: undefined })}>
                                            {text.clickAppearance.reset}
                                        </button>
                                    {/if}
                                {/if}
                            {/if}
                        </div>
                    {/each}
                {/key}
            </EventInspectorPanel>
        {:else if selected}
            {@const inspecting = displayedSelection}
            <EventInspectorPanel event={inspecting} {neighbors} {text} {platform} {shortcuts} {canReveal} busy={Boolean(pending)}
                duration={eventDurationLabel(inspecting, isZoom(inspecting) ? timelineClock : clock,
                    playbackClock?.fps ?? media?.fps, voiceoverDurations.get(inspecting.id))}
                onNavigate={navigateEvent} onReveal={revealEvent} onRemove={removeEvents}>
                {#key inspecting.id}
                    {#if isZoom(inspecting)}
                        <ZoomInspector event={inspecting} {events} clock={playbackClock?.retimed ? playbackClock : clock} raster={selectedRaster} {text}
                            onEdit={(values) => editFields(inspecting.id, values)}
                            onScalePreview={(scale) => previewScale(inspecting.id, scale)} />
                    {:else if isRetime(inspecting)}
                        <RetimeInspector event={inspecting} {events} {clock} {text} busy={Boolean(pending)}
                            onEdit={(values) => editFields(inspecting.id, values)} />
                    {:else}
                        <NarrationInspector event={inspecting} {clock} {text} {voices} {availableKeys} busy={Boolean(pending)}
                            {projectInstructions} {appInstructions} {instructionText}
                            languages={selectedLanguages} {recordings} audioSettings={aiOptions?.audio} narrationText={text.narration.generation}
                            loadAudio={loadNarrationAudio}
                            onRegenerate={(id, code) => openNarrationDialog({ id, language: code })}
                            onEdit={(values) => editFields(inspecting.id, values)} />
                    {/if}
                {/key}
            </EventInspectorPanel>
        {:else if retimeDraft}
            <EditorPanel title={text.eventTypes.retime}>
                <RetimeInspector event={retimeDraft} {events} {clock} {text} busy={Boolean(pending)}
                    choosing onEdit={createRetimeVariant} />
            </EditorPanel>
        {:else if selectedIds.size > 1}
            <EventInspectorPanel title={text.selectedEventsCount(selectedIds.size)} removeLabel={text.removeSelectedEvents}
                {text} {platform} {shortcuts} busy={Boolean(pending || marqueeSelection)} onRemove={removeEvents} />
        {:else}
            <ProjectInspector name={project.name} {text} {voices} {availableKeys} busy={Boolean(pending)}
                selectedTab={projectInspectorTab} onSelectTab={onProjectInspectorTabChange}
                {deviceFrame} onEditFrame={editDeviceFrame} onChooseFrameColor={(field, trigger) => frameColorField = { field, trigger }}
                {output} onEditOutput={editOutput}
                onChooseOutputMedia={(field, trigger) => projectMediaPicker = { mode: 'background', field, trigger }}
                {cursor} onCursor={editCursor}
                {clickStyle} {clickAppearance} canApplyClick={events.some(hasClickOverride)}
                onClickStyle={editClickStyle} onClickAppearance={editClickAppearance} onApplyClick={applyClickToAll}
                {sourceAudio} onEditSourceAudio={editSourceAudio}
                {music} onEditMusic={editMusic} onChooseMusic={(trigger) => projectMediaPicker = { mode: 'audio', trigger }}
                onRename={renameProject} onAdd={() => showVoicePicker = true}
                {outputBin} onChooseBin={(trigger) => projectMediaPicker = { mode: 'bins', trigger }}
                onClearBin={() => changeOutputBin(null)}
                defaultVoice={availableVoices[0]} onDefault={(voice) => saveVoices(prioritizeVoice(voices, voice))}
                onApply={assignAllVoices} onRemove={removePreferredVoice}
                instructions={projectInstructions} {instructionText} {instructionActions}
                {glossary} onGlossary={changeGlossary} onPrimary={makePrimary}
                languages={selectedLanguages} canAddLanguage={availableLanguages.length > 0}
                onAddLanguage={() => showLanguagePicker = true} onRemoveLanguage={removeLanguage}
                canApplyInstruction={events.some(({ type }) => type === 'voiceover')} />
        {/if}
    {/snippet}

    {#snippet timelinePane()}
        {#key clipSequence ? 'sequence' : media?.url}
            <SourceTimeline bind:this={timeline} {clip} {media} {display} clock={timelineClock} {frame} {retimeOffset} {text} {platform} {shortcuts}
                sources={sequenceSource?.clips}
                initialView={timelineView} onRestorePlayhead={restoreTimelinePlayhead} onSaveView={saveTimelineView}
                events={visibleEvents} allEvents={events} {makeRetimeClock} {canMoveRetimedGroup} markers={visibleMarkers} canAddMarker={keptFrame(frame)} {snapping} {selectedIds} {selectedMarker} warnings={timelineWarnings} {voiceoverDurations} busy={Boolean(pending)}
                onToggleMarker={() => changeMarkers()} onClearMarkers={() => changeMarkers(true)}
                canScanScenes={Boolean((activeClip?.media ?? media) && (activeClip?.count ?? clock?.count) > 1)} onScanScenes={scanSourceScenes}
                {editorLayout} onTrackHeights={(changes) => onLayoutChange({ ...editorLayout, ...changes })}
                onToggleSnap={() => onToggleSnapping(!snapping)} onDragStart={startEventDrag}
                onMovePreview={(target, offset = 0) => movePreview = target === null ? null : { frame: target, retimeOffset: offset }}
                onSelectMarker={selectMarker} onMoveMarker={moveMarker}
                onSeek={placePlayhead} onSelect={selectEvent} onSelectEvents={selectEvents}
                onSelectionPreview={(ids) => marqueeSelection = ids} onDeselect={deselect}
                onMove={moveEvent} onMoveGroup={moveEvents} onResize={resizeEvent} />
        {/key}
    {/snippet}
    <EditorWorkspace layout={editorLayout} {onLayoutChange} {text} {eventsPane} {previewPane} {inspectorPane} {timelinePane} />
</main>

{#if showShortcutHelp}
    <ShortcutHelpDialog text={aiText.shortcuts} closeLabel={dialogs.close} {platform} {shortcuts}
        errors={aiText.errors} saveShortcuts={ai?.saveShortcuts} onSaved={onShortcuts}
        onDismiss={() => showShortcutHelp = false} />
{/if}

{#if sceneScan}
    <ProgressDialog bind:this={sceneProgress} caption={text.sceneScan.title} message={text.sceneScan[sceneScan.stage]}
        value={sceneScan.value} {language}
        abort={sceneScan.stage === 'save' ? undefined : { label: text.sceneScan.abort, action: () => sceneScan.controller.abort() }} />
{/if}

{#if timelineProgress}
    <ProgressDialog bind:this={timelineProgressDialog} caption={text.build} message={text.buildProgress[timelineProgress.stage]}
        step={timelineProgress.total > 1 ? `${timelineProgress.current}/${timelineProgress.total}` : undefined}
        detail={timelineProgress.name} {language} />
{/if}

{#if showPicker}
    <SourceClipDialog editorId={project.id} {resolve} {text} closeLabel={dialogs.close}
        {requestError} onResult={sourcePicked} />
{:else if projectMediaPicker}
    {@const { mode, field } = projectMediaPicker}
    <SourceClipDialog editorId={project.id} {resolve} {text} closeLabel={dialogs.close} {mode} currentBin={outputBin}
        currentMedia={mode === 'audio' ? music.source : output[field]} mediaText={text.output[field]}
        {requestError} onResult={finishProjectMediaPicker} />
{:else if frameColorField}
    <FrameColorDialog title={text.deviceFrame[frameColorField.field]} value={deviceFrame[frameColorField.field]}
        projectColors={deviceFrames.deviceFrameColors.map((field) => deviceFrame[field])}
        tab={frameColorTab} onTabChange={onFrameColorTabChange}
        text={text.deviceFrame.colorDialog} labels={dialogs} onResult={finishFrameColor} />
{:else if showTimelineDialog}
    <StandardDialog kind="text" title={text.build} textLabel={text.timelineName} labels={dialogs}
        confirmLabel={timelineRemovals.length ? text.confirmBuildReplace : text.confirmBuild} maxlength={200}
        disabled={!timelineName.trim() || timelineHistoryLoading || Boolean(timelineHistoryError)} closeOnDim
        bind:value={timelineName} onResult={finishTimelineDialog}>
        {#snippet fields()}
            <label class="build-mode">
                <span>{text.buildMode}</span>
                <select bind:value={timelineMode}>
                    {#each outputModes as mode (mode)}
                        <option value={mode}>{text.buildModes[mode].title}</option>
                    {/each}
                </select>
            </label>
            <p class="build-detail">{text.buildModes[timelineMode].detail}</p>
            {#if timelineHistory.length}
                <fieldset class="build-previous">
                    <legend>{text.buildPrevious}</legend>
                    {#each timelineHistory as previous (previous.id)}
                        <label>
                            <input type="checkbox" checked={timelineRemovals.includes(previous.id)}
                                onchange={(event) => timelineSelection[previous.id] = event.currentTarget.checked}>
                            <span>{previous.name}</span>
                        </label>
                    {/each}
                </fieldset>
            {/if}
        {/snippet}
    </StandardDialog>
{:else if showVoicePicker}
    <VoicePicker api={ai} models={voiceModels} initialModelId={pickerModelId(voiceModels, voicePickerModel, availableVoices[0], aiOptions?.speechModelId)}
        onModelChange={rememberVoiceModel} {language} isAdded={(modelId, voiceId) => projectVoiceKeys.has(voiceKey({ modelId, voiceId }))}
        audioSettings={aiOptions?.audio} text={aiText} closeLabel={dialogs.close} onResult={addPreferredVoice} />
{:else if instructionEditor}
    <InstructionEditor entry={instructionEditor.entry} text={instructionText} labels={dialogs}
        saveLabel={aiText.save} onResult={finishInstructionEditor} />
{:else if publishInstruction}
    <StandardDialog kind="question" title={instructionText.publish} message={instructionText.publishQuestion(publishInstruction.name)}
        labels={dialogs} closeOnDim onResult={finishPublish} />
{:else if showLanguagePicker}
    <ProjectLanguagePicker options={availableLanguages} text={text.projectLanguages} labels={dialogs} {language}
        onResult={finishLanguagePicker} />
{:else if showTranslations}
    <VoiceoverTranslationsDialog api={ai} {projects} projectId={project.id} events={narrationEventsInOrder}
        languages={selectedLanguages} {sourceHashes} {glossary} {recordings} audioSettings={aiOptions?.audio} {language}
        text={text.narration.translation} audioText={text.narration.generation} errors={narrationErrors} labels={dialogs}
        initialSelection={showTranslations} frameLabel={text.eventFrame}
        generating={Boolean(generation)} onGenerate={startNarration} loadAudio={loadNarrationAudio}
        onSave={saveNarrationTexts} onDismiss={() => showTranslations = null} />
{/if}

{#if generation}
    <VoiceoverGenerationDialog api={projects} projectId={project.id} mode={generation.mode} target={generation.target}
        events={narrationEventsInOrder} languages={selectedLanguages} {language}
        text={text.narration.generation} errors={narrationErrors} onDone={finishNarration} />
{/if}

<style>
    .reset-click { margin-block-start: 8px; min-height: 31px; padding: 4px 8px; font-size: 12px; }
    .build-mode { display: grid; gap: 7px; color: var(--text); font-size: 13px; font-weight: 600; }
    .build-mode select {
        width: 100%;
        min-height: 40px;
        padding: 8px;
        border: 1px solid var(--border-strong);
        border-radius: var(--radius-control);
        background: var(--canvas);
        color: var(--text);
        font: 14px system-ui, sans-serif;
    }
    .build-detail { margin: -5px 0 0; color: var(--muted); font-size: 13px; }
    .build-previous {
        display: grid;
        min-width: 0;
        margin: 0;
        padding: 9px;
        gap: 6px;
        border: 1px solid var(--border);
        border-radius: var(--radius-control);
    }
    .build-previous legend { padding: 0 4px; font-size: 13px; }
    .build-previous label { display: flex; align-items: start; gap: 6px; cursor: pointer; }
    .build-previous label span { min-width: 0; overflow-wrap: anywhere; }

    .editor {
        display: grid;
        grid-template-rows: auto minmax(0, 1fr);
        height: 100dvh;
        overflow: hidden;
        gap: 10px;
        padding: 10px clamp(10px, 1.15vw, 22px) 12px;
    }


    .project-heading, .clip-controls {
        display: flex;
        align-items: center;
        min-width: 0;
        gap: 10px;
    }

    .clip-list-anchor { position: relative; }

    .editor-header {
        display: grid;
        grid-template-columns: minmax(0, 1fr) max-content minmax(0, 1fr);
        align-items: center;
        gap: 10px;
        padding-block-end: 10px;
        border-bottom: 1px solid var(--border);
    }

    .project-heading .button, .history { flex: none; }
    .history { display: flex; gap: 4px; padding-inline-start: 10px; border-inline-start: 1px solid var(--border-strong); }
    .history .button { width: 35px; padding: 0; font-size: 18px; line-height: 1; }
    .button { min-height: 36px; padding: 5px 11px; font-size: 13px; }
    .output-actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 6px; }
    .button.recording-problems { color: var(--surface); border-color: var(--error-text); background: var(--error-text); }
    .button.recording-problems:hover:enabled { background: color-mix(in srgb, var(--error-text) 88%, var(--surface)); }
    .recording-problems :global(svg) { flex: none; width: 18px; height: 18px; }

    @media (max-width: 680px) {
        .editor-header { grid-template-columns: max-content minmax(0, 1fr); }
        .clip-controls { grid-column: 2; grid-row: 1; justify-self: end; }
        .output-actions { grid-column: 1 / -1; grid-row: 2; }
    }

    @media (max-width: 430px) {
        .project-heading { gap: 6px; }
        .editor-header .back-text { display: none; }
    }

    @media (max-height: 520px) {
        .editor { gap: 6px; padding-block: 6px; }
        .editor-header { padding-block-end: 6px; gap: 5px 10px; }
    }
    @media (max-width: 430px) and (max-height: 520px) {
        .button { min-height: 28px; }
    }
</style>
