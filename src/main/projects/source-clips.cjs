const { isDeepStrictEqual } = require('node:util');
const { ProjectError, isRecord } = require('./files.cjs');
const { originalClip, isClipKey } = require('../../project-event.cjs');
const { readMarkers } = require('../../project-markers.cjs');

function sourceClip(value) {
    if (!isRecord(value)) return null;
    const { poolId, id, name, projectName, duration, resolution } = value;
    if (![poolId, id, name].every((part) => typeof part === 'string' && part.length > 0 && part.length <= 2048)) return null;
    return {
        poolId, id, name,
        projectName: typeof projectName === 'string' ? projectName.slice(0, 2048) : '',
        duration: typeof duration === 'string' ? duration.slice(0, 256) : '',
        resolution: typeof resolution === 'string' ? resolution.slice(0, 256) : '',
    };
}

function readClips(value) {
    if (!Array.isArray(value)) return null;
    const keys = new Set();
    const clips = [];
    for (const entry of value) {
        const source = sourceClip(entry);
        if (!source || !isClipKey(entry.clipKey) || keys.has(entry.clipKey)
            || (clips.length && source.poolId !== clips[0].poolId)) return null;
        clips.push({ ...source, clipKey: entry.clipKey });
        keys.add(entry.clipKey);
    }
    return clips;
}

function projectClips(inputs) {
    const clips = inputs?.sourceClips;
    if (clips !== undefined) {
        const read = readClips(clips);
        if (!read) throw new ProjectError('invalid-version');
        return read;
    }
    const source = sourceClip(inputs?.sourceClip);
    return source ? [{ ...source, clipKey: originalClip }] : [];
}

function clipFor(item, clips) {
    return clips.find(({ clipKey }) => clipKey === (item?.clipKey ?? originalClip));
}

function applyClipsEdit(record, edit, replay = false) {
    const current = projectClips(record.data.inputs);
    const clips = readClips(edit.clips);
    const expected = readClips(edit.expected);
    if (!clips || !isDeepStrictEqual(current, expected)) throw new ProjectError('source-edit-conflict');
    const previous = new Map(current.map((source) => [source.clipKey, source]));
    if (clips.some((source) => previous.has(source.clipKey) && !isDeepStrictEqual(previous.get(source.clipKey), source))) {
        throw new ProjectError('source-edit-conflict');
    }
    const events = record.data.events ?? [];
    const markers = readMarkers(record.data.markers) ?? [];
    const removed = {
        events: events.filter((event) => !clipFor(event, clips)),
        markers: markers.filter((marker) => !clipFor(marker, clips)),
    };
    const restored = replay ? edit.restored : undefined;
    if (restored?.events.some((event) => !clipFor(event, clips))
        || restored?.markers.some((marker) => !clipFor(marker, clips))) throw new ProjectError('invalid-event');
    const legacy = record.data.inputs?.sourceClips === undefined;
    const nextLegacy = replay && edit.legacy === true;
    record.data.inputs = { ...record.data.inputs };
    delete record.data.inputs.sourceClip;
    if (nextLegacy) {
        delete record.data.inputs.sourceClips;
        if (clips.length) record.data.inputs.sourceClip = sourceClip(clips[0]);
    } else {
        record.data.inputs.sourceClips = clips;
    }
    record.data.events = [...events.filter((event) => clipFor(event, clips)), ...(restored?.events ?? [])];
    record.data.markers = [...markers.filter((marker) => clipFor(marker, clips)), ...(restored?.markers ?? [])];
    if (!readMarkers(record.data.markers)) {
        throw new ProjectError('invalid-event');
    }
    return { kind: 'clips', expected: current, clips, removed, expectedLegacy: legacy, legacy: nextLegacy };
}

module.exports = { originalClip, sourceClip, projectClips, clipFor, applyClipsEdit };
