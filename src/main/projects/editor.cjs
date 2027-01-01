const { normalizeCursor, readCursor } = require('../../cursor.cjs');
const path = require('node:path');
const { ProjectError, isRecord, replaceManifest } = require('./files.cjs');
const { readVersion } = require('./versions.cjs');
const { isEventId, isClickStyle, normalizeClickStyle } = require('../../click-event.cjs');
const { normalizeClickAppearance, readClickAppearance } = require('../../click-appearance.cjs');
const { readEvent, sameEvent, validateZoomSequence } = require('../../project-event.cjs');
const { isRetime, validateRetimeSequence } = require('../../retime-event.cjs');
const { migrateRetimeEvents } = require('./retime-migration.cjs');
const { upgradeStoredZoom, usesOutputZooms } = require('../../zoom-event.cjs');
const { readPreferredVoices } = require('../../project-voices.cjs');
const { readInstructions } = require('../../voice-instructions.cjs');
const { isProjectLanguageList, readProjectLanguages } = require('../../project-languages.cjs');
const { isDeepStrictEqual } = require('node:util');
const { sourceFingerprint, glossaryText, swapPrimary } = require('./narration-text.cjs');
const { readMarkers } = require('../../project-markers.cjs');
const { readDeviceFrame, normalizeDeviceFrame } = require('../../device-frame.cjs');
const { readProjectMusic, normalizeProjectMusic } = require('../../project-music.cjs');
const { readDucking, normalizeDucking } = require('../../project-ducking.cjs');
const { readProjectOutput, normalizeProjectOutput } = require('../../project-output.cjs');
const { sourceClip, projectClips, clipFor } = require('./source-clips.cjs');

function outputBin(value) {
    if (!isRecord(value)) return null;
    const { poolId, id, name, path } = value;
    const part = (text) => typeof text === 'string' && text.length > 0 && text.length <= 2048;
    if (![poolId, id, name].every(part) || !Array.isArray(path) || !path.length || path.length > 64 || !path.every(part)) return null;
    return { poolId, id, name, path: [...path] };
}

function sourceAudioSettings(settings) {
    if (settings?.sourceAudio) return normalizeDucking(settings.sourceAudio);
    if (settings?.music?.ducking === true) {
        return normalizeDucking({ ...normalizeProjectMusic(settings.music), normalVolume: 0 });
    }
    return normalizeDucking();
}

function editorData(record) {
    const events = record.data.events;
    if (events !== undefined && !Array.isArray(events)) throw new ProjectError('invalid-version');
    const preferredVoices = readPreferredVoices(record.data.settings?.preferredVoices);
    const voiceInstructions = readInstructions(record.data.settings?.voiceInstructions);
    const languages = readProjectLanguages(record.data.settings?.languages);
    const editorEvents = migrateRetimeEvents(events ?? []).events.map(readEvent).filter(Boolean);
    const markers = readMarkers(record.data.markers) ?? [];
    const sourceHashes = Object.fromEntries(editorEvents.filter(({ type, translations }) => type === 'voiceover' && translations)
        .map(({ id, text }) => [id, sourceFingerprint(languages[0], text)]));
    const glossary = glossaryText(record.data.settings?.voiceGlossary);
    const destination = outputBin(record.data.settings?.outputBin);
    const clips = projectClips(record.data.inputs);
    return {
        source: clips[0] ? sourceClip(clips[0]) : null,
        ...(record.data.inputs?.sourceClips !== undefined ? { clips, clipSequence: true } : {}),
        hasEvents: Boolean(events?.length || markers.length),
        events: editorEvents,
        markers,
        languages,
        cursor: normalizeCursor(record.data.settings?.cursor),
        clickStyle: normalizeClickStyle(record.data.settings?.clickStyle),
        clickAppearance: normalizeClickAppearance(record.data.settings?.clickAppearance),
        frame: normalizeDeviceFrame(record.data.settings?.frame),
        music: normalizeProjectMusic(record.data.settings?.music),
        sourceAudio: sourceAudioSettings(record.data.settings),
        output: normalizeProjectOutput(record.data.settings?.output),
        ...(Object.keys(sourceHashes).length ? { sourceHashes } : {}),
        ...(glossary ? { glossary } : {}),
        ...(destination ? { outputBin: destination } : {}),
        ...(preferredVoices.length ? { preferredVoices } : {}),
        ...(voiceInstructions.length ? { voiceInstructions } : {}),
    };
}

