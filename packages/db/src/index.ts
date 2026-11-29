import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from './generated/prisma/client.js';

export { Prisma, PrismaClient } from './generated/prisma/client.js';
export type {
  ApiKey,
  IdempotencyKey,
  Message,
  MessageEvent,
  User,
} from './generated/prisma/client.js';
export { MessageEventType, MessageStatus } from './generated/prisma/enums.js';

/** How long to wait for a database connection before failing. */
const CONNECTION_TIMEOUT_MS = 5_000;

/**
 * Creates the node-postgres driver adapter, which Prisma 7 requires for SQL
 * databases. node-postgres waits forever for a connection by default, so a
 * timeout is set: an unreachable database then fails requests and health
 * checks instead of hanging them.
 *
 * @param databaseUrl - The postgresql:// connection URL (string).
 * @returns PrismaPg - The adapter, with a 5-second connection timeout.
 */
export function createPrismaAdapter(databaseUrl: string): PrismaPg {
  return new PrismaPg({
    connectionString: databaseUrl,
    connectionTimeoutMillis: CONNECTION_TIMEOUT_MS,
  });
}

/**
 * Creates a Prisma client connected through the node-postgres adapter.
 *
 * @param databaseUrl - The postgresql:// connection URL (string).
 * @returns PrismaClient - The client. It connects on first use.
 */
export function createPrismaClient(databaseUrl: string): PrismaClient {
  return new PrismaClient({ adapter: createPrismaAdapter(databaseUrl) });
}
