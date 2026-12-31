import type { PasswordRule } from "./password";

/** Error codes the Exwave Auth API answers with, plus the client's own. */
export type ExwaveAuthErrorCode =
  | "managed_auth_not_enabled"
  | "sign_up_disabled"
  | "email_taken"
  | "username_taken"
  | "weak_password"
  | "invalid_code"
  | "invalid_credentials"
  | "email_not_verified"
  | "player_locked"
  | "not_invited"
  | "rate_limited"
  | "invalid_refresh_token"
  | "invalid_request"
  | "invalid_redirect_to"
  | "site_url_required"
  | "managed_auth_unavailable"
  | "unauthorized"
  | "unavailable"
  // The developer API, with an organization API key.
  | "permission_denied"
  | "platform_not_found"
  // Raised by this library, never by the API.
  | "invalid_publishable_key"
  | "network_error"
  | "invalid_response"
  | "not_signed_in"
  | "invalid_token"
  | "forbidden";

export class ExwaveAuthError extends Error {
  /** The API's `error` code, or one of the client codes above. */
  readonly code: ExwaveAuthErrorCode | (string & {});
  /** HTTP status of the failed call; 0 when the error never reached the API. */
  readonly status: number;
  /** Seconds to wait, from `Retry-After`, when the API rate limits. */
  readonly retryAfter: number | undefined;
  /**
   * On `weak_password`: the policy rules the password breaks, checked against
   * the platform's config. Empty when none could be named (the API answers
   * with the code alone).
   */
  readonly failedRules: PasswordRule[] | undefined;
  /** The request's ID, when the service sent one: include it when you ask Exwave for help. */
  readonly requestId: string | undefined;

  constructor(
    code: ExwaveAuthErrorCode | (string & {}),
    status = 0,
    retryAfter?: number,
    failedRules?: PasswordRule[],
    details?: { message?: string; requestId?: string },
  ) {
    super(details?.message ?? code);
    this.name = "ExwaveAuthError";
    this.code = code;
    this.status = status;
    this.retryAfter = retryAfter;
    this.failedRules = failedRules;
    this.requestId = details?.requestId;
  }
}

export function isExwaveAuthError(error: unknown): error is ExwaveAuthError {
  return error instanceof ExwaveAuthError;
}
