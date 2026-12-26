const { isClipKey } = require('../../project-event.cjs');

function normalizeTimelineView(value) {
    if (!value || typeof value !== 'object') return null;
    const clamp = (number, min, max) => Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : min;
    const source = value.source;
    const validId = (id) => typeof id === 'string' && id.length > 0 && id.length <= 2048;
    const index = (number) => Number.isSafeInteger(number) && number >= 0 ? number : 0;
    return {
        scale: clamp(value.scale, 1, 32),
        left: clamp(value.left, 0, 1),
        top: clamp(value.top, 0, 100_000_000),
        source: validId(source?.id) && validId(source?.poolId) ? {
            id: source.id, poolId: source.poolId, frame: index(source.frame), retimeOffset: index(source.retimeOffset),
            ...(isClipKey(source.clipKey) ? { clipKey: source.clipKey } : {}),
        } : null,
    };
}

function createTimelineViewStore(settings) {
    let pending;
    let timer;
    const key = (projectId) => `timeline-view-${projectId}`;

    function flush() {
        clearTimeout(timer);
        if (!pending) return;
        const { projectId, view } = pending;
        pending = undefined;
        try {
            settings.write(key(projectId), view);
        } catch (error) {
            console.warn('Could not save timeline view:', error.message);
        }
    }

    return {
        read(projectId) {
            if (pending?.projectId === projectId) return pending.view;
            return normalizeTimelineView(settings.read(key(projectId)));
        },
        save(projectId, value) {
            const view = normalizeTimelineView(value);
            if (!view) return;
            if (pending && pending.projectId !== projectId) flush();
            pending = { projectId, view };
            clearTimeout(timer);
            timer = setTimeout(flush, 250);
        },
        flush,
    };
}

module.exports = { createTimelineViewStore };
