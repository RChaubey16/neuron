import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { ApiKeyView, CreatedApiKey } from '@neuron/core';
import type { ApiKey, User } from '@neuron/db';
import { AuthService } from '../auth/auth.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { generateApiKey, hashApiKey, isWellFormedApiKey } from './api-key.js';

/** Most active (unrevoked) keys a user can have at once. */
export const MAX_ACTIVE_API_KEYS = 25;

/** lastUsedAt is updated at most this often per key, so busy keys don't write on every request. */
const LAST_USED_RESOLUTION_MS = 60_000;

/** A key as the API returns it. The shape is shared with the dashboard through packages/core. */
export type ApiKeyResponse = ApiKeyView<Date>;

/** A new key, including the full key, which is returned only once. */
export type CreatedApiKeyResponse = CreatedApiKey<Date>;

export interface AuthenticatedKey {
  apiKey: ApiKey;
  user: User;
}

/**
 * Picks the fields of an API key that the API returns, leaving out its hash.
 *
 * @param apiKey - The stored API key (ApiKey).
 * @returns ApiKeyResponse - The key's ID, name, prefix and timestamps.
 */
export function toApiKeyResponse(apiKey: ApiKey): ApiKeyResponse {
  return {
    id: apiKey.id,
    name: apiKey.name,
    prefix: apiKey.prefix,
    createdAt: apiKey.createdAt,
    lastUsedAt: apiKey.lastUsedAt,
    revokedAt: apiKey.revokedAt,
  };
}

@Injectable()
export class ApiKeysService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auth: AuthService,
  ) {}

  /**
   * Creates an API key for the user.
   *
   * @param userId - ID of the user the key belongs to (string).
   * @param name - Name to tell the key apart in the dashboard (string).
   * @returns Promise<CreatedApiKeyResponse> - The new key, including the full key,
   *   which is never returned again.
   * @throws ConflictException - When the user already has the maximum number of active keys.
   */
  async create(userId: string, name: string): Promise<CreatedApiKeyResponse> {
    const active = await this.prisma.apiKey.count({ where: { userId, revokedAt: null } });
    if (active >= MAX_ACTIVE_API_KEYS) {
      throw new ConflictException(
        `You can have at most ${MAX_ACTIVE_API_KEYS} active API keys. Revoke one first.`,
      );
    }

    const { key, prefix, hash } = generateApiKey();
    const apiKey = await this.prisma.apiKey.create({
      data: { userId, name, prefix, keyHash: hash },
    });
    return { ...toApiKeyResponse(apiKey), key };
  }

  /**
   * Lists all of the user's keys, newest first, including revoked ones.
   *
   * @param userId - ID of the user whose keys to list (string).
   * @returns Promise<ApiKeyResponse[]> - The keys, without their hashes.
   */
  async list(userId: string): Promise<ApiKeyResponse[]> {
    const keys = await this.prisma.apiKey.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });
    return keys.map(toApiKeyResponse);
  }

  /**
   * Revokes one of the user's keys. Revoking an already-revoked key succeeds
   * without changing it.
   *
   * @param userId - ID of the user revoking the key (string).
   * @param id - ID of the key to revoke (string).
   * @returns Promise<void> - Resolves once the key is revoked.
   * @throws NotFoundException - When the key doesn't exist or belongs to someone else.
   */
  async revoke(userId: string, id: string): Promise<void> {
    const apiKey = await this.prisma.apiKey.findFirst({ where: { id, userId } });
    if (!apiKey) {
      throw new NotFoundException('API key not found');
    }
    if (apiKey.revokedAt) return;

    await this.prisma.apiKey.update({ where: { id }, data: { revokedAt: new Date() } });
  }

  /**
   * Resolves a raw key from a request to its key and user, and records that
   * the key was used.
   *
   * @param rawKey - The key from the Authorization header (string).
   * @returns Promise<AuthenticatedKey | null> - The key and its user, or null for
   *   malformed, unknown or revoked keys, and for users no longer in ALLOWED_EMAILS.
   */
  async authenticate(rawKey: string): Promise<AuthenticatedKey | null> {
    if (!isWellFormedApiKey(rawKey)) return null;

    const found = await this.prisma.apiKey.findUnique({
      where: { keyHash: hashApiKey(rawKey) },
      include: { user: true },
    });
    if (!found || found.revokedAt || !this.auth.isAllowed(found.user.email)) return null;

    const { user, ...apiKey } = found;
    await this.recordUse(apiKey.id);
    return { apiKey, user };
  }

  /**
   * Updates the key's lastUsedAt, at most once a minute so busy keys don't
   * write on every request.
   *
   * @param id - ID of the key that was used (string).
   * @returns Promise<void> - Resolves once the update has run.
   */
  private async recordUse(id: string): Promise<void> {
    const now = new Date();
    const staleBefore = new Date(now.getTime() - LAST_USED_RESOLUTION_MS);
    await this.prisma.apiKey.updateMany({
      where: { id, OR: [{ lastUsedAt: null }, { lastUsedAt: { lt: staleBefore } }] },
      data: { lastUsedAt: now },
    });
  }
}
