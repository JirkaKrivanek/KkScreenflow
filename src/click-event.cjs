const clickVariants = ['single', 'double', 'long'];

function isEventId(id) {
    return typeof id === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu.test(id);
}

function readClickEvent(value) {
    if (!value || value.type !== 'click' || !isEventId(value.id) || !clickVariants.includes(value.variant)) return null;
    const { frame, point } = value;
    if (![frame, point?.x, point?.y].every((part) => Number.isSafeInteger(part) && part >= 0)) return null;
    return { id: value.id, type: 'click', variant: value.variant, frame, point: { x: point.x, y: point.y } };
}

function sameClickEvent(left, right) {
    if (!left || !right) return left === right;
    return left.id === right.id && left.variant === right.variant && left.frame === right.frame
        && left.point.x === right.point.x && left.point.y === right.point.y;
}

module.exports = { clickVariants, isEventId, readClickEvent, sameClickEvent };
