const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { ProjectError, isRecord, replaceManifest } = require('./files.cjs');
const { readProject, manifestName, applyNameEdit } = require('./projects.cjs');
const { readVersion } = require('./versions.cjs');
const { readProjectLanguages } = require('../../project-languages.cjs');
const { applyGlossaryEdit, narrationChanges } = require('./narration-text.cjs');
const { applySourceEdit, applyEventEdit, applyVoicesEdit, applyInstructionsEdit, applyLanguagesEdit, applyMarkersEdit,
    applyOutputBinEdit, applyDeviceFrameEdit, applyMusicEdit, applySourceAudioEdit, applyOutputEdit,
    applyCursorEdit, applyClickStyleEdit, applyClickAppearanceEdit, editorData } = require('./editor.cjs');

const { migrateRetimeEvents, migrateRetimeHistory } = require('./retime-migration.cjs');
const { applyClipsEdit } = require('./source-clips.cjs');

const historyLimit = 1000;

function versionHistory(value) {
    if (!Array.isArray(value?.entries) || !Number.isSafeInteger(value.cursor)
        || value.cursor < 0 || value.cursor > value.entries.length) return { entries: [], cursor: 0 };
    const start = Math.max(0, value.cursor - historyLimit);
    const entries = value.entries.slice(start, start + historyLimit);
    const cursor = value.cursor - start;
    return { entries: entries.filter(({ kind }) => kind !== 'trim'),
        cursor: entries.slice(0, cursor).filter(({ kind }) => kind !== 'trim').length };
}

function result(project, version, history, applied) {
    const { entries, cursor } = history;
    return { ...editorData(version), name: project.name, history: { canUndo: cursor > 0, canRedo: cursor < entries.length }, applied };
}

async function load(directory, id, versionId) {
    const project = await readProject(directory);
    if (project.id !== id) throw new ProjectError('invalid-project');
    const version = await readVersion(directory, versionId);
    const allHistory = isRecord(project.editHistory) ? { ...project.editHistory } : {};
    const pending = project.pendingEdit;
    if (isRecord(pending) && typeof pending.revision === 'string') {
        const writtenVersion = pending.versionId === versionId ? version : await readVersion(directory, pending.versionId).catch((error) => {
            if (error.code === 'invalid-version') return null;
            throw error;
        });
        if (writtenVersion?.editorRevision === pending.revision) allHistory[pending.versionId] = pending.history;
    }
    delete project.pendingEdit;
    const storedEvents = version.data.events;
    const migrated = migrateRetimeEvents(Array.isArray(storedEvents) ? storedEvents : []);
    if (migrated.events !== storedEvents && Array.isArray(storedEvents)) version.data.events = migrated.events;
    const history = (migrated.resetHistory ? null : migrateRetimeHistory(versionHistory(allHistory[versionId]), migrated.events))
        ?? versionHistory();
    if (Object.hasOwn(allHistory, versionId)) allHistory[versionId] = history;
    return { project, version, allHistory, history };
}

function reverseChanges(changes) {
    return changes.map(({ id, expected, event }) => ({ id, expected: event, event: expected }));
}

function reverseEdit(edit) {
    if (edit?.kind === 'events' && Array.isArray(edit.changes)) {
        return { ...edit, changes: reverseChanges(edit.changes),
            ...(edit.markers ? { markers: reverseEdit(edit.markers) } : {}) };
    }
    if (edit?.kind === 'source') return { ...edit, source: edit.expected, expected: edit.source };
    if (edit?.kind === 'clips') return { kind: 'clips', clips: edit.expected, expected: edit.clips,
        restored: edit.removed, legacy: edit.expectedLegacy };
    if (edit?.kind === 'name') return { ...edit, name: edit.expected, expected: edit.name };
    if (edit?.kind === 'voices') return { ...edit, voices: edit.expected, expected: edit.voices };
    if (edit?.kind === 'instructions') return { ...edit, instructions: edit.expected, expected: edit.instructions };
    if (edit?.kind === 'languages') return { ...edit, languages: edit.expected, expected: edit.languages,
        changes: edit.changes ? reverseChanges(edit.changes) : undefined };
    if (edit?.kind === 'glossary') return { ...edit, glossary: edit.expected, expected: edit.glossary };
    if (edit?.kind === 'markers') return { ...edit, markers: edit.expected, expected: edit.markers };
    if (edit?.kind === 'output-bin') return { ...edit, bin: edit.expected, expected: edit.bin };
    if (edit?.kind === 'device-frame') return { ...edit, frame: edit.expected, expected: edit.frame };
    if (edit?.kind === 'music') return { ...edit, music: edit.expected, expected: edit.music };
    if (edit?.kind === 'source-audio') return { ...edit, sourceAudio: edit.expected, expected: edit.sourceAudio };
    if (edit?.kind === 'cursor') return { ...edit, cursor: edit.expected, expected: edit.cursor };
    if (edit?.kind === 'click-style') return { ...edit, clickStyle: edit.expected, expected: edit.clickStyle };
    if (edit?.kind === 'click-appearance') return { ...edit, clickAppearance: edit.expected, expected: edit.clickAppearance };
    if (edit?.kind === 'output') return { ...edit, output: edit.expected, expected: edit.output };
    throw new ProjectError('project-operation-failed');
}

