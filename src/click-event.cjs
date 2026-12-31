const { readClickAppearance, sameClickAppearance } = require('./click-appearance.cjs');

const clickVariants = ['single', 'double', 'long'];
const clickStyles = Object.freeze(['pulse', 'ring', 'spark', 'burst', 'expand']);
const defaultClickStyle = 'expand';

const isClickStyle = (value) => clickStyles.includes(value);
const normalizeClickStyle = (value) => isClickStyle(value) ? value : defaultClickStyle;
const resolveClickStyle = (event, projectStyle) => event.style ?? normalizeClickStyle(projectStyle);

function isEventId(id) {
    return typeof id === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu.test(id);
}

function readClickEvent(value) {
    if (!value || value.type !== 'click' || !isEventId(value.id) || !clickVariants.includes(value.variant)) return null;
    const { frame, point, style, showClick } = value;
    if (showClick !== undefined && typeof showClick !== 'boolean') return null;
    const appearance = readClickAppearance(value.appearance);
    if (!appearance && value.appearance !== undefined) return null;
    if (style !== undefined && !isClickStyle(style)) return null;
    if (![frame, point?.x, point?.y].every((part) => Number.isSafeInteger(part) && part >= 0)) return null;
    return { id: value.id, type: 'click', variant: value.variant, frame, point: { x: point.x, y: point.y },
        ...(showClick === false ? { showClick } : {}),
        ...(style === undefined ? {} : { style }),
        ...(appearance && Object.keys(appearance).length ? { appearance } : {}) };
}

function sameClickEvent(left, right) {
    if (!left || !right) return left === right;
    return left.id === right.id && left.variant === right.variant && left.style === right.style && left.frame === right.frame
        && (left.showClick ?? true) === (right.showClick ?? true)
        && sameClickAppearance(left.appearance, right.appearance) && left.point.x === right.point.x && left.point.y === right.point.y;
}

module.exports = { clickVariants, clickStyles, isClickStyle, normalizeClickStyle, resolveClickStyle, isEventId, readClickEvent, sameClickEvent };
