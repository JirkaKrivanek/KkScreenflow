const shapes = Object.freeze(['circle', 'arrow', 'roundedArrow']);
const timeouts = Object.freeze([1, 2, 5, 10, 600]);
const moveDelays = Object.freeze([0, 1, 2, 3, 4, 5]);
const defaultMoveDelay = 1;

function readCursor(value) {
    if (typeof value?.enabled !== 'boolean' || !shapes.includes(value.shape) || !timeouts.includes(value.timeout)) return null;
    const { enabled, shape, timeout, moveDelay = defaultMoveDelay } = value;
    if (!moveDelays.includes(moveDelay)) return null;
    return { enabled, shape, timeout, moveDelay };
}

function normalizeCursor(value) {
    return readCursor(value) ?? { enabled: false, shape: 'circle', timeout: 2, moveDelay: defaultMoveDelay };
}

module.exports = { shapes, timeouts, moveDelays, readCursor, normalizeCursor };
