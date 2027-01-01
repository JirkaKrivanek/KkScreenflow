import { SvelteMap } from 'svelte/reactivity';

export function samePoint(a, b) {
    return a?.x === b.x && a?.y === b.y;
}

// Only the preview and inspector see unconfirmed coordinates. Conflict checks
// and Undo must always use the last version returned by the project store.
export function createPointEdits({ find, commit, failed }) {
    const pending = new SvelteMap();

    function display(event) {
        const point = event && pending.get(event.id);
        return point ? { ...event, point } : event;
    }

    async function save(id, change, ready) {
        const origin = find(id);
        if (!origin?.point) {
            failed();
            return false;
        }
        const point = { ...display(origin).point, ...change };
        pending.set(id, point);
        try {
            const available = await ready();
            const event = find(id);
            if (!available || !event?.point || event.clipKey !== origin.clipKey) {
                failed();
                return false;
            }
            if (samePoint(event.point, point)) return true;
            // Commit reports validation and storage errors with their specific cause.
            if (!await commit(event, { ...event, point })) return false;
            if (!samePoint(find(id)?.point, point)) {
                failed();
                return false;
            }
            return true;
        } catch {
            failed();
            return false;
        } finally {
            if (pending.get(id) === point) pending.delete(id);
        }
    }

    return { display, save, get busy() { return pending.size > 0; } };
}
