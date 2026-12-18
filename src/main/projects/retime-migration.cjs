const { createHash } = require('node:crypto');
const { isRetime, isFreeze, retimeType, readRetimeEvent, sameRetimeEvent, validateRetimeSequence } = require('../../retime-event.cjs');

const legacyRetime = (event) => isRetime(event) && event.type !== retimeType;

function splitId(id, frame) {
    const hash = createHash('sha256').update(`screenflow-retime:${id}:${frame}`).digest('hex');
    return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-5${hash.slice(13, 16)}-8${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
}

function migrateRetimeEvents(events) {
    if (!events.some(legacyRetime)) return { events, resetHistory: false };
    const converted = events.map((event) => legacyRetime(event) ? readRetimeEvent(event) ?? event : event);
    const holds = new Map();
    converted.forEach((event, index) => {
        if (!isFreeze(event)) return;
        if (!holds.has(event.frame)) holds.set(event.frame, []);
        holds.get(event.frame).push(index);
    });

    let resetHistory = false;
    for (const group of holds.values()) {
        // The old planner inserted same-frame freezes in event-list order.
        group.forEach((eventIndex, order) => {
            if (order > 0 && legacyRetime(events[eventIndex]) && converted[eventIndex].type === retimeType) {
                converted[eventIndex].holdOrder = order;
                resetHistory = true;
            }
        });
    }

    const cuts = [...holds.keys()].sort((a, b) => a - b);
    const migrated = converted.flatMap((event, index) => {
        if (!legacyRetime(events[index]) || event.type !== retimeType || isFreeze(event)) return [event];
        const end = event.frame + event.durationFrames;
        const interior = cuts.filter((frame) => event.frame < frame && frame < end);
        if (!interior.length) return [event];
        resetHistory = true;
        const edges = [event.frame, ...interior, end];
        return edges.slice(0, -1).map((frame, part) => ({
            ...event, id: part ? splitId(event.id, frame) : event.id, frame, durationFrames: edges[part + 1] - frame,
        }));
    });
    return { events: migrated, resetHistory };
}

function eventChanges(entry) {
    return Array.isArray(entry?.changes) ? entry.changes.filter(Boolean) : [];
}

function migrateRetimeHistory(history, events) {
    const hasLegacyEvents = (entry) => eventChanges(entry).some(({ expected, event }) => legacyRetime(expected) || legacyRetime(event));
    if (!history.entries.some(hasLegacyEvents)) {
        return history;
    }
    const entries = history.entries.map((entry) => hasLegacyEvents(entry) ? {
        ...entry,
        changes: eventChanges(entry).map((change) => {
            const { expected, event } = change;
            return {
                ...change, expected: legacyRetime(expected) ? readRetimeEvent(expected) : expected,
                event: legacyRetime(event) ? readRetimeEvent(event) : event,
            };
        }),
    } : entry);

    function validSequence(sequence, from, to) {
        const current = new Map(events.filter(isRetime).map((event) => [event.id, event]));
        for (const entry of sequence) {
            const changes = eventChanges(entry).filter((change) => isRetime(change[from]) || isRetime(change[to]));
            if (!changes.length) continue;
            for (const change of changes) {
                const expected = change[from];
                const actual = current.get(change.id);
                if (expected ? !actual || !sameRetimeEvent(expected, actual) : Boolean(actual)) return false;
                if (change[to]) current.set(change.id, change[to]);
                else current.delete(change.id);
            }
            if (validateRetimeSequence([...current.values()])) return false;
        }
        return true;
    }

    return validSequence(entries.slice(0, history.cursor).reverse(), 'event', 'expected')
        && validSequence(entries.slice(history.cursor), 'expected', 'event') ? { ...history, entries } : null;
}

module.exports = { migrateRetimeEvents, migrateRetimeHistory };
