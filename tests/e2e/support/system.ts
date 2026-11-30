import { type ChildProcess, execFileSync, spawn } from 'node:child_process';
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { createServer, type AddressInfo } from 'node:net';
import { resolve } from 'node:path';
import { createPrismaClient, type PrismaClient } from '@neuron/db';
import { Redis } from 'ioredis';
import { Client } from 'pg';
import { type FakeSmtp, startFakeSmtp } from './fake-smtp.js';

const ROOT = resolve(__dirname, '../../..');

/** A database and Redis database of their own, so the e2e tests never touch the others'. */
const DATABASE_URL =
  process.env['E2E_DATABASE_URL'] ?? 'postgresql://neuron:neuron@localhost:5432/neuron_e2e_test';
const REDIS_URL = process.env['E2E_REDIS_URL'] ?? 'redis://localhost:6379/3';

export const SESSION_SECRET = 'e2e-session-secret-that-is-long-enough-123';
export const ALLOWED_EMAIL = 'e2e@example.com';
export const EMAIL_FROM = 'Neuron E2E <noreply@neuron.test>';

/** The running system: the API's address, the fake SMTP server, and direct database access. */
export interface System {
  apiUrl: string;
  smtp: FakeSmtp;
  prisma: PrismaClient;
  /** Output of the API and worker processes, for debugging a failure. */
  logs: string[];
  stop(): Promise<void>;
}

/**
 * Finds a free local TCP port.
 *
 * @returns Promise<number> - A port nothing is listening on.
 */
async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const { port } = server.address() as AddressInfo;
  await new Promise<void>((done) => server.close(() => done()));
  return port;
}

/**
 * Creates the e2e database if it doesn't exist, applies every migration, and
 * empties it and the e2e Redis database, so each run starts clean.
 *
 * @returns Promise<void> - Resolves once both are ready and empty.
 * @throws Error - When Postgres or Redis can't be reached (run `pnpm infra:up`).
 */
async function prepareStorage(): Promise<void> {
  const url = new URL(DATABASE_URL);
  const name = url.pathname.slice(1);
  if (!/^[a-z0-9_]+$/.test(name)) throw new Error(`Unexpected e2e database name: ${name}`);

  const adminUrl = new URL(url);
  adminUrl.pathname = '/postgres';
  const admin = new Client({ connectionString: adminUrl.toString() });
  await admin.connect().catch((error: unknown) => {
    throw new Error(
      `Can't reach Postgres at ${url.host}. Start it with \`pnpm infra:up\`.\n${String(error)}`,
    );
  });
  try {
    const exists = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [name]);
    if (exists.rowCount === 0) await admin.query(`CREATE DATABASE "${name}"`);
  } finally {
    await admin.end();
  }

  const dbPackage = resolve(ROOT, 'packages/db');
  execFileSync(resolve(dbPackage, 'node_modules/.bin/prisma'), ['migrate', 'deploy'], {
    cwd: dbPackage,
    env: { ...process.env, DATABASE_URL },
    stdio: 'pipe',
  });

  const client = new Client({ connectionString: DATABASE_URL });
  await client.connect();
  try {
    await client.query('TRUNCATE TABLE "messages", "api_keys", "users" CASCADE');
  } finally {
    await client.end();
  }

  const redis = new Redis(REDIS_URL, { lazyConnect: true, maxRetriesPerRequest: 1 });
  try {
    await redis.connect();
    await redis.flushdb();
  } finally {
    redis.disconnect();
  }
}

/**
 * Starts one of the built apps (`apps/<name>/dist/main.js`) as a child process,
 * as production runs it, collecting its output into `logs`.
 *
 * @param name - `api` or `worker` ('api' | 'worker').
 * @param env - Its environment variables (Record<string, string>).
 * @param logs - Where to collect its output (string[]).
 * @returns ChildProcess - The running process.
 */
