import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { get } from 'svelte/store';
import { createNotifications } from '../ui/components/notifications/notifications.mjs';

function fixture() {
    const timers = new Map();
    let next = 0;
    const service = createNotifications({ visibleLimit: 2, pendingLimit: 2,
        after(action) { timers.set(++next, action); return next; }, cancel: (id) => timers.delete(id) });
    return { service, timers };
}

test('notifications discard the oldest unseen item and preserve manually pinned visible reports', () => {
    const { service, timers } = fixture();
    const first = service.show('First');
    const second = service.show('Second', { type: 'error' });
    service.show('Discarded');
    const fourth = service.show('Fourth');
    const fifth = service.show('Fifth');
    assert.deepEqual(get(service).map(({ id }) => id), [first, second]);
    assert.equal(timers.size, 1);
    service.pin(first);
    assert.equal(timers.size, 0);
    assert.equal(get(service)[0].duration, 0);
    service.dismiss(second);
    assert.deepEqual(get(service).map(({ id }) => id), [first, fourth]);
    [...timers.values()][0]();
    assert.deepEqual(get(service).map(({ id }) => id), [first, fifth]);
});

test('identical errors are coalesced and a scoped action can be removed before its turn', () => {
    const { service } = fixture();
    const first = service.show('Failed', { type: 'error' });
    assert.equal(service.show('Failed', { type: 'error' }), first);
    const second = service.show('Check the input', { type: 'error' });
    const waiting = service.show('Continue?', { actions: [{ label: 'Continue' }] });
    service.dismiss(waiting);
    service.dismiss(first);
    assert.deepEqual(get(service).map(({ id }) => id), [second]);
});
