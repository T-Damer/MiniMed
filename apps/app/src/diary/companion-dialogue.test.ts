import { describe, expect, it } from 'vitest';
import { companionPresetId } from '@/diary/companion-avatar';
import {
  companionHelpIntent,
  companionMaterialIntent,
  companionPassiveShiftPrompt,
  companionReply,
} from '@/diary/companion-dialogue';
import { analyzePassiveTelemetry } from '@/features/diary/telemetry/baseline';
import { generateDemoPassiveTelemetry } from '@/features/diary/telemetry/demo-telemetry';

describe('offline companion replies', () => {
  it('offers assigned reading only on a direct request', () => {
    expect(companionMaterialIntent('Покажи мои памятки!')).toBe(true);
    expect(companionMaterialIntent('Что почитать?')).toBe(true);
    expect(companionMaterialIntent('Я прочитала памятку')).toBe(false);
  });
  it('recognizes complete conversational acts without classifying patient narratives', () => {
    expect(companionReply('Спасибо!', 0)).toContain('Пожалуйста');
    expect(companionReply('Не знаю…', 0)).toContain('парой слов');
    expect(companionReply('Не сейчас.', 0)).toContain('когда вам будет удобно');
    expect(companionReply('У мамы давление 150, спасибо что спросили', 0)).toContain('рассказали');
  });

  it('offers help on a direct request and does not classify a narrative or negation', () => {
    expect(companionHelpIntent('Мне нужна срочная помощь!')).toBe(true);
    expect(companionHelpIntent('Я хочу навредить себе')).toBe(true);
    expect(companionHelpIntent('Я не хочу навредить себе')).toBe(false);
    expect(companionHelpIntent('Друг сказал, что хочет навредить себе')).toBe(false);
    expect(companionReply('Мне сейчас небезопасно', 1)).toContain('контакты помощи');
  });

  it('routes questions to the doctor and varies ordinary follow-ups', () => {
    expect(companionReply('Почему я так себя чувствую?', 0)).toContain('для врача');
    expect(companionReply('Я гуляла', 0)).not.toBe(companionReply('Я гуляла', 1));
  });
});

describe('fixed companion identity', () => {
  it('chooses reproducibly for the same diary, with a distributed fixed pool', () => {
    expect(companionPresetId('companion01')).toBe(companionPresetId('companion01'));
    const assigned = new Set(
      Array.from({ length: 120 }, (_, index) => companionPresetId(`diary-${index}`)),
    );
    expect(assigned.size).toBe(12);
  });
});

describe('passive telemetry companion prompt', () => {
  const now = new Date(2026, 10, 29, 14, 0);
  const tzOffsetMin = -now.getTimezoneOffset() || 0;

  it('stays quiet for stable telemetry and offers a gentle non-diagnostic note prompt on sustained shift', () => {
    const stable = analyzePassiveTelemetry({
      summaries: generateDemoPassiveTelemetry({ pattern: 'stable', now, days: 30, seed: 7 }),
      asOfMs: now.getTime(),
      tzOffsetMin,
    });
    expect(companionPassiveShiftPrompt(stable)).toBeNull();

    const shifted = analyzePassiveTelemetry({
      summaries: generateDemoPassiveTelemetry({ pattern: 'sleep_shift', now, days: 35, seed: 19 }),
      asOfMs: now.getTime(),
      tzOffsetMin,
    });
    const prompt = companionPassiveShiftPrompt(shifted);
    expect(prompt).not.toBeNull();
    expect(prompt?.actionLabel).toContain('заметку');
    expect(prompt?.message).not.toMatch(/диагноз|рецидив|риск|мани|депресс/iu);
  });
});
