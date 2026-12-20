function bracketedRanges(text) {
    const openings = [];
    const ranges = [];
    for (let index = 0; index < text.length; index += 1) {
        if (text[index] === '[') openings.push(index);
        if (text[index] !== ']' || !openings.length) continue;

        const start = openings.pop();
        // A matched outer pair includes any previously matched inner pairs.
        while (ranges.at(-1)?.start > start) ranges.pop();
        ranges.push({ start, end: index + 1 });
    }
    return ranges;
}

module.exports = { bracketedRanges };
