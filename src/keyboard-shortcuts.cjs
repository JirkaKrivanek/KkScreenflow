const defaultShortcuts = Object.freeze({
    undo: { key: 'z' },
    redo: { key: 'z', shift: true },
    previousFrame: { key: 'arrowleft' },
    nextFrame: { key: 'arrowright' },
    previousStop: { key: 'arrowup' },
    nextStop: { key: 'arrowdown' },
    previousSecond: { key: 'arrowleft', shift: true },
    nextSecond: { key: 'arrowright', shift: true },
    firstFrame: { key: 'home' },
    lastFrame: { key: 'end' },
    previousEvent: { key: 'arrowleft', primary: true },
    nextEvent: { key: 'arrowright', primary: true },
    selectAtPlayhead: { key: 'r' },
    revealEvent: { key: 'e' },
    zoomIn: { key: 'i' },
    zoomOut: { key: 'o' },
    zoomFit: { key: 'f' },
    toggleMarker: { key: 'm' },
    toggleSnap: { key: 's', shift: true },
    holdSnap: { key: 's' },
    removeEvent: { key: 'delete', aliases: ['backspace'], repeat: false },
    togglePlayback: { key: ' ', aliases: ['spacebar'] },
});

const contextualShortcuts = Object.freeze({
    numberUp: { key: 'arrowup', scopes: ['number'] },
    numberDown: { key: 'arrowdown', scopes: ['number'] },
    numberUpFast: { key: 'arrowup', shift: true, scopes: ['number'] },
    numberDownFast: { key: 'arrowdown', shift: true, scopes: ['number'] },
    dividerLeft: { key: 'arrowleft', scopes: ['splitterX'] },
    dividerRight: { key: 'arrowright', scopes: ['splitterX'] },
    dividerUp: { key: 'arrowup', scopes: ['splitterY'] },
    dividerDown: { key: 'arrowdown', scopes: ['splitterY'] },
    dividerLeftFast: { key: 'arrowleft', shift: true, scopes: ['splitterX'] },
    dividerRightFast: { key: 'arrowright', shift: true, scopes: ['splitterX'] },
    dividerUpFast: { key: 'arrowup', shift: true, scopes: ['splitterY'] },
    dividerDownFast: { key: 'arrowdown', shift: true, scopes: ['splitterY'] },
    dividerMinimum: { key: 'home', scopes: ['splitterX', 'splitterY'] },
    dividerMaximum: { key: 'end', scopes: ['splitterX', 'splitterY'] },
    mediaPrevious: { key: 'arrowup', scopes: ['mediaTree'] },
    mediaNext: { key: 'arrowdown', scopes: ['mediaTree'] },
    mediaFirst: { key: 'home', scopes: ['mediaTree'] },
    mediaLast: { key: 'end', scopes: ['mediaTree'] },
    mediaExpand: { key: 'arrowright', scopes: ['mediaTree'] },
    mediaCollapse: { key: 'arrowleft', scopes: ['mediaTree'] },
    mediaSelect: { key: 'enter', aliases: [' '], scopes: ['mediaTree'] },
    mediaClose: { key: 'escape', scopes: ['mediaTree'] },
});
const definitions = { ...defaultShortcuts, ...contextualShortcuts };
const actions = Object.keys(definitions);
const modifiers = ['primary', 'secondary', 'alt', 'shift'];
const namedKeys = /^(?:enter|escape|backspace|delete|home|end|pageup|pagedown|insert|arrow(?:left|right|up|down)|f(?:[1-9]|1\d|2[0-4]))$/u;
const repeatable = new Set(['previousFrame', 'nextFrame', 'previousSecond', 'nextSecond', 'previousStop', 'nextStop']);

const shortcutScopes = (action) => definitions[action]?.scopes ?? ['editor'];
const allowsRepeat = (action) => repeatable.has(action)
    || (Object.hasOwn(contextualShortcuts, action) && action !== 'mediaSelect' && action !== 'mediaClose');

