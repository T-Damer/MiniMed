import { describe, expect, it } from 'vitest';
import { moduleRoutingExpression } from '@/composition/android-module-search-router';

describe('moduleRoutingExpression', () => {
  it('preserves positive branches and relaxes a column-scoped prefixed phrase', () => {
    expect(
      moduleRoutingExpression('title:("шизофрения" AND "факторы риск"*) OR "рисперидон"'),
    ).toBe('( ("шизофрения") AND ("факторы" AND "риск"*) ) OR ("рисперидон")');
  });

  it.each([
    '"шизофрения" NOT "лечение"',
    'NEAR("шизофрения" "лечение", 3)',
    '"шизофрения" "лечение"',
    'body:"шизофрения"',
    '("шизофрения"',
    '"шизофрения" AND title:',
  ])('leaves all modules eligible for unsupported syntax %s', (query) => {
    expect(moduleRoutingExpression(query)).toBeUndefined();
  });
});
