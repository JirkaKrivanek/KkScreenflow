import bracketedText from '../../src/bracketed-ranges.cjs';

export const tagGroups = {
    delivery: {
        deep: 'deep voice',
        whisper: 'whispering',
        intimate: 'soft intimate delivery',
        documentary: 'documentary narration',
    },
    mood: {
        encouraging: 'calmly encouraging',
        excited: 'excited',
        curious: 'curious',
        playful: 'playful',
        tension: 'building tension',
    },
    rhythm: {
        measured: 'slow measured pace',
        brisk: 'fast-paced',
        pause: 'pause',
        longPause: 'long pause',
        laugh: 'laughs',
        sigh: 'sighs',
    },
};

const words = new Intl.Segmenter(undefined, { granularity: 'word' });

function formatTag(part) {
    return part.trim().replace(/\s+/gu, ' ').replace(/ *, */gu, ', ')
        .replace(/(?<=\[) +| +(?=\])/gu, '');
}

export function tagsAtCaret(text, caret) {
    const ranges = bracketedText.bracketedRanges(text);
    const range = ranges.find(({ start, end }) => start <= caret && caret < end)
        ?? ranges.find(({ end }) => end === caret);
    if (!range) return null;

    const body = text.slice(range.start + 1, range.end - 1);
    const rawParts = [];
    let depth = 0;
    let start = 0;
    for (let index = 0; index < body.length; index += 1) {
        if (body[index] === '[') depth += 1;
        if (body[index] === ']') depth -= 1;
        if (body[index] !== ',' || depth) continue;
        rawParts.push(body.slice(start, index));
        start = index + 1;
    }
    rawParts.push(body.slice(start));
    const parts = rawParts.map(formatTag).filter(Boolean);
    return { ...range, parts, checked: new Set(parts.map((part) => part.toLowerCase())) };
}

export function toggleTag(text, caret, block, tag, padding) {
    if (!block) {
        const word = words.segment(text).containing(caret);
        const start = word?.isWordLike ? word.index : caret;
        const before = text.slice(0, start);
        const after = text.slice(start);
        const prefix = /\S$/u.test(before) ? ' ' : '';
        const suffix = /^\S/u.test(after) ? ' ' : '';
        return { text: `${before}${prefix}[${tag}]${suffix}${after}`, caret: start + prefix.length + 1,
            padding: { prefix: prefix.length, suffix: suffix.length } };
    }

    const before = text.slice(0, block.start);
    const after = text.slice(block.end);
    const parts = block.checked.has(tag)
        ? block.parts.filter((part) => part.toLowerCase() !== tag)
        : [...block.parts, tag];
    if (parts.length) {
        return { text: `${before}[${parts.join(', ')}]${after}`, caret: block.start + 1, padding };
    }

    if (padding) {
        const start = block.start - padding.prefix;
        return { text: text.slice(0, start) + after.slice(padding.suffix), caret: start };
    }

    // Drop a single separating space when the removed block leaves it redundant.
    if (after.startsWith(' ') && (!before || /\s$/u.test(before))) {
        return { text: before + after.slice(1), caret: before.length };
    }
    if (before.endsWith(' ') && (!after || /^\s/u.test(after))) {
        return { text: before.slice(0, -1) + after, caret: before.length - 1 };
    }
    return { text: before + after, caret: before.length };
}
