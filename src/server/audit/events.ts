// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

// The vocabulary of the activity log (B4). Action names follow the OWASP Logging Vocabulary
// cheat sheet (docs/security/vendor/cheatsheets/Logging_Vocabulary_Cheat_Sheet.md). Every field
// is an id or a code: the schema has no place for a name, an e-mail address, an IP address, a
// token, a request body or a correct value. Relative imports: `pnpm db:seed` loads this in plain
// Node.
import { z } from "zod";
import { PROVIDER_ID_PATTERN, PROVIDER_PROTOCOLS } from "../../lib/identity-providers.ts";
import { AUTH_REASON_PATTERN, CHECK_STATES, FERROEHR_STEPS } from "../../lib/integrations.ts";
import { JOIN_CODE_DAYS_MAX, JOIN_CODE_USES_MAX } from "../../lib/join-code.ts";
import { parseSignInMethod, type SignInMethod } from "../../lib/sign-in-method.ts";

/** Actions better-auth's sign-in, session and admin flows record. */
export const AUTH_AUDIT_ACTIONS = [
  "authn_login_success",
  "authn_login_fail",
  "authn_logout",
  "authz_role_change",
  "authz_endpoint_closed",
  "session_revoked",
  "session_expired",
  "user_created",
  "user_deleted",
  "user_banned",
  "user_unbanned",
  "user_deprovisioned",
  "user_reprovisioned",
] as const;

/**
 * Actions of eduLIMS's own flows: simulations and labs (D10, S10, #287), the test catalogue (D9,
 * #266), uploads (S4), the analyser register (B3, #35) and the integration status (B3, #227).
 */
export const EDULIMS_AUDIT_ACTIONS = [
  "simulation_created",
  "simulation_renamed",
  "simulation_deleted",
  "simulation_teacher_added",
  "simulation_teacher_removed",
  "simulation_started",
  "simulation_finished",
  "simulation_value_set",
  "simulation_value_changed",
  "simulation_value_removed",
  "simulation_limits_set",
  "lab_created",
  "lab_renamed",
  "lab_deleted",
  "lab_emails_added",
  "lab_email_removed",
  "lab_member_joined",
  "lab_member_moved",
  "lab_member_removed",
  "lab_join_code_enabled",
  "lab_join_code_regenerated",
  "lab_join_code_disabled",
  "lab_join_failed",
  "lab_logo_changed",
  "lab_patient_registered",
  "lab_patient_corrected",
  "lab_request_recorded",
  "lab_request_corrected",
  "lab_tolerance_set",
  "lab_measurement_recorded",
  "lab_result_released",
  "lab_result_record_failed",
  "lab_result_record_requeued",
  "test_created",
  "test_changed",
  "test_retired",
  "test_restored",
  "upload_complete",
  "upload_linked",
  "upload_validation_fail",
  "upload_delete",
  "idp_created",
  "idp_updated",
  "idp_enabled",
  "idp_disabled",
  "idp_deleted",
  "idp_secret_rotated",
  "idp_metadata_refreshed",
  "idp_tested",
  "admin_grant_created",
  "admin_grant_applied",
  "admin_grant_revoked",
  "analyser_created",
  "analyser_updated",
  "analyser_retired",
  "integration_state_changed",
  "scim_token_created",
  "scim_token_rotated",
  "scim_token_revoked",
  "scim_token_refused",
  "scim_user_created",
  "scim_user_updated",
  "scim_user_deleted",
  "scim_user_read",
  "scim_group_created",
  "scim_group_updated",
  "scim_group_deleted",
  "scim_group_read",
] as const;

/**
 * Actions eduLIMS records about itself, with no target: the retention prune (B4) and the data-key
 * rotation of `idp rekey` (ASVS V11.1.1).
 */
export const SYSTEM_AUDIT_ACTIONS = ["sys_retention_prune", "sys_data_key_rotated"] as const;

