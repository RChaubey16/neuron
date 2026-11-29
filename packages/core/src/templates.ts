/**
 * The email templates and their variables, shared by the API (which checks
 * variables and renders), the templates package (which builds the emails) and
 * the dashboard (which previews them).
 *
 * Each template's variables are described once, in TEMPLATE_VARIABLES. The
 * TypeScript types are derived from that description, so the types and the
 * runtime checks can't drift apart. No Zod, as decided in the plan: the checks
 * are simple enough to write by hand.
 */

/** A variable's kind, which decides how it's checked. */
export type VariableKind = 'text' | 'url' | 'code' | 'minutes';

export interface VariableSpec {
  kind: VariableKind;
  required: boolean;
  /** Longest allowed text, for `text` variables. */
  maxLength?: number;
  /** What the variable is for, shown in the dashboard and in error messages. */
  description: string;
}

/** Longest URL accepted in any template. */
export const MAX_URL_LENGTH = 2048;

/** Allowed range for `minutes` variables: 1 minute to 7 days. */
export const MINUTES_RANGE = { min: 1, max: 7 * 24 * 60 } as const;

/** `code` variables: 4 to 12 letters or digits, e.g. `482913` or `A7K2QX`. */
export const CODE_PATTERN = /^[A-Za-z0-9]{4,12}$/;

const productName = {
  kind: 'text',
  required: true,
  maxLength: 100,
  description: 'Your product’s name, shown in the subject and the email',
} as const satisfies VariableSpec;

export const TEMPLATE_VARIABLES = {
  welcome: {
    productName,
    name: {
      kind: 'text',
      required: true,
      maxLength: 100,
      description: 'The recipient’s name',
    },
    actionUrl: {
      kind: 'url',
      required: false,
      description: 'Where the “Get started” button goes',
    },
  },
  'password-reset': {
    productName,
    name: {
      kind: 'text',
      required: false,
      maxLength: 100,
      description: 'The recipient’s name',
    },
    resetUrl: {
      kind: 'url',
      required: true,
      description: 'The link that resets the password',
    },
    expiresInMinutes: {
      kind: 'minutes',
      required: false,
      description: 'How long the link works',
    },
  },
  'verification-code': {
    productName,
    code: {
      kind: 'code',
      required: true,
      description: 'The one-time code, 4 to 12 letters or digits',
    },
    expiresInMinutes: {
      kind: 'minutes',
      required: false,
      description: 'How long the code works',
    },
  },
  notification: {
    productName,
    heading: {
      kind: 'text',
      required: true,
      maxLength: 200,
      description: 'The headline, also used as the subject',
    },
    body: {
      kind: 'text',
      required: true,
      maxLength: 5000,
      description: 'The message, as plain text; a blank line starts a new paragraph',
    },
    actionUrl: {
      kind: 'url',
      required: false,
      description: 'Where the button goes',
    },
    actionLabel: {
      kind: 'text',
      required: false,
      maxLength: 50,
      description: 'The button’s text (default “Open”)',
    },
  },
} as const satisfies Record<string, Record<string, VariableSpec>>;

export type TemplateId = keyof typeof TEMPLATE_VARIABLES;

/** Every template ID, in a fixed order. */
export const TEMPLATE_IDS = Object.keys(TEMPLATE_VARIABLES) as TemplateId[];

type ValueOf<S> = S extends { kind: 'minutes' } ? number : string;
type Specs<T extends TemplateId> = (typeof TEMPLATE_VARIABLES)[T];
type RequiredNames<T extends TemplateId> = {
  [K in keyof Specs<T>]: Specs<T>[K] extends { required: true } ? K : never;
}[keyof Specs<T>];
type OptionalNames<T extends TemplateId> = Exclude<keyof Specs<T>, RequiredNames<T>>;

/** The variables a template takes, e.g. `TemplateVariables<'welcome'>`. */
export type TemplateVariables<T extends TemplateId> = {
  [K in RequiredNames<T>]: ValueOf<Specs<T>[K]>;
} & {
  [K in OptionalNames<T>]?: ValueOf<Specs<T>[K]>;
};

