const shapes = Object.freeze(['circle', 'arrow', 'roundedArrow']);
const timeouts = Object.freeze([1, 2, 5, 10, 600]);

function readCursor(value) {
    if (typeof value?.enabled !== 'boolean' || !shapes.includes(value.shape) || !timeouts.includes(value.timeout)) return null;
    return { enabled: value.enabled, shape: value.shape, timeout: value.timeout };
}

function normalizeCursor(value) {
    return readCursor(value) ?? { enabled: false, shape: 'circle', timeout: 2 };
}

module.exports = { shapes, timeouts, readCursor, normalizeCursor };