function applyOutputBinEdit(record, { expected, bin }) {
    const current = outputBin(record.data.settings?.outputBin);
    const next = outputBin(bin);
    if ((!next && bin !== null) || (expected !== null && !outputBin(expected))) throw new ProjectError('invalid-output-bin');
    if (!isDeepStrictEqual(current, outputBin(expected))) throw new ProjectError('output-bin-conflict');
    record.data.settings = { ...record.data.settings, outputBin: next };
    return { kind: 'output-bin', expected: current, bin: next };
}

function applyDeviceFrameEdit(record, { expected, frame }) {
    const current = normalizeDeviceFrame(record.data.settings?.frame);
    const base = readDeviceFrame(expected);
    const next = readDeviceFrame(frame);
    if (!base || !next) throw new ProjectError('invalid-device-frame');
    if (!isDeepStrictEqual(current, base)) throw new ProjectError('device-frame-conflict');
    record.data.settings = { ...record.data.settings, frame: next };
    return { kind: 'device-frame', expected: current, frame: next };
}

function applyCursorEdit(record, { expected, cursor }) {
    const current = normalizeCursor(record.data.settings?.cursor);
    const next = readCursor(cursor);
    const previous = readCursor(expected);
    if (!next || !previous) throw new ProjectError('invalid-cursor');
    if (!isDeepStrictEqual(current, previous)) throw new ProjectError('cursor-conflict');
    record.data.settings = { ...record.data.settings, cursor: next };
    return { kind: 'cursor', expected: current, cursor: next };
}

function applyClickStyleEdit(record, { expected, clickStyle }) {
    const current = normalizeClickStyle(record.data.settings?.clickStyle);
    if (!isClickStyle(expected) || !isClickStyle(clickStyle)) throw new ProjectError('invalid-click-style');
    if (current !== expected) throw new ProjectError('click-style-conflict');
    record.data.settings = { ...record.data.settings, clickStyle };
    return { kind: 'click-style', expected: current, clickStyle };
}

function applyClickAppearanceEdit(record, { expected, clickAppearance }) {
    const current = normalizeClickAppearance(record.data.settings?.clickAppearance);
    const baseline = readClickAppearance(expected);
    const next = readClickAppearance(clickAppearance);
    if (!baseline || !next) throw new ProjectError('invalid-click-appearance');
    if (!isDeepStrictEqual(current, normalizeClickAppearance(baseline))) throw new ProjectError('click-appearance-conflict');
    const appearance = normalizeClickAppearance(next);
    record.data.settings = { ...record.data.settings, clickAppearance: appearance };
    return { kind: 'click-appearance', expected: current, clickAppearance: appearance };
}

function applyMusicEdit(record, { expected, music }) {
    const current = normalizeProjectMusic(record.data.settings?.music);
    const baseline = readProjectMusic(expected);
    const next = readProjectMusic(music);
    if (!baseline || !next) throw new ProjectError('invalid-project-music');
    if (!isDeepStrictEqual(current, baseline)) throw new ProjectError('project-music-conflict');
    const settings = record.data.settings;
    // Save any inherited settings before changing the music they were copied from.
    record.data.settings = { ...settings, sourceAudio: sourceAudioSettings(settings), music: next };
    return { kind: 'music', expected: current, music: next };
}

function applySourceAudioEdit(record, { expected, sourceAudio }) {
    const current = sourceAudioSettings(record.data.settings);
    const baseline = readDucking(expected);
    const next = readDucking(sourceAudio);
    if (!baseline || !next) throw new ProjectError('invalid-project-source-audio');
    if (!isDeepStrictEqual(current, baseline)) throw new ProjectError('project-source-audio-conflict');
    record.data.settings = { ...record.data.settings, sourceAudio: next };
    return { kind: 'source-audio', expected: current, sourceAudio: next };
}