/** Every action the activity log accepts. */
export const AUDIT_ACTIONS = [
  ...AUTH_AUDIT_ACTIONS,
  ...EDULIMS_AUDIT_ACTIONS,
  ...SYSTEM_AUDIT_ACTIONS,
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

/** The kinds of object an event can be about. */
export const AUDIT_TARGET_TYPES = [
  "user",
  "session",
  "simulation",
  "lab",
  "test",
  "upload",
  "identity_provider",
  "admin_grant",
  "analyser",
  "scim_user",
  "scim_group",
  "integration",
] as const;
export type AuditTargetType = (typeof AUDIT_TARGET_TYPES)[number];

/** The target type each action is about; a `sys_` action has none. */
export type AuditTargetOf<A extends AuditAction> = A extends `sys_${string}`
  ? never
  : A extends `session_${string}`
    ? "session"
    : A extends `simulation_${string}`
      ? "simulation"
      : A extends `lab_${string}`
        ? "lab"
        : A extends `test_${string}`
          ? "test"
          : A extends `upload_${string}`
            ? "upload"
            : A extends `idp_${string}`
              ? "identity_provider"
              : A extends `admin_grant_${string}`
                ? "admin_grant"
                : A extends `analyser_${string}`
                  ? "analyser"
                  : A extends `scim_token_${string}`
                    ? "identity_provider"
                    : A extends `scim_user_${string}`
                      ? "scim_user"
                      : A extends `scim_group_${string}`
                        ? "scim_group"
                        : A extends `integration_${string}`
                          ? "integration"
                          : "user";

/**
 * Returns the target type an action is about (the runtime form of {@link AuditTargetOf}), or
 * `null` for a `sys_` action, which has no target.
 */
export function targetTypeOf(action: AuditAction): AuditTargetType | null {
  if (action.startsWith("sys_")) return null;
  if (action.startsWith("session_")) return "session";
  if (action.startsWith("simulation_")) return "simulation";
  if (action.startsWith("lab_")) return "lab";
  if (action.startsWith("test_")) return "test";
  if (action.startsWith("upload_")) return "upload";
  if (action.startsWith("idp_")) return "identity_provider";
  if (action.startsWith("admin_grant_")) return "admin_grant";
  if (action.startsWith("analyser_")) return "analyser";
  if (action.startsWith("scim_token_")) return "identity_provider";
  if (action.startsWith("scim_user_")) return "scim_user";
  if (action.startsWith("scim_group_")) return "scim_group";
  if (action.startsWith("integration_")) return "integration";
  return "user";
}

export const AUDIT_OUTCOMES = ["success", "failure", "refused"] as const;
/** `refused`: an access decision said no; `failure`: the action went wrong. */
export type AuditOutcome = (typeof AUDIT_OUTCOMES)[number];

/** How a user signed in: an identity provider (its provider id), or the development login. */
export type AuditProvider = SignInMethod;

/** Returns `value` when it names an {@link AuditProvider}, else `undefined`. */
export function auditProvider(value: unknown): AuditProvider | undefined {
  return parseSignInMethod(value) ?? undefined;
}

/** Who acted: a signed-in user, eduLIMS itself, or someone not signed in. */
export type AuditActor = { type: "user"; id: string } | { type: "system" } | { type: "anonymous" };

const ROLE_SET = /^(student|teacher|admin)(,(student|teacher|admin)){0,2}$/;

/**
 * The only keys an event's metadata may carry. A strict object: an unknown key, such as one that
 * would hold a name or an e-mail address, fails the parse.
 */
export const auditMetadataSchema = z.strictObject({
  roles: z.string().regex(ROLE_SET).optional(),
  previous_roles: z.string().regex(ROLE_SET).optional(),
  ban_expires_at: z.iso.datetime({ offset: true }).optional(),
  /** The identity provider an `idp_*`, `admin_grant_*` or `scim_*` event is about. */
  provider_id: z.string().regex(PROVIDER_ID_PATTERN).optional(),
  protocol: z.enum(PROVIDER_PROTOCOLS).optional(),
  /** The names of the settings an `idp_updated` or a `test_changed` changed: never their values. */
  fields: z
    .array(z.string().regex(/^[a-z][a-z_]{0,39}$/))
    .max(40)
    .optional(),
  /**
   * The PKCE attestation: `true` on an `idp_created` that gives it, its new value on an
   * `idp_updated` that changes it.
   */
  attest_pkce: z.boolean().optional(),
  /** How many sessions an `idp_disabled` ended. */
  sessions_ended: z.number().int().min(0).optional(),
  /** The simulation a `lab_*` or `upload_*` event belongs to (D10, B4). */
  simulation_id: z.uuid().optional(),
  /** The lab an `upload_*` event belongs to, the uploader's own (S10, B4). */
  lab_id: z.uuid().optional(),
  /** The catalogue test a `simulation_value_*`, `simulation_limits_set`, `lab_tolerance_set` or result event is about (D10, S13, S15). */
  test_id: z.uuid().optional(),
  /** The correct value a `simulation_value_*` event is about: its id, never the value (D10). */
  correct_value_id: z.uuid().optional(),
  /** The tolerance a `lab_tolerance_set` stored, or a `lab_result_released` kept: its id, never its limits (S13, S15). */
  tolerance_id: z.uuid().optional(),
  /** The person a `simulation_teacher_*` or `lab_member_*` event is about: an id only. */
  user_id: z.string().min(1).max(128).optional(),
  /** The lab a `lab_member_moved` took the student from. */
  previous_lab_id: z.uuid().optional(),
  /** The measurement a `lab_measurement_recorded` or `lab_result_released` is about: never its value (S14, S15). */
  measurement_id: z.uuid().optional(),
  /** The patient a `lab_patient_*` event is about: its id, never a detail (S11, E4). */
  patient_id: z.uuid().optional(),
  /** The request a `lab_request_*` or result event is about: its id, never a field (S12, E4). */
  lab_request_id: z.uuid().optional(),
  /** The HTTP status FerroEHR refused a result write with, on a `lab_result_record_failed` (#442). */
  http_status: z.number().int().min(100).max(599).optional(),
  /** FerroEHR's problem code of that refusal (`validation-failed`), never its detail text (#442). */
  openehr_code: z
    .string()
    .regex(/^[a-z0-9-]{1,64}$/)
    .optional(),
  /** How a student came into a lab, on a `lab_member_joined` (S10). */
  join_via: z.enum(["email", "code"]).optional(),
  /** What a `lab_logo_changed` did to the lab's logo (#292); never the image or its name. */
  logo_change: z.enum(["added", "replaced", "removed"]).optional(),
  /**
   * How many addresses a `lab_emails_added` stored, or a `lab_member_moved` or
   * `lab_member_removed` dropped from waiting (#330): a count, never an address; or how many
   * join codes a `simulation_finished` deleted (review of #392), never a code.
   */
  count: z.number().int().min(0).optional(),
  /** The term and the most joins a teacher chose for a lab's join code (#288); never the code. */
  valid_days: z.number().int().min(1).max(JOIN_CODE_DAYS_MAX).optional(),
  max_uses: z.number().int().min(1).max(JOIN_CODE_USES_MAX).optional(),
  /** The outcome code of an `idp_tested` sign-in. */
  test_outcome: z
    .string()
    .regex(/^[a-z_]{1,40}$/)
    .optional(),
  /** How many rows a `sys_retention_prune` removed, per kind: counts only. */
  removed_audit_events: z.number().int().min(0).optional(),
  removed_sessions: z.number().int().min(0).optional(),
  /** How many unlinked lab addresses a `sys_retention_prune` removed: a count, never an address. */
  removed_waiting_addresses: z.number().int().min(0).optional(),
  removed_admin_grants: z.number().int().min(0).optional(),
  /** The analyser status after the change (B3); a code, never free text. */
  analyser_status: z.enum(["in_use", "maintenance", "retired"]).optional(),
  /** The state an `integration_state_changed` moved to, and the state it left (B3, #227). */
  check_state: z.enum(CHECK_STATES).optional(),
  previous_check_state: z.enum([...CHECK_STATES, "not_checked"]).optional(),
  /** The FerroEHR step that failed, of an `integration_state_changed` (#227). */
  check_step: z.enum(FERROEHR_STEPS).optional(),
  /** The refusal code a service gave eduLIMS's credentials (RFC 6749 §5.2), never free text. */
  auth_reason: z.string().regex(AUTH_REASON_PATTERN).optional(),
  /** When the SCIM token a `scim_token_created` or `scim_token_rotated` issued expires (#45). */
  token_expires_at: z.iso.datetime({ offset: true }).optional(),
  /**
   * How many refused requests one `scim_token_refused` row (#45), or one anonymous
   * `authz_endpoint_closed` row (#356), stands for.
   */
  refused_count: z.number().int().min(1).optional(),
  /** Until when the token a `scim_token_rotated` replaced keeps working (#45). */
  previous_token_valid_until: z.iso.datetime({ offset: true }).optional(),
  /** How many provider configs and ID tokens a `sys_data_key_rotated` re-encrypted. */
  resealed_providers: z.number().int().min(0).optional(),
  resealed_id_tokens: z.number().int().min(0).optional(),
});
export type AuditMetadata = z.infer<typeof auditMetadataSchema>;

/** One activity-log event, typed by its action. */
export type AuditEvent = {
  [A in AuditAction]: {
    action: A;
    actor: AuditActor;
    outcome: AuditOutcome;
    target?: { type: AuditTargetOf<A>; id: string };
    /** A machine-readable code (`role_conflict`, `cannot_change_own_roles`). */
    reason?: string;
    provider?: AuditProvider;
    requestId?: string;
    /** Defaults to the database's `now()`. */
    occurredAt?: Date;
    metadata?: AuditMetadata;
  };
}[AuditAction];

/** The pattern of a reason code; {@link toReasonCode} maps a better-auth error code onto it. */
export const REASON_CODE = /^[a-z0-9_]{1,64}$/;

/** The pattern a request id from the reverse proxy (`X-Request-Id`) must match to be kept. */
export const REQUEST_ID = /^[A-Za-z0-9._:-]{1,128}$/;

const id = z.string().min(1).max(128);

/** The runtime check of an {@link AuditEvent}; the database CHECKs hold the same rules. */
export const auditEventSchema = z
  .strictObject({
    action: z.enum(AUDIT_ACTIONS),
    actor: z.discriminatedUnion("type", [
      z.strictObject({ type: z.literal("user"), id }),
      z.strictObject({ type: z.literal("system") }),
      z.strictObject({ type: z.literal("anonymous") }),
    ]),
    outcome: z.enum(AUDIT_OUTCOMES),
    target: z.strictObject({ type: z.enum(AUDIT_TARGET_TYPES), id }).optional(),
    reason: z.string().regex(REASON_CODE).optional(),
    provider: z
      .string()
      .refine((value) => parseSignInMethod(value) !== null)
      .optional(),
    requestId: z.string().regex(REQUEST_ID).optional(),
    occurredAt: z.date().optional(),
    metadata: auditMetadataSchema.optional(),
  })
  .refine((event) => !event.target || event.target.type === targetTypeOf(event.action), {
    message: "target type does not match the action",
    path: ["target", "type"],
  });

/**
 * Returns a better-auth error code as a reason code (`INVALID_EMAIL_OR_PASSWORD` becomes
 * `invalid_email_or_password`), or `undefined` when nothing usable is left.
 */
export function toReasonCode(code: unknown): string | undefined {
  if (typeof code !== "string") return undefined;
  const snake = code.toLowerCase().replace(/[^a-z0-9_]+/g, "_");
  let start = 0;
  while (snake[start] === "_") start += 1;
  let end = snake.length;
  while (end > start && snake[end - 1] === "_") end -= 1;
  const reason = snake.slice(start, end).slice(0, 64);
  return REASON_CODE.test(reason) ? reason : undefined;
}

/** Returns a request id from the reverse proxy when it has the expected shape, else `undefined`. */
export function toRequestId(value: string | null | undefined): string | undefined {
  return value && REQUEST_ID.test(value) ? value : undefined;
}