function normalizeKey(key) {
    const lower = typeof key === 'string' ? key.toLowerCase() : '';
    return lower === 'spacebar' ? ' ' : lower;
}

function readBinding(value) {
    const key = normalizeKey(value?.key);
    if (!namedKeys.test(key) && ([...key].length !== 1 || /\p{C}/u.test(key))) return null;
    return { key, ...Object.fromEntries(modifiers.filter((modifier) => value[modifier] === true).map((modifier) => [modifier, true])) };
}

function bindingId(binding) {
    return JSON.stringify([binding.key, ...modifiers.map((modifier) => Boolean(binding[modifier]))]);
}

function bindingsFor(action, overrides = {}) {
    if (Object.hasOwn(overrides, action)) return overrides[action];
    const { aliases = [], ...binding } = definitions[action];
    const list = [binding, ...aliases.map((key) => ({ ...binding, key }))].map(readBinding);
    return [...new Map(list.map((item) => [bindingId(item), item])).values()];
}

function findConflict(overrides, candidate, except) {
    const id = bindingId(candidate);
    const scopes = shortcutScopes(except);
    return actions.filter((action) => action !== except && shortcutScopes(action).some((scope) => scopes.includes(scope))
        && bindingsFor(action, overrides).some((binding) => bindingId(binding) === id));
}

function replaceBinding(overrides, action, index, candidate) {
    const changed = { ...overrides };
    const bindings = [...bindingsFor(action, overrides)];
    bindings.splice(index, 1, ...(candidate ? [candidate] : []));
    changed[action] = [...new Map(bindings.map((item) => [bindingId(item), item])).values()];
    if (candidate) {
        for (const conflict of findConflict(overrides, candidate, action)) {
            changed[conflict] = bindingsFor(conflict, overrides).filter((binding) => bindingId(binding) !== bindingId(candidate));
        }
    }
    return changed;
}

const updatedDefaults = ['previousStop', 'nextStop', 'undo', 'redo', 'selectAtPlayhead', 'revealEvent', 'zoomIn', 'zoomOut', 'zoomFit', 'toggleMarker', 'toggleSnap', 'holdSnap'];

function readOverrides(value, { preservePrevious = false } = {}) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const overrides = {};
    for (const [action, list] of Object.entries(value)) {
        if (!Object.hasOwn(definitions, action) || !Array.isArray(list) || list.length > bindingsFor(action).length) return null;
        const bindings = Array.from(list, readBinding);
        if (bindings.some((binding) => !binding)) return null;
        overrides[action] = bindings;
    }
    if (preservePrevious) {
        for (const action of updatedDefaults) {
            if (Object.hasOwn(overrides, action)) continue;
            const available = bindingsFor(action).filter((binding) =>
                !findConflict(overrides, binding, action).some((owner) => Object.hasOwn(overrides, owner)));
            if (available.length !== bindingsFor(action).length) overrides[action] = available;
        }
    }
    const ids = actions.flatMap((action) => bindingsFor(action, overrides)
        .flatMap((binding) => shortcutScopes(action).map((scope) => scope + bindingId(binding))));
    return new Set(ids).size === ids.length ? overrides : null;
}

function bindingFromInput(input, platform) {
    const mac = platform === 'darwin';
    return readBinding({
        key: input.key,
        primary: mac ? input.metaKey : input.ctrlKey,
        secondary: mac ? input.ctrlKey : input.metaKey,
        alt: input.altKey,
        shift: input.shiftKey,
    });
}

function matchBinding(input, platform, overrides = {}, scope = 'editor') {
    const binding = bindingFromInput(input, platform);
    if (!binding) return undefined;
    const target = bindingId(binding);
    return actions.find((action) => shortcutScopes(action).includes(scope) && (!input.repeat || allowsRepeat(action))
        && bindingsFor(action, overrides).some((entry) => bindingId(entry) === target));
}

module.exports = { actions, defaultShortcuts, shortcutScopes, bindingsFor, findConflict, replaceBinding, readOverrides, bindingFromInput, matchBinding };
