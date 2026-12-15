import shortcuts from '../src/keyboard-shortcuts.cjs';

export const { defaultShortcuts, bindingsFor, bindingFromInput, matchBinding } = shortcuts;
export const shortcutGroups = [
    { id: 'editor', scopes: ['editor'] },
    { id: 'number', scopes: ['number'] },
    { id: 'splitters', scopes: ['splitterX', 'splitterY'] },
    { id: 'mediaTree', scopes: ['mediaTree'] },
].map(({ id, scopes }) => ({
    id,
    actions: shortcuts.actions.filter((action) => shortcuts.shortcutScopes(action).some((scope) => scopes.includes(scope))),
}));
export const shortcutContextKey = Symbol('editor keyboard shortcuts');
const editing = 'input, textarea, select, [role="textbox"], [role="spinbutton"], [contenteditable]:not([contenteditable="false"])';

export function hasEditFocus(event) {
    const active = event.target?.ownerDocument?.activeElement ?? globalThis.document?.activeElement;
    return Boolean(event.target?.closest?.(editing) || active?.closest?.(editing));
}

export function shortcutAction(event, platform, overrides = {}) {
    if (event.defaultPrevented || event.isComposing || hasEditFocus(event)) return undefined;
    return shortcuts.matchBinding(event, platform, overrides);
}

const displayKeys = { arrowleft: '←', arrowright: '→', arrowup: '↑', arrowdown: '↓', ' ': 'Space',
    home: 'Home', end: 'End', delete: 'Delete', backspace: 'Backspace', pageup: 'Page Up', pagedown: 'Page Down',
    enter: 'Enter', insert: 'Insert', escape: 'Esc' };
const ariaKeys = { arrowleft: 'ArrowLeft', arrowright: 'ArrowRight', arrowup: 'ArrowUp', arrowdown: 'ArrowDown',
    ' ': 'Space', pageup: 'PageUp', pagedown: 'PageDown', escape: 'Escape' };

export function bindingLabel(binding, platform) {
    const key = displayKeys[binding.key] ?? binding.key.toUpperCase();
    const flags = [binding.primary, binding.secondary, binding.alt, binding.shift];
    const mac = platform === 'darwin';
    const labels = mac ? ['⌘', '⌃', '⌥', '⇧'] : ['Ctrl', 'Meta', 'Alt', 'Shift'];
    return mac ? flags.map((_, index) => flags[3 - index] ? labels[3 - index] : '').join('') + key
        : [...labels.filter((_, index) => flags[index]), key].join('+');
}

export function shortcutLabel(action, platform, overrides = {}) {
    return bindingsFor(action, overrides).map((binding) => bindingLabel(binding, platform)).join(' / ');
}

export function shortcutTitle(label, action, platform, overrides) {
    const binding = shortcutLabel(action, platform, overrides);
    return binding ? label + ' (' + binding + ')' : label;
}

export function shortcutAria(action, platform, overrides = {}) {
    const mac = platform === 'darwin';
    const value = bindingsFor(action, overrides).map((binding) => [
        ...(binding.primary ? [mac ? 'Meta' : 'Control'] : []),
        ...(binding.secondary ? [mac ? 'Control' : 'Meta'] : []),
        ...(binding.alt ? ['Alt'] : []), ...(binding.shift ? ['Shift'] : []),
        ariaKeys[binding.key] ?? displayKeys[binding.key] ?? binding.key.toUpperCase(),
    ].join('+')).join(' ');
    return value || undefined;
}
