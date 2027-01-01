const shapes = Object.freeze(['circle', 'arrow', 'roundedArrow']);
const timeouts = Object.freeze([1, 2, 5, 10, 600]);
const moveDelays = Object.freeze([0, 1, 2, 3, 4, 5]);
const defaultMoveDelay = 1;

function readCursor(value) {
    if (typeof value?.enabled !== 'boolean' || !shapes.includes(value.shape) || !timeouts.includes(value.timeout)) return null;
    const { enabled, shape, timeout, moveDelay = defaultMoveDelay, hideBetweenClicks = true } = value;
    if (!moveDelays.includes(moveDelay) || typeof hideBetweenClicks !== 'boolean') return null;
    return { enabled, shape, timeout, moveDelay, hideBetweenClicks };
}

function normalizeCursor(value) {
    return readCursor(value) ?? { enabled: false, shape: 'circle', timeout: 2, moveDelay: defaultMoveDelay, hideBetweenClicks: true };
}

module.exports = { shapes, timeouts, moveDelays, readCursor, normalizeCursor };
