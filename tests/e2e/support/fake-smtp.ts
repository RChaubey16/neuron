import { createServer, type AddressInfo, type Server, type Socket } from 'node:net';

/** An email the fake server accepted. */
export interface CapturedEmail {
  /** Recipients from the RCPT TO commands. */
  to: string[];
  /** Headers, by lowercase name; folded lines are joined. */
  headers: Record<string, string>;
  /** Everything after the headers, as sent (it may be MIME-encoded). */
  body: string;
}

export interface FakeSmtp {
  port: number;
  /** Every email accepted so far, oldest first. */
  received: CapturedEmail[];
  close(): Promise<void>;
}

/** Recipients whose address starts with this are refused with a permanent 550. */
export const REJECTED_PREFIX = 'reject';

/**
 * Splits a raw message into its headers and body, joining folded header lines.
 *
 * @param raw - The message as sent after DATA, without the final dot (string).
 * @param to - The recipients from RCPT TO (string[]).
 * @returns CapturedEmail - The recipients, headers and body.
 */
function parseMessage(raw: string, to: string[]): CapturedEmail {
  const split = raw.indexOf('\r\n\r\n');
  const head = split >= 0 ? raw.slice(0, split) : raw;
  const body = split >= 0 ? raw.slice(split + 4) : '';
  const headers: Record<string, string> = {};
  for (const line of head.replace(/\r\n[ \t]+/g, ' ').split('\r\n')) {
    const colon = line.indexOf(':');
    if (colon > 0)
      headers[line.slice(0, colon).trim().toLowerCase()] = line.slice(colon + 1).trim();
  }
  return { to, headers, body };
}

/**
 * Starts a minimal SMTP server on a free local port. It speaks just enough
 * SMTP for nodemailer (no TLS, no AUTH, one command at a time), accepts every
 * email and keeps it in `received`, except for recipients starting with
 * `reject`, which get `550 5.1.1 No such user`.
 *
 * @returns Promise<FakeSmtp> - Its port, the emails it received, and a way to stop it.
 */
export async function startFakeSmtp(): Promise<FakeSmtp> {
  const received: CapturedEmail[] = [];
  const sockets = new Set<Socket>();

  const server: Server = createServer((socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.write('220 fake.test ESMTP\r\n');

    let buffer = '';
    let inData = false;
    let recipients: string[] = [];

    socket.on('data', (chunk: Buffer) => {
      buffer += chunk.toString('utf8');
      for (;;) {
        if (inData) {
          const end = buffer.indexOf('\r\n.\r\n');
          if (end < 0) return;
          received.push(parseMessage(buffer.slice(0, end), recipients));
          buffer = buffer.slice(end + 5);
          inData = false;
          recipients = [];
          socket.write('250 OK: queued\r\n');
          continue;
        }

        const end = buffer.indexOf('\r\n');
        if (end < 0) return;
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        const command = line.slice(0, 4).toUpperCase();

        if (command === 'RCPT') {
          const address = /<([^>]*)>/.exec(line)?.[1] ?? '';
          if (address.startsWith(REJECTED_PREFIX)) {
            socket.write('550 5.1.1 No such user\r\n');
          } else {
            recipients.push(address);
            socket.write('250 OK\r\n');
          }
        } else if (command === 'DATA') {
          inData = true;
          socket.write('354 End data with <CR><LF>.<CR><LF>\r\n');
        } else if (command === 'QUIT') {
          socket.end('221 Bye\r\n');
          return;
        } else if (command === 'RSET') {
          recipients = [];
          socket.write('250 OK\r\n');
        } else {
          // EHLO, HELO, MAIL, NOOP: accepted, with no extensions offered.
          socket.write('250 OK\r\n');
        }
      }
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;

  return {
    port,
    received,
    close: async () => {
      for (const socket of sockets) socket.destroy();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
