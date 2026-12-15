const instructionNameLimit = 160;
const instructionBodyLimit = 100_000;

function isInstructionId(value) {
    return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value);
}

function readInstruction(value) {
    const name = typeof value?.name === 'string' ? value.name.trim() : '';
    if (!isInstructionId(value?.id) || !name || name.length > instructionNameLimit
        || typeof value.body !== 'string' || value.body.length > instructionBodyLimit || !value.body.trim()) return null;
    return { id: value.id, name, body: value.body };
}

function readInstructions(value) {
    if (!Array.isArray(value)) return [];
    const ids = new Set();
    return value.map(readInstruction).filter((entry) => {
        if (!entry || ids.has(entry.id)) return false;
        ids.add(entry.id);
        return true;
    });
}

module.exports = { instructionNameLimit, instructionBodyLimit, isInstructionId, readInstruction, readInstructions };
