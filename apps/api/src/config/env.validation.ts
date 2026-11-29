import { plainToInstance, Transform, Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsEmail,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUrl,
  Matches,
  Max,
  Min,
  MinLength,
  ValidateBy,
  validateSync,
} from 'class-validator';
import { parseMailbox } from '../emails/mailbox.js';

export enum NodeEnv {
  Development = 'development',
  Production = 'production',
  Test = 'test',
}

const URL_OPTIONS = { require_tld: false, require_protocol: true, protocols: ['http', 'https'] };

/**
 * Splits a comma-separated list of emails into trimmed, lowercase entries.
 *
 * @param value - The raw environment value (unknown).
 * @returns unknown - The list of emails, or the value unchanged when it isn't a
 *   string, so validation reports it.
 */
export function parseEmailList(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  return value
    .split(',')
    .map((email) => email.trim().toLowerCase())
    .filter((email) => email.length > 0);
}

/**
 * Every environment variable the API reads. The app refuses to start if any of
 * them is invalid, so a misconfigured deploy fails fast instead of half-working.
 */
export class EnvironmentVariables {
  @IsEnum(NodeEnv)
  NODE_ENV: NodeEnv = NodeEnv.Development;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(65535)
  API_PORT: number = 4000;

  @Matches(/^postgres(ql)?:\/\/\S+$/, { message: 'DATABASE_URL must be a postgresql:// URL' })
  DATABASE_URL: string;

  /** Redis for the BullMQ queues. Use rediss:// for TLS. A /N path picks the database number. */
  @Matches(/^rediss?:\/\/\S+$/, { message: 'REDIS_URL must be a redis:// or rediss:// URL' })
  REDIS_URL: string;

  /**
   * Sender for every email, e.g. `Neuron <noreply@neuron.example.com>`. In
   * production the domain must be verified in Resend.
   */
  @ValidateBy({
    name: 'isMailbox',
    validator: {
      validate: (value: unknown) => typeof value === 'string' && parseMailbox(value) !== null,
      defaultMessage: () =>
        'EMAIL_FROM must be an email, or a name and email like "Neuron <noreply@example.com>"',
    },
  })
  EMAIL_FROM: string;

  /** Dashboard origin: where sign-in redirects back to, and the only CORS origin allowed. */
  @IsUrl(URL_OPTIONS)
  WEB_URL: string;

  @IsString()
  @IsNotEmpty()
  GOOGLE_CLIENT_ID: string;

  @IsString()
  @IsNotEmpty()
  GOOGLE_CLIENT_SECRET: string;

  /** Must match an authorized redirect URI in the Google Cloud OAuth client. */
  @IsUrl(URL_OPTIONS)
  GOOGLE_CALLBACK_URL: string;

  /** Signs session tokens and cookies. Generate with `openssl rand -base64 48`. */
  @IsString()
  @MinLength(32)
  SESSION_SECRET: string;

  /** Comma-separated Google account emails allowed to sign in. */
  @Transform(({ value }) => parseEmailList(value))
  @ArrayMinSize(1, { message: 'ALLOWED_EMAILS must list at least one email' })
  @IsEmail({}, { each: true, message: 'ALLOWED_EMAILS must contain only valid emails' })
  ALLOWED_EMAILS: string[];

  /**
   * Cookie domain, e.g. `.neuron.example.com`, so the session cookie set by
   * api.neuron.example.com is sent by neuron.example.com. Leave unset locally.
   */
  @IsOptional()
  @Matches(/^\.?[a-z0-9.-]+$/i, { message: 'COOKIE_DOMAIN must be a domain name' })
  COOKIE_DOMAIN?: string;

  /**
   * How many proxies sit in front of the API and add X-Forwarded-For, so the
   * client's IP can be read for the per-IP limits. 1 behind Coolify's proxy;
   * 0 (trust no proxy) when the API is reached directly, as locally.
   */
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(5)
  TRUST_PROXY_HOPS: number = 0;

  // --- Rate limits. See docs/neuron-phase-1-plan.md for why each exists. ---

  /** Requests per API key per minute, over a sliding window. */
  @Type(() => Number)
  @IsInt()
  @Min(1)
  RATE_LIMIT_API_KEY_PER_MINUTE: number = 60;

  /** Emails a user can send per UTC day, across all their keys. Match your Resend plan's daily limit. */
  @Type(() => Number)
  @IsInt()
  @Min(1)
  RATE_LIMIT_EMAILS_PER_DAY: number = 500;

  /** Requests per client IP per minute, on every route except the health check. */
  @Type(() => Number)
  @IsInt()
  @Min(1)
  RATE_LIMIT_IP_PER_MINUTE: number = 300;

  /** Requests with an invalid API key per client IP per minute, before that IP is refused. */
  @Type(() => Number)
  @IsInt()
  @Min(1)
  RATE_LIMIT_FAILED_AUTH_PER_MINUTE: number = 20;
}

/**
 * Validates the environment when the API starts, so a misconfigured deploy
 * fails fast.
 *
 * @param config - The raw environment variables (Record<string, unknown>).
 * @returns EnvironmentVariables - The validated variables, with defaults and types applied.
 * @throws Error - Listing every invalid variable.
 */
export function validateEnv(config: Record<string, unknown>): EnvironmentVariables {
  const env = plainToInstance(EnvironmentVariables, config);
  const errors = validateSync(env, { skipMissingProperties: false });

  if (errors.length > 0) {
    const details = errors
      .map((error) => `  - ${error.property}: ${Object.values(error.constraints ?? {}).join('; ')}`)
      .join('\n');
    throw new Error(`Invalid environment variables:\n${details}`);
  }

  return env;
}
