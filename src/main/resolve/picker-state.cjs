const { randomUUID } = require('node:crypto');
const emptyView = { expanded: [], anchors: [], top: 0, left: 0, anchorOffset: 0 };

function strings(values, limit = Infinity) {
    if (!Array.isArray(values)) return [];
    return [...new Set(values.filter((value) => typeof value === 'string' && value.length <= 2048))].slice(0, limit);
}

function readView(value) {
    const position = (number) => Number.isFinite(number) ? Math.min(Math.max(0, number), 100_000_000) : 0;
    return {
        expanded: strings(value?.expanded),
        anchors: strings(value?.anchors, 13),
        top: position(value?.top),
        left: position(value?.left),
        anchorOffset: Number.isFinite(value?.anchorOffset) ? Math.min(64, Math.max(-64, value.anchorOffset)) : 0,
    };
}

function createPickerState(settings, key = 'media-pool-picker') {
    let active;

    return {
        open(editorId, poolId) {
            const previous = settings.read(key);
            const sameProject = previous?.editorId === editorId && previous.poolId === poolId;
            active = { editorId, poolId, token: randomUUID() };
            const view = sameProject ? readView(previous.view) : emptyView;
            if (!sameProject) settings.write(key, { editorId, poolId, view });
            return { token: active.token, view };
        },
        save(token, value) {
            if (!active || active.token !== token) return;
            const { editorId, poolId } = active;
            settings.write(key, { editorId, poolId, view: readView(value) });
        },
    };
}

module.exports = { createPickerState };
