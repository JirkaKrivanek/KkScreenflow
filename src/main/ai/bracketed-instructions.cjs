const { bracketedRanges } = require('../../bracketed-ranges.cjs');

function protectBracketedInstructions(text) {
    const ranges = bracketedRanges(text);
    if (!ranges.length) return null;

    let offset = 0;
    let hasNarration = false;
    const instructions = ranges.map(({ start, end }, index) => {
        const before = text.slice(offset, start);
        if (before.trim()) hasNarration = true;
        offset = end;
        return { before, marker: `[SCREENFLOW_TAG_${index + 1}]`, original: text.slice(start, end) };
    });
    const tail = text.slice(offset);

    return {
        text: instructions.map(({ before, marker }) => before + marker).join('') + tail,
        onlyInstructions: !hasNarration && !tail.trim(),
        restore(result) {
            const returned = bracketedRanges(result);
            if (returned.length !== instructions.length || returned.some(({ start, end }, index) =>
                result.slice(start, end) !== instructions[index].marker)) return null;

            let offset = 0;
            const parts = returned.map(({ start, end }, index) => {
                const before = result.slice(offset, start);
                offset = end;
                return before + instructions[index].original;
            });
            return parts.join('') + result.slice(offset);
        },
    };
}

module.exports = { protectBracketedInstructions };