function applyOutputEdit(record, { expected, output }) {
    const current = normalizeProjectOutput(record.data.settings?.output);
    const base = readProjectOutput(expected);
    const next = readProjectOutput(output);
    if (!base || !next) throw new ProjectError('invalid-project-output');
    if (!isDeepStrictEqual(current, base)) throw new ProjectError('project-output-conflict');
    record.data.settings = { ...record.data.settings, output: next };
    return { kind: 'output', expected: current, output: next };
}

function applyMarkersEdit(record, { expected, markers }) {
    const current = readMarkers(record.data.markers) ?? [];
    const baseline = readMarkers(expected);
    const next = readMarkers(markers);
    if (!baseline || !next || !isDeepStrictEqual(current, baseline)) throw new ProjectError('invalid-event');
    const clips = projectClips(record.data.inputs);
    if (next.some((marker) => !clipFor(marker, clips))) throw new ProjectError('missing-event-source');
    record.data.markers = next;
    return { kind: 'markers', expected: current, markers: next };
}

function applyLanguagesEdit(record, { expected, languages, changes }, useRecordedChanges = false) {
    if (!isProjectLanguageList(expected) || !isProjectLanguageList(languages)) throw new ProjectError('invalid-project-languages');
    const current = readProjectLanguages(record.data.settings?.languages);
    if (!isDeepStrictEqual(current, expected)) throw new ProjectError('project-languages-conflict');
    const edits = useRecordedChanges ? changes : current[0] !== languages[0]
        ? swapPrimary(editorData(record).events, current[0], languages[0]) : [];
    const applied = edits?.length ? applyEventEdit(record, edits).changes : [];
    record.data.settings = { ...record.data.settings, languages: [...languages] };
    return { kind: 'languages', expected: current, languages, ...(applied.length ? { changes: applied } : {}) };
}

function applyInstructionsEdit(record, edit) {
    if (!Array.isArray(edit.expected) || !Array.isArray(edit.instructions)) throw new ProjectError('invalid-voice-instructions');
    const current = readInstructions(record.data.settings?.voiceInstructions);
    const next = readInstructions(edit.instructions);
    if (next.length !== edit.instructions.length) throw new ProjectError('invalid-voice-instructions');
    if (!isDeepStrictEqual(current, readInstructions(edit.expected))) throw new ProjectError('voice-instructions-conflict');
    record.data.settings = { ...record.data.settings, voiceInstructions: next };
    return { kind: 'instructions', expected: current, instructions: next };
}

function applyVoicesEdit(record, edit) {
    if (!Array.isArray(edit.expected) || !Array.isArray(edit.voices)) throw new ProjectError('invalid-project-voices');
    const current = readPreferredVoices(record.data.settings?.preferredVoices);
    const next = readPreferredVoices(edit.voices);
    if (next.length !== edit.voices.length) throw new ProjectError('invalid-project-voices');
    if (!isDeepStrictEqual(current, readPreferredVoices(edit.expected))) throw new ProjectError('project-voices-conflict');
    record.data.settings = { ...record.data.settings, preferredVoices: next };
    return { kind: 'voices', expected: current, voices: next };
}

async function loadEditor(directory, versionId) {
    return editorData(await readVersion(directory, versionId));
}

async function saveSourceClip(directory, versionId, edit) {
    const record = await readVersion(directory, versionId);
    applySourceEdit(record, edit);
    await replaceManifest(path.join(directory, versionId, 'version.json'), record);
    return editorData(record);
}

function applySourceEdit(record, edit) {
    if (!isRecord(edit)) throw new ProjectError('invalid-version');
    if (record.data.inputs?.sourceClips !== undefined) throw new ProjectError('source-edit-conflict');
    const next = sourceClip(edit.source);
    if (!next && edit.source !== null) throw new ProjectError('invalid-version');
    const current = editorData(record);
    if ((current.source?.id ?? null) !== (edit.expected?.id ?? null)
        || (current.source?.poolId ?? null) !== (edit.expected?.poolId ?? null)) {
        throw new ProjectError('source-edit-conflict');
    }
    if (current.hasEvents && edit.allowExistingEvents !== true) throw new ProjectError('source-has-events');

    record.data.inputs = { ...record.data.inputs };
    if (next) record.data.inputs.sourceClip = next;
    else delete record.data.inputs.sourceClip;
    delete record.data.inputs.trim;
    return { kind: 'source', expected: current.source, source: next, allowExistingEvents: true };
}