export type TemplateVariablesCheck<T extends TemplateId> =
  { ok: true; variables: TemplateVariables<T> } | { ok: false; errors: string[] };

/**
 * Checks whether a value is one of the template IDs.
 *
 * @param value - The value to check (unknown).
 * @returns boolean - True when it names a template.
 */
export function isTemplateId(value: unknown): value is TemplateId {
  return typeof value === 'string' && Object.hasOwn(TEMPLATE_VARIABLES, value);
}

/**
 * Checks a request's variables against a template: every required variable is
 * there, no unknown ones are, and each has the right kind and size. Text is
 * trimmed. URLs must be http or https, so a link can't run script.
 *
 * @param templateId - The template the variables are for (TemplateId).
 * @param input - The `variables` from the request (unknown).
 * @returns TemplateVariablesCheck<T> - The cleaned variables, or every problem found.
 */
export function checkTemplateVariables<T extends TemplateId>(
  templateId: T,
  input: unknown,
): TemplateVariablesCheck<T> {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return { ok: false, errors: ['variables must be an object'] };
  }

  const specs = TEMPLATE_VARIABLES[templateId] as Record<string, VariableSpec>;
  const values = input as Record<string, unknown>;
  const errors: string[] = [];
  const variables: Record<string, string | number> = {};

  for (const name of Object.keys(values)) {
    if (!Object.hasOwn(specs, name)) {
      errors.push(`variables.${name} is not a variable of the ${templateId} template`);
    }
  }

  for (const [name, spec] of Object.entries(specs)) {
    const value = values[name];
    if (value === undefined || value === null) {
      if (spec.required) errors.push(`variables.${name} is required (${spec.description})`);
      continue;
    }
    const checked = checkValue(name, spec, value);
    if (typeof checked === 'object') errors.push(checked.error);
    else variables[name] = checked;
  }

  return errors.length > 0
    ? { ok: false, errors }
    : { ok: true, variables: variables as TemplateVariables<T> };
}

/**
 * Checks one variable's value against its spec.
 *
 * @param name - The variable's name, for the error message (string).
 * @param spec - What the variable must be (VariableSpec).
 * @param value - The value sent (unknown).
 * @returns string | number | { error: string } - The cleaned value, or why it was refused.
 */
function checkValue(
  name: string,
  spec: VariableSpec,
  value: unknown,
): string | number | { error: string } {
  const field = `variables.${name}`;

  if (spec.kind === 'minutes') {
    if (
      typeof value !== 'number' ||
      !Number.isInteger(value) ||
      value < MINUTES_RANGE.min ||
      value > MINUTES_RANGE.max
    ) {
      return {
        error: `${field} must be a whole number of minutes from ${MINUTES_RANGE.min} to ${MINUTES_RANGE.max}`,
      };
    }
    return value;
  }

  if (typeof value !== 'string') return { error: `${field} must be a string` };
  const text = value.trim();
  if (text.length === 0) return { error: `${field} must not be empty` };

  switch (spec.kind) {
    case 'text':
      if (spec.maxLength !== undefined && text.length > spec.maxLength) {
        return { error: `${field} must be at most ${spec.maxLength} characters` };
      }
      return text;
    case 'code':
      if (!CODE_PATTERN.test(text)) {
        return { error: `${field} must be 4 to 12 letters or digits` };
      }
      return text;
    case 'url':
      return isWebUrl(text) && text.length <= MAX_URL_LENGTH
        ? text
        : {
            error: `${field} must be an http or https URL of at most ${MAX_URL_LENGTH} characters`,
          };
  }
}

/**
 * Checks whether text is an absolute http or https URL. Other schemes
 * (`javascript:`, `data:`) are refused, since the URL becomes a link.
 *
 * @param text - The text to check (string).
 * @returns boolean - True for an http or https URL.
 */
function isWebUrl(text: string): boolean {
  try {
    const url = new URL(text);
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
}
