import { TEMPLATE_IDS, type TemplateId } from '@neuron/core';
import { Transform } from 'class-transformer';
import type { ValidationArguments } from 'class-validator';
import {
  IsEmail,
  IsIn,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  Length,
  Matches,
  MaxLength,
  ValidateBy,
  ValidateIf,
} from 'class-validator';

/** Largest HTML body accepted, in characters (512 KiB). */
export const MAX_HTML_LENGTH = 512 * 1024;
/** Largest plain-text body accepted, in characters (256 KiB). */
export const MAX_TEXT_LENGTH = 256 * 1024;
/** RFC 5322's limit for one header line. */
export const MAX_SUBJECT_LENGTH = 998;

/**
 * Trims a string field before it's validated. Other values pass through so
 * validation can reject them.
 *
 * @param params - class-transformer's transform parameters; only `value` is used ({ value: unknown }).
 * @returns unknown - The trimmed string, or the value unchanged.
 */
const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

/**
 * Checks whether a request uses a template, so its raw-HTML fields are optional.
 *
 * @param dto - The request body being validated (SendEmailDto).
 * @returns boolean - True when `templateId` is sent.
 */
const usesTemplate = (dto: SendEmailDto) => dto.templateId !== undefined;

/**
 * Refuses a field that can't be sent together with `templateId`.
 *
 * @param field - The field's name, for the message (string).
 * @returns PropertyDecorator - The validator.
 */
function NotWithTemplate(field: string): PropertyDecorator {
  return ValidateBy({
    name: 'notWithTemplate',
    validator: {
      validate: (_value: unknown, args?: ValidationArguments) =>
        (args?.object as SendEmailDto | undefined)?.templateId === undefined,
      defaultMessage: () => `${field} can't be sent with templateId: the template builds it`,
    },
  });
}

/**
 * The body of `POST /v1/emails`: either raw HTML (`subject`, `html`, optional
 * `text`) or a template (`templateId`, `variables`, optional `subject` to
 * replace the template's).
 */
export class SendEmailDto {
  /** One recipient address. */
  @Transform(trim)
  @IsEmail({}, { message: 'to must be a valid email address' })
  @MaxLength(320)
  to: string;

  /** Required with `html`; with a template, replaces the template's subject. */
  @ValidateIf((dto: SendEmailDto) => !usesTemplate(dto) || dto.subject !== undefined)
  @Transform(trim)
  @IsString()
  @Length(1, MAX_SUBJECT_LENGTH)
  // A line break in a header could be used to add other headers (e.g. Bcc).
  @Matches(/^[^\r\n]*$/, { message: 'subject must not contain line breaks' })
  subject?: string;

  /** The email's HTML. Required unless a template is used. */
  @ValidateIf((dto: SendEmailDto) => !usesTemplate(dto) || dto.html !== undefined)
  @NotWithTemplate('html')
  @IsString()
  @IsNotEmpty()
  @MaxLength(MAX_HTML_LENGTH)
  html?: string;

  /** Optional plain-text version for clients that don't show HTML. Templates make their own. */
  @IsOptional()
  @NotWithTemplate('text')
  @IsString()
  @IsNotEmpty()
  @MaxLength(MAX_TEXT_LENGTH)
  text?: string;

  /** Which template to build the email from. */
  @IsOptional()
  @IsIn(TEMPLATE_IDS, { message: `templateId must be one of: ${TEMPLATE_IDS.join(', ')}` })
  templateId?: TemplateId;

  /** The template's variables. Checked against the template by the service. */
  @ValidateIf((dto: SendEmailDto) => usesTemplate(dto) || dto.variables !== undefined)
  @ValidateBy({
    name: 'variablesNeedTemplate',
    validator: {
      validate: (_value: unknown, args?: ValidationArguments) =>
        (args?.object as SendEmailDto | undefined)?.templateId !== undefined,
      defaultMessage: () => 'variables can only be sent with templateId',
    },
  })
  @IsObject({ message: 'variables must be an object' })
  variables?: Record<string, unknown>;
}
