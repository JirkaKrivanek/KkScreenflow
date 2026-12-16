const defaultClickAppearance = Object.freeze({ size: 100, color: '#C0C0C0', alpha: 80, softEdge: .01 });
const clickAppearanceRanges = Object.freeze({
    size: Object.freeze({ min: 10, max: 200 }),
    alpha: Object.freeze({ min: 0, max: 100 }),
    softEdge: Object.freeze({ min: 0, max: .2 }),
});
const fields = Object.keys(defaultClickAppearance);

function readClickAppearanceField(field, value) {
    if (field === 'color') {
        return typeof value === 'string' && /^#[\da-f]{6}$/iu.test(value) ? value.toUpperCase() : undefined;
    }
    const range = clickAppearanceRanges[field];
    if (Number.isFinite(value) && range && value >= range.min && value <= range.max) return value;
}

function readClickAppearance(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const appearance = {};
    for (const field of fields) {
        if (value[field] === undefined) continue;
        const valid = readClickAppearanceField(field, value[field]);
        if (valid === undefined) return null;
        appearance[field] = valid;
    }
    return appearance;
}

function normalizeClickAppearance(value) {
    return Object.fromEntries(fields.map((field) => [
        field, readClickAppearanceField(field, value?.[field]) ?? defaultClickAppearance[field],
    ]));
}

function resolveClickAppearance(event, projectAppearance) {
    return { ...normalizeClickAppearance(projectAppearance), ...event.appearance };
}

function sameClickAppearance(left, right) {
    return fields.every((field) => left?.[field] === right?.[field]);
}

module.exports = {
    clickAppearanceRanges, normalizeClickAppearance, readClickAppearance,
    readClickAppearanceField, resolveClickAppearance, sameClickAppearance,
};
