import test from 'node:test';
import assert from 'node:assert/strict';
import { peakEnvelope } from '../ui/project-editor/waveform.mjs';

test('waveform keeps silence and takes absolute peaks across channels', () => {
    const samples = [new Float32Array([0, 0, -.25, 0, 0]), new Float32Array([0, 0, 0, 0, .5])];
    assert.deepEqual([...peakEnvelope(samples, 3)], [0, .5, 1]);
    assert.deepEqual([...peakEnvelope([new Float32Array(500)], 4)], [0, 0, 0, 0]);
});