async function saveEvent(directory, versionId, edit) {
    const record = await readVersion(directory, versionId);
    applyEventEdit(record, edit);
    await replaceManifest(path.join(directory, versionId, 'version.json'), record);
    return editorData(record);
}

function applyEventEdit(record, edit) {
    const changes = Array.isArray(edit) ? edit : [edit];
    const ids = new Set(changes.map((change) => change?.id));
    if (!changes.length || ids.size !== changes.length) throw new ProjectError('invalid-event');
    const current = editorData(record);
    const events = record.data.events = migrateRetimeEvents(record.data.events ?? []).events.map(upgradeStoredZoom);
    const clips = projectClips(record.data.inputs);
    const applied = changes.map((change) => applyEventChange(events, change, clips));
    const updated = editorData(record).events;
    // The Resolve clip's frame rate is available to the timeline editor and exporter, not this file operation.
    const zoomChanged = applied.some(({ event }) => event?.type === 'zoom');
    const retimeChanged = applied.some(({ expected, event }) => isRetime(expected) || isRetime(event));
    for (const clip of clips) {
        const items = updated.filter((event) => clipFor(event, [clip]));
        const retimeError = retimeChanged && validateRetimeSequence(items);
        const validation = retimeError || (zoomChanged && !usesOutputZooms(items) ? validateZoomSequence(items) : undefined);
        if (validation) throw new ProjectError(validation);
    }
    return { kind: 'events', changes: applied };
}

function applyEventChange(events, edit, clips) {
    if (!isRecord(edit) || !isEventId(edit.id)) throw new ProjectError('invalid-event');
    const expected = readEvent(edit.expected);
    const next = readEvent(edit.event);
    if ((!expected && edit.expected !== null) || (!next && edit.event !== null)
        || (expected && expected.id !== edit.id) || (next && next.id !== edit.id)
        || (expected && next && expected.type !== next.type)) {
        throw new ProjectError('invalid-event');
    }

    if (next && !clipFor(next, clips)) throw new ProjectError('missing-event-source');
    const index = events.findIndex((event) => event?.id === edit.id);
    const match = index === -1 ? null : readEvent(events[index]);
    if ((!match && index !== -1) || !sameEvent(expected, match)) {
        throw new ProjectError('event-edit-conflict');
    }
    if (index === -1) {
        if (next) events.push(next);
    } else if (next) {
        events[index] = isRetime(next) ? next : { ...events[index], ...next };
        if (!Object.hasOwn(next, 'retimeOffset')) delete events[index].retimeOffset;
        if (!Object.hasOwn(next, 'clipKey')) delete events[index].clipKey;
        if (!Object.hasOwn(next, 'outputDuration')) delete events[index].outputDuration;
        if (next.type === 'click') {
            if (!Object.hasOwn(next, 'showClick')) delete events[index].showClick;
            if (!Object.hasOwn(next, 'style')) delete events[index].style;
            if (!Object.hasOwn(next, 'appearance')) delete events[index].appearance;
        }
        if (next.type === 'voiceover') {
            for (const field of ['voice', 'instructionId', 'customInstructions', 'translations']) {
                if (!Object.hasOwn(next, field)) delete events[index][field];
            }
        }
    } else {
        events.splice(index, 1);
    }
    return { id: edit.id, expected, event: next };
}

module.exports = { editorData, loadEditor, saveSourceClip, saveEvent, applySourceEdit, applyEventEdit, applyVoicesEdit,
    applyInstructionsEdit, applyLanguagesEdit, applyMarkersEdit, applyOutputBinEdit, applyDeviceFrameEdit,
    applyMusicEdit, applySourceAudioEdit, applyOutputEdit, applyCursorEdit, applyClickStyleEdit, applyClickAppearanceEdit };
