import { checkTemplateVariables, TEMPLATE_IDS } from '@neuron/core';
import { describe, expect, it } from 'vitest';
import { formatMinutes, renderTemplate, TEMPLATES, toParagraphs } from './index.js';

describe('TEMPLATES', () => {
  it('has an entry for every template ID', () => {
    expect(Object.keys(TEMPLATES).sort()).toEqual([...TEMPLATE_IDS].sort());
  });

  it.each(TEMPLATE_IDS)('has example variables for %s that pass the checks', (id) => {
    expect(checkTemplateVariables(id, TEMPLATES[id].example)).toEqual({
      ok: true,
      variables: TEMPLATES[id].example,
    });
  });
});

describe('renderTemplate', () => {
  it.each(TEMPLATE_IDS)('renders %s as a full HTML document with a text version', async (id) => {
    const email = await renderTemplate(id, TEMPLATES[id].example as never);

    expect(email.subject.length).toBeGreaterThan(0);
    expect(email.html).toMatch(/^<!DOCTYPE html/);
    expect(email.html).toMatch(/<html [^>]*lang="en"/);
    expect(email.html).toContain('Sent by Acme.');
    expect(email.text).toContain('Sent by Acme.');
    expect(email.text).not.toMatch(/<[a-z]/i);
  });

  it('builds each template’s subject from its variables', async () => {
    const subjects = await Promise.all(
      TEMPLATE_IDS.map(
        async (id) => (await renderTemplate(id, TEMPLATES[id].example as never)).subject,
      ),
    );

    expect(subjects).toEqual([
      'Welcome to Acme',
      'Reset your Acme password',
      'Your Acme verification code',
      'Your export is ready',
    ]);
  });

  it('keeps the verification code out of the subject', async () => {
    const email = await renderTemplate('verification-code', {
      productName: 'Acme',
      code: '482913',
    });

    expect(email.subject).not.toContain('482913');
    expect(email.html).toContain('482913');
    expect(email.text).toContain('482913');
  });

  it('uses a given subject instead of the template’s', async () => {
    const email = await renderTemplate('welcome', TEMPLATES.welcome.example, 'Custom subject');

    expect(email.subject).toBe('Custom subject');
  });

  it('leaves out the button when there is no action URL', async () => {
    const email = await renderTemplate('welcome', { productName: 'Acme', name: 'Ada' });

    expect(email.html).not.toContain('Get started');
    expect(email.html).not.toContain('<a ');
  });

  it('greets without a name in the password reset when none is given', async () => {
    const email = await renderTemplate('password-reset', {
      productName: 'Acme',
      resetUrl: 'https://acme.example.com/reset',
    });

    expect(email.text).toContain('Hi,');
    expect(email.text).not.toContain('This link works for');
  });

  it('labels the notification button Open unless told otherwise', async () => {
    const email = await renderTemplate('notification', {
      productName: 'Acme',
      heading: 'Heads up',
      body: 'Something happened.',
      actionUrl: 'https://acme.example.com/x',
    });

    expect(email.html).toContain('>Open<');
  });

  it('escapes variables instead of treating them as HTML', async () => {
    const email = await renderTemplate('notification', {
      productName: 'Acme & Co',
      heading: '<b>Bold</b>',
      body: '<script>alert(1)</script>\n\n"quoted"',
    });

    expect(email.html).not.toContain('<script>');
    expect(email.html).not.toContain('<b>Bold</b>');
    expect(email.html).toContain('&lt;script&gt;');
    expect(email.html).toContain('Acme &amp; Co');
  });

  it('writes the expiry in words', async () => {
    const email = await renderTemplate('verification-code', {
      productName: 'Acme',
      code: '482913',
      expiresInMinutes: 120,
    });

    expect(email.text).toContain('The code works for 2 hours.');
  });
});

describe('formatMinutes', () => {
  it.each([
    [1, '1 minute'],
    [15, '15 minutes'],
    [60, '1 hour'],
    [90, '90 minutes'],
    [180, '3 hours'],
    [1440, '1 day'],
    [10080, '7 days'],
  ])('writes %i as %s', (minutes, words) => {
    expect(formatMinutes(minutes)).toBe(words);
  });
});

describe('toParagraphs', () => {
  it('splits at blank lines and keeps single line breaks', () => {
    expect(toParagraphs('First line\nsame paragraph\n\nSecond\r\n\r\n\n  Third  ')).toEqual([
      'First line\nsame paragraph',
      'Second',
      'Third',
    ]);
  });

  it('returns nothing for blank text', () => {
    expect(toParagraphs(' \n\n ')).toEqual([]);
  });
});
