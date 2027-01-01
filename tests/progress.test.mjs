import assert from 'node:assert/strict';
import test from 'node:test';
import { aiProgressLabel } from '../ui/ai-progress.mjs';
import { minuteTime } from '../ui/minute-time.mjs';

test('AI progress localizes valid reasoning levels and omits them for voice models', () => {
    assert.equal(aiProgressLabel({ modelId: 'gemini-4-hydrogen', effort: 'xhigh' }, 'cs'),
        'Gemini 4 Hydrogen · velmi vysoká úroveň přemýšlení');
    assert.equal(aiProgressLabel({ modelId: 'gpt-6-luna', effort: 'none' }, 'en'), 'GPT-6 Luna · reasoning off');
    assert.equal(aiProgressLabel({ modelId: 'gpt-6.2-sol', effort: 'high' }, 'en'), 'GPT-6.2 Sol · high reasoning effort');
    assert.equal(aiProgressLabel({ modelId: 'eleven_v4', effort: 'high' }, 'cs'), 'ElevenLabs · Eleven v4');
    assert.equal(aiProgressLabel(null, 'cs'), '');
});

test('elapsed time displays whole seconds and does not wrap at an hour', () => {
    assert.deepEqual([0, 9.9, 59.99, 60, 3600, 6001].map(minuteTime), ['00:00', '00:09', '00:59', '01:00', '60:00', '100:01']);
});
