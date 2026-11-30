import { createServer, type AddressInfo } from 'node:net';
import type { ConfigService } from '@nestjs/config';
import { describe, expect, it } from 'vitest';
import type { EnvironmentVariables } from '../config/env.validation.js';
import { isPermanentSmtpError, SmtpDeliveryError, SmtpProvider } from './smtp.provider.js';

function providerFor(port: number): SmtpProvider {
  const values: Record<string, unknown> = {
    SMTP_HOST: '127.0.0.1',
    SMTP_PORT: port,
    SMTP_SECURE: false,
  };
  const config = { get: (key: string) => values[key] } as unknown as ConfigService<
    EnvironmentVariables,
    true
  >;
  return new SmtpProvider(config);
}

const email = {
  messageId: '01a21263-cdd8-77cd-85c2-ccfbbb92bbef',
  from: 'Neuron <noreply@neuron.test>',
  to: 'someone@example.com',
  subject: 'Hi',
  html: '<p>Hi</p>',
  text: null,
};

/**
 * A minimal SMTP server that accepts everything except the recipient, which it
 * refuses with the given reply, e.g. `550 5.1.1 No such user`.
 */
async function rejectingSmtpServer(
  rcptReply: string,
): Promise<{ port: number; close: () => void }> {
  const server = createServer((socket) => {
    socket.write('220 fake.test ESMTP\r\n');
    let buffer = '';
    socket.on('data', (chunk: Buffer) => {
      buffer += chunk.toString();
      let end: number;
      while ((end = buffer.indexOf('\r\n')) >= 0) {
        const command = buffer.slice(0, 4).toUpperCase();
        buffer = buffer.slice(end + 2);
        if (command === 'RCPT') socket.write(`${rcptReply}\r\n`);
        else if (command === 'QUIT') socket.end('221 Bye\r\n');
        else socket.write('250 OK\r\n');
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return { port, close: () => server.close() };
}

/** A port with nothing listening on it. */
async function closedPort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return port;
}

describe('SmtpProvider', () => {
  it('fails when the SMTP server is unreachable', async () => {
    const provider = providerFor(await closedPort());

    const error = await provider.send(email).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(SmtpDeliveryError);
    expect(error).toMatchObject({ permanent: false, responseCode: null });
    expect((error as Error).message).toMatch(/ECONNREFUSED/);
    provider.close();
  });

  it('marks a 5xx refusal of the recipient as permanent', async () => {
    const server = await rejectingSmtpServer('550 5.1.1 No such user');
    const provider = providerFor(server.port);

    try {
      const error = await provider.send(email).catch((e: unknown) => e);

      expect(error).toBeInstanceOf(SmtpDeliveryError);
      expect(error).toMatchObject({ permanent: true, responseCode: 550 });
      expect((error as Error).message).toMatch(/No such user/);
    } finally {
      provider.close();
      server.close();
    }
  });

  it('marks a 4xx refusal of the recipient as temporary', async () => {
    const server = await rejectingSmtpServer('451 4.7.1 Greylisted, try again later');
    const provider = providerFor(server.port);

    try {
      const error = await provider.send(email).catch((e: unknown) => e);

      expect(error).toMatchObject({ permanent: false, responseCode: 451 });
    } finally {
      provider.close();
      server.close();
    }
  });

  it('fails instead of waiting forever when the server never greets', async () => {
    // Accepts connections but never says anything: a hung SMTP server.
    const silent = createServer(() => undefined);
    await new Promise<void>((resolve) => silent.listen(0, '127.0.0.1', resolve));
    const { port } = silent.address() as AddressInfo;
    const provider = providerFor(port);

    try {
      await expect(provider.send(email)).rejects.toThrow(/Greeting never received|timeout/i);
    } finally {
      provider.close();
      silent.close();
    }
  }, 15_000);
});

describe('SmtpProvider with a hostname that has several addresses', () => {
  it('keeps the reasons when every address refuses the connection', async () => {
    const port = await closedPort();
    const values: Record<string, unknown> = { SMTP_HOST: 'localhost', SMTP_PORT: port };
    const provider = new SmtpProvider({
      get: (key: string) => values[key],
    } as unknown as ConfigService<EnvironmentVariables, true>);

    try {
      const error = await provider.send(email).catch((e: unknown) => e);

      expect(error).toBeInstanceOf(SmtpDeliveryError);
      expect((error as Error).message).toMatch(/ECONNREFUSED/);
    } finally {
      provider.close();
    }
  });
});

describe('SmtpProvider when the server accepts the email but refuses the recipient', () => {
  /** A provider whose transport reports the given result instead of sending. */
  function providerReturning(result: object): SmtpProvider {
    const provider = providerFor(1025);
    provider.close();
    (provider as unknown as { transport: { sendMail: () => Promise<object> } }).transport = {
      sendMail: () => Promise.resolve(result),
    };
    return provider;
  }

  it('fails with the refusal’s reply code', async () => {
    const provider = providerReturning({
      messageId: '<x@test>',
      response: '250 OK',
      rejected: ['someone@example.com'],
      rejectedErrors: [
        { response: '550 5.1.1 No such user', responseCode: 550, code: 'EENVELOPE' },
      ],
    });

    const error = await provider.send(email).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(SmtpDeliveryError);
    expect(error).toMatchObject({
      permanent: true,
      responseCode: 550,
      code: 'EENVELOPE',
      message: 'SMTP server rejected the recipient: 550 5.1.1 No such user',
    });
  });

  it('falls back to the server’s response when there are no details', async () => {
    const provider = providerReturning({
      messageId: '<x@test>',
      response: '250 Accepted with problems',
      rejected: ['someone@example.com'],
    });

    const error = await provider.send(email).catch((e: unknown) => e);

    expect(error).toMatchObject({
      permanent: false,
      responseCode: null,
      code: null,
      message: 'SMTP server rejected the recipient: 250 Accepted with problems',
    });
  });
});

describe('isPermanentSmtpError', () => {
  it.each([550, 551, 552, 553, 554])('treats a %i reply as permanent', (code) => {
    expect(isPermanentSmtpError(code, 'EENVELOPE')).toBe(true);
  });

  it.each([421, 450, 451, 452])('retries a %i reply', (code) => {
    expect(isPermanentSmtpError(code, 'EENVELOPE')).toBe(false);
  });

  it('retries a failed login, even with a 5xx reply', () => {
    expect(isPermanentSmtpError(535, 'EAUTH')).toBe(false);
  });

  it.each(['ECONNECTION', 'ETIMEDOUT', 'ESOCKET', null])(
    'retries an error with no reply (%s)',
    (code) => {
      expect(isPermanentSmtpError(null, code)).toBe(false);
    },
  );
});
