import catalog from '../src/main/ai/model-catalog.cjs';
import { locales } from './locales/index.mjs';

export function aiProgressLabel(current, language) {
    if (!current?.modelId) return '';
    const model = catalog.findModel(current.modelId);
    if (!model) return current.modelId;
    if (!model.efforts?.includes(current.effort)) return model.label;
    const text = locales[language].settings;
    const level = current.effort === 'none' ? null : text.efforts[current.effort];
    return `${model.label} · ${text.progressReasoning(level)}`;
}