async function readEditor(directory, id, versionId) {
    const { project, version, history } = await load(directory, id, versionId);
    return result(project, version, history);
}

async function editProject(directory, id, versionId, action, edit, validate) {
    const { project, version, allHistory, history } = await load(directory, id, versionId);
    const { entries, cursor } = history;
    if (action === 'undo' && cursor > 0) edit = reverseEdit(entries[cursor - 1]);
    else if (action === 'redo' && cursor < entries.length) edit = entries[cursor];
    else if (action === 'undo' || action === 'redo') return result(project, version, history);
    else if (action !== 'commit') throw new ProjectError('project-operation-failed');

    const before = validate && action === 'commit' ? editorData(version) : null;
    let applied;
    if (edit?.kind === 'name') applied = applyNameEdit(project, edit.expected, edit.name);
    else if (edit?.kind === 'source') applied = applySourceEdit(version, edit);
    else if (edit?.kind === 'clips') applied = applyClipsEdit(version, edit, action !== 'commit');
    else if (edit?.kind === 'events') {
        applied = applyEventEdit(version, edit.changes);
        if (action !== 'commit' && edit.markers) applied.markers = applyMarkersEdit(version, edit.markers);
    }
    else if (edit?.kind === 'voices') applied = applyVoicesEdit(version, edit);
    else if (edit?.kind === 'instructions') applied = applyInstructionsEdit(version, edit);
    else if (edit?.kind === 'languages') applied = applyLanguagesEdit(version, edit, action !== 'commit');
    else if (edit?.kind === 'glossary') applied = applyGlossaryEdit(version, edit);
    else if (edit?.kind === 'markers') applied = applyMarkersEdit(version, edit);
    else if (edit?.kind === 'output-bin') applied = applyOutputBinEdit(version, edit);
    else if (edit?.kind === 'device-frame') applied = applyDeviceFrameEdit(version, edit);
    else if (edit?.kind === 'music') applied = applyMusicEdit(version, edit);
    else if (edit?.kind === 'source-audio') applied = applySourceAudioEdit(version, edit);
    else if (edit?.kind === 'cursor') applied = applyCursorEdit(version, edit);
    else if (edit?.kind === 'click-style') applied = applyClickStyleEdit(version, edit);
    else if (edit?.kind === 'click-appearance') applied = applyClickAppearanceEdit(version, edit);
    else if (edit?.kind === 'output') applied = applyOutputEdit(version, edit);
    else if (edit?.kind === 'narration-texts' && action === 'commit') {
        applied = applyEventEdit(version, narrationChanges(edit, readProjectLanguages(version.data.settings?.languages)));
    }
    else throw new ProjectError('invalid-event');

    if (before) {
        const after = editorData(version);
        const relocation = await validate(before, after, applied);
        if (relocation?.changes.length) {
            const moved = applyEventEdit(version, relocation.changes).changes;
            const byId = new Map(applied.changes.map((change) => [change.id, change]));
            for (const change of moved) {
                const prior = byId.get(change.id);
                byId.set(change.id, prior ? { ...change, expected: prior.expected } : change);
            }
            applied.changes = [...byId.values()];
        }
        if (relocation && relocation.markers.some((marker, index) => marker.frame !== after.markers[index]?.frame)) {
            applied.markers = applyMarkersEdit(version, { expected: after.markers, markers: relocation.markers });
        }
    }
    if (version.data.inputs) delete version.data.inputs.trim;

    const next = action === 'commit'
        ? { entries: [...entries.slice(Math.max(0, cursor + 1 - historyLimit), cursor), applied], cursor: Math.min(cursor + 1, historyLimit) }
        : { entries, cursor: cursor + (action === 'undo' ? -1 : 1) };
    const effectiveProject = { ...project, editHistory: { ...allHistory, [versionId]: next } };
    const file = path.join(directory, manifestName);
    if (applied.kind === 'name') {
        await replaceManifest(file, effectiveProject);
    } else {
        // Record the intended history first. A matching version revision proves the edit reached disk.
        const revision = randomUUID();
        await replaceManifest(file, { ...project, editHistory: allHistory, pendingEdit: { versionId, revision, history: next } });
        await replaceManifest(path.join(directory, versionId, 'version.json'), { ...version, editorRevision: revision });
        try {
            await replaceManifest(file, effectiveProject);
        } catch (error) {
            console.warn('Editor history will be recovered from its pending record:', error.message);
        }
    }
    return result(effectiveProject, version, next, applied);
}

module.exports = { historyLimit, readEditor, editProject };
