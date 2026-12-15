export function retainedBins(root, saved) {
    const expanded = new Set(saved);
    const existing = new Set();
    function visit(folder) {
        for (const child of folder?.folders ?? []) {
            if (expanded.has(child.id)) existing.add(child.id);
            visit(child);
        }
    }
    visit(root);
    return existing;
}

export function visibleRows(root, expanded) {
    const rows = [];
    function visit(folder, depth, parent) {
        for (const child of folder?.folders ?? []) {
            const key = `bin:${child.id}`;
            rows.push({ key, item: child, depth, parent, folder: true });
            if (expanded.has(child.id)) visit(child, depth + 1, key);
        }
        for (const clip of folder?.clips ?? []) {
            rows.push({ key: `clip:${folder.id}:${clip.id}`, item: clip, depth, parent, folder: false });
        }
    }
    visit(root, 1, null);
    return rows;
}

export function scrollAnchors(rows, index) {
    const first = rows[index];
    if (!first) return [];
    const keys = [first.key];
    for (let distance = 1; distance <= 5; distance += 1) {
        if (rows[index + distance]) keys.push(rows[index + distance].key);
        if (rows[index - distance]) keys.push(rows[index - distance].key);
    }
    if (first.parent) keys.push(first.parent);
    return keys;
}
