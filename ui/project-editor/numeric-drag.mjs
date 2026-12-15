export function draggedValue(start, steps, unit, align = false) {
    if (!steps) return start;
    const position = start / unit;
    const gridStart = steps > 0 ? Math.floor(position + 1e-10) : Math.ceil(position - 1e-10);
    const result = align ? (gridStart + steps) * unit : start + steps * unit;
    return Number.isInteger(unit) ? result : Number(result.toPrecision(15));
}
