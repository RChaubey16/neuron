import { describe, expect, it } from 'vitest';
import {
  checkTemplateVariables,
  isTemplateId,
  MINUTES_RANGE,
  TEMPLATE_IDS,
  TEMPLATE_VARIABLES,
} from './templates.js';

describe('TEMPLATE_IDS', () => {
  it('lists the four templates from the plan', () => {
    expect(TEMPLATE_IDS).toEqual([
      'welcome',
      'password-reset',
      'verification-code',
      'notification',
    ]);
  });

  it('gives every template a required productName', () => {
    for (const id of TEMPLATE_IDS) {
      expect(TEMPLATE_VARIABLES[id].productName.required).toBe(true);
    }
  });
});

describe('isTemplateId', () => {
  it.each(TEMPLATE_IDS)('accepts %s', (id) => {
    expect(isTemplateId(id)).toBe(true);
  });

  it.each(['invoice', 'Welcome', 'toString', '__proto__', 1, null])('rejects %j', (value) => {
    expect(isTemplateId(value)).toBe(false);
  });
});

describe('checkTemplateVariables', () => {
  it('accepts valid variables, trimming text', () => {
    expect(
      checkTemplateVariables('welcome', {
        productName: ' Acme ',
        name: 'Ada',
        actionUrl: 'https://acme.example.com/start',
      }),
    ).toEqual({
      ok: true,
      variables: { productName: 'Acme', name: 'Ada', actionUrl: 'https://acme.example.com/start' },
    });
  });

  it('leaves out optional variables that are not sent, or sent as null', () => {
    expect(
      checkTemplateVariables('password-reset', {
        productName: 'Acme',
        resetUrl: 'https://acme.example.com/reset',
        name: null,
      }),
    ).toEqual({
      ok: true,
      variables: { productName: 'Acme', resetUrl: 'https://acme.example.com/reset' },
    });
  });

  it.each([null, 'text', 42, ['a']])('rejects %j as the variables', (input) => {
    expect(checkTemplateVariables('welcome', input)).toEqual({
      ok: false,
      errors: ['variables must be an object'],
    });
  });

  it('reports every problem, unknown variables first', () => {
    const result = checkTemplateVariables('notification', {
      heading: 'h'.repeat(201),
      body: 42,
      actionUrl: 'mailto:ada@example.com',
      colour: 'red',
    });

    expect(result).toEqual({
      ok: false,
      errors: [
        'variables.colour is not a variable of the notification template',
        'variables.productName is required (Your product’s name, shown in the subject and the email)',
        'variables.heading must be at most 200 characters',
        'variables.body must be a string',
        'variables.actionUrl must be an http or https URL of at most 2048 characters',
      ],
    });
  });

  it('rejects text that is only spaces', () => {
    expect(checkTemplateVariables('welcome', { productName: '   ', name: 'Ada' })).toEqual({
      ok: false,
      errors: ['variables.productName must not be empty'],
    });
  });

  describe('URLs', () => {
    const check = (actionUrl: string) =>
      checkTemplateVariables('welcome', { productName: 'Acme', name: 'Ada', actionUrl });

    it.each(['https://acme.example.com/a?b=c#d', 'http://localhost:3000/start'])(
      'accepts %s',
      (url) => {
        expect(check(url).ok).toBe(true);
      },
    );

    it.each([
      'javascript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'ftp://acme.example.com',
      '/relative/path',
      'not a url',
      `https://acme.example.com/${'a'.repeat(2048)}`,
    ])('rejects %s', (url) => {
      expect(check(url).ok).toBe(false);
    });
  });

  describe('codes', () => {
    const check = (code: unknown) =>
      checkTemplateVariables('verification-code', { productName: 'Acme', code });

    it.each(['4829', '482913', 'A7K2QX', 'abcdEFGH1234'])('accepts %s', (code) => {
      expect(check(code).ok).toBe(true);
    });

    it.each(['123', 'abcdefghijklm', '48 29', '48-29-13', 482913])('rejects %j', (code) => {
      expect(check(code).ok).toBe(false);
    });
  });

  describe('minutes', () => {
    const check = (expiresInMinutes: unknown) =>
      checkTemplateVariables('verification-code', {
        productName: 'Acme',
        code: '482913',
        expiresInMinutes,
      });

    it.each([MINUTES_RANGE.min, 15, MINUTES_RANGE.max])('accepts %i', (minutes) => {
      expect(check(minutes)).toMatchObject({ ok: true, variables: { expiresInMinutes: minutes } });
    });

    it.each([0, -5, 1.5, MINUTES_RANGE.max + 1, '10', Number.NaN])('rejects %j', (minutes) => {
      expect(check(minutes).ok).toBe(false);
    });
  });
});
