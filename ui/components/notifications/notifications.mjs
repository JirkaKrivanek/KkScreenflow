import { writable } from 'svelte/store';

export function createNotifications({ visibleLimit = 3, pendingLimit = 6, after = setTimeout, cancel = clearTimeout } = {}) {
    const state = writable([]);
    const visible = [];
    const pending = [];
    const timers = new Map();
    let nextId = 0;

    function update() {
        while (visible.length < visibleLimit && pending.length) {
            const item = pending.shift();
            visible.push(item);
            if (item.duration) timers.set(item.id, after(() => dismiss(item.id), item.duration));
        }
        state.set([...visible]);
    }

    function dismiss(id) {
        const index = visible.findIndex((item) => item.id === id);
        if (index >= 0) {
            cancel(timers.get(id));
            timers.delete(id);
            visible.splice(index, 1);
        } else {
            const waiting = pending.findIndex((item) => item.id === id);
            if (waiting < 0) return;
            pending.splice(waiting, 1);
        }
        update();
    }

    function pin(id) {
        const index = visible.findIndex((item) => item.id === id);
        if (index < 0 || !visible[index].duration) return;
        cancel(timers.get(id));
        timers.delete(id);
        visible[index] = { ...visible[index], duration: 0 };
        update();
    }

    function show(message, { type = 'info', duration = type === 'error' ? 0 : 6500, title, details, actions, key } = {}) {
        if (!message) return;
        const dedupe = key ?? (!actions?.length && `${type}/${title ?? ''}/${message}/${details?.join('\n') ?? ''}`);
        const existing = dedupe && [...visible, ...pending].find((item) => item.key === dedupe);
        if (existing) return existing.id;
        const id = ++nextId;
        pending.push({ id, type, duration, title, message, details, actions, key: dedupe });
        update();
        if (pending.length > pendingLimit) pending.splice(0, pending.length - pendingLimit);
        return id;
    }

    return { subscribe: state.subscribe, show, dismiss, pin };
}

export const notifications = createNotifications();
export const notify = notifications.show;

const modalStack = writable([]);
export const notificationModals = { subscribe: modalStack.subscribe };

export function addNotificationModal(dialog) {
    modalStack.update((dialogs) => [...dialogs, dialog]);
    return () => modalStack.update((dialogs) => dialogs.filter((entry) => entry !== dialog));
}