function startApp(
  name: 'api' | 'worker',
  env: Record<string, string>,
  logs: string[],
): ChildProcess {
  const child = spawn(process.execPath, ['--enable-source-maps', 'dist/main.js'], {
    cwd: resolve(ROOT, 'apps', name),
    env: { PATH: process.env['PATH'] ?? '', ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const collect = (chunk: Buffer) => logs.push(`[${name}] ${chunk.toString().trimEnd()}`);
  child.stdout?.on('data', collect);
  child.stderr?.on('data', collect);
  return child;
}

/**
 * Waits until a health endpoint answers 200.
 *
 * @param url - The health check's URL (string).
 * @param child - The process behind it, to fail fast if it exits (ChildProcess).
 * @param logs - Its output, included in the error (string[]).
 * @returns Promise<void> - Resolves once it's healthy.
 * @throws Error - When the process exits or isn't healthy within 30 seconds.
 */
async function waitUntilHealthy(url: string, child: ChildProcess, logs: string[]): Promise<void> {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Process for ${url} exited with ${child.exitCode}:\n${logs.join('\n')}`);
    }
    const ok = await fetch(url)
      .then((response) => response.ok)
      .catch(() => false);
    if (ok) return;
    await new Promise((done) => setTimeout(done, 200));
  }
  throw new Error(`${url} wasn't healthy within 30 seconds:\n${logs.join('\n')}`);
}

/**
 * Stops a child process with SIGTERM, as Docker does, and waits for it to exit.
 *
 * @param child - The process (ChildProcess).
 * @returns Promise<void> - Resolves once it has exited.
 */
async function stopApp(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null) return;
  await new Promise<void>((done) => {
    child.once('exit', () => done());
    child.kill('SIGTERM');
  });
}

/**
 * Starts the whole system for the e2e tests: clean storage, the fake SMTP
 * server, and the built API and worker pointed at them.
 *
 * @returns Promise<System> - The running system.
 * @throws Error - When storage can't be prepared or an app doesn't become healthy.
 */
export async function startSystem(): Promise<System> {
  await prepareStorage();
  const smtp = await startFakeSmtp();
  const [apiPort, workerHealthPort] = [await freePort(), await freePort()];
  const logs: string[] = [];

  const shared = { NODE_ENV: 'test', DATABASE_URL, REDIS_URL };
  const api = startApp(
    'api',
    {
      ...shared,
      API_PORT: String(apiPort),
      EMAIL_FROM,
      WEB_URL: 'http://localhost:3999',
      GOOGLE_CLIENT_ID: 'e2e-client-id.apps.googleusercontent.com',
      GOOGLE_CLIENT_SECRET: 'e2e-client-secret',
      GOOGLE_CALLBACK_URL: `http://localhost:${apiPort}/auth/google/callback`,
      SESSION_SECRET,
      ALLOWED_EMAILS: ALLOWED_EMAIL,
    },
    logs,
  );
  const worker = startApp(
    'worker',
    {
      ...shared,
      EMAIL_PROVIDER: 'smtp',
      SMTP_HOST: '127.0.0.1',
      SMTP_PORT: String(smtp.port),
      SMTP_SECURE: 'false',
      WORKER_CONCURRENCY: '2',
      WORKER_HEALTH_PORT: String(workerHealthPort),
    },
    logs,
  );

  const apiUrl = `http://127.0.0.1:${apiPort}`;
  try {
    await Promise.all([
      waitUntilHealthy(`${apiUrl}/health`, api, logs),
      waitUntilHealthy(`http://127.0.0.1:${workerHealthPort}/health`, worker, logs),
    ]);
  } catch (error) {
    await Promise.all([stopApp(api), stopApp(worker), smtp.close()]);
    throw error;
  }

  const prisma = createPrismaClient(DATABASE_URL);
  return {
    apiUrl,
    smtp,
    prisma,
    logs,
    stop: async () => {
      await Promise.all([stopApp(api), stopApp(worker)]);
      await Promise.all([smtp.close(), prisma.$disconnect()]);
    },
  };
}

/**
 * Creates the allowed user and an API key for it, the way the dashboard would.
 *
 * @param prisma - Access to the e2e database (PrismaClient).
 * @returns Promise<{ userId: string; key: string }> - The user's ID and the full key.
 */
export async function createUserWithKey(
  prisma: PrismaClient,
): Promise<{ userId: string; key: string }> {
  const user = await prisma.user.upsert({
    where: { email: ALLOWED_EMAIL },
    create: { googleId: 'e2e-google-id', email: ALLOWED_EMAIL, name: 'E2E' },
    update: {},
  });
  const key = `nrn_${randomBytes(32).toString('base64url')}`;
  await prisma.apiKey.create({
    data: {
      userId: user.id,
      name: 'e2e',
      prefix: key.slice(0, 12),
      keyHash: createHash('sha256').update(key).digest('hex'),
    },
  });
  return { userId: user.id, key };
}

/**
 * Signs a session token for a user, as the API does after a Google sign-in.
 *
 * @param userId - The user's ID (string).
 * @returns string - A `neuron_session=<token>` Cookie header value.
 */
export function sessionCookie(userId: string): string {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: userId, iat: now, exp: now + 600 })}`;
  const signature = createHmac('sha256', SESSION_SECRET).update(unsigned).digest('base64url');
  return `neuron_session=${unsigned}.${signature}`;
}
