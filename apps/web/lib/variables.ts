import { MINUTES_RANGE, type VariableSpec } from '@neuron/core';

/** What each kind of variable accepts. */
const KIND_RULES: Record<VariableSpec['kind'], string> = {
  text: 'Text',
  url: 'http or https URL',
  code: '4–12 letters or digits',
  minutes: `Whole minutes, ${MINUTES_RANGE.min} to ${MINUTES_RANGE.max.toLocaleString('en')}`,
};

/**
 * Describes what a template variable accepts, including its length limit.
 * Used by the dashboard's template pages and the API docs.
 *
 * @param spec - The variable's spec (VariableSpec).
 * @returns string - e.g. `Text, up to 100 characters`.
 */
export function describeVariable(spec: VariableSpec): string {
  const rule = KIND_RULES[spec.kind];
  return spec.maxLength ? `${rule}, up to ${spec.maxLength.toLocaleString('en')} characters` : rule;
}
