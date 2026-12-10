// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

// Display text for the activity log screen (#36, B4): outcomes, actors and targets, reason
// codes, and the metadata of an event as readable, translated parts. The log holds codes; this
// is the one place they become words.
import { m } from "@/i18n/messages";
import {
  analyserStatusLabel,
  ferroEhrStepLabel,
  integrationLabel,
  integrationStateLabel,
} from "@/lib/i18n/analyser-labels";
import { formatDateTime, formatNumber } from "@/lib/i18n/format";
import { rolesLabel } from "@/lib/i18n/labels";
import { type ProviderLabels, signInMethodLabel } from "@/lib/i18n/user-labels";
import { parseIntegration } from "@/lib/integrations";
import { isRole, type Role } from "@/lib/roles";
import type {
  AuditMetadata,
  AuditOutcome,
  AuditProvider,
  AuditTargetType,
} from "@/server/audit/events";

/** Returns the name of an outcome as the activity table's status shows it ("Succeeded"). */
export function activityOutcomeLabel(outcome: AuditOutcome): string {
  switch (outcome) {
    case "success":
      return m.admin_activity_outcome_success();
    case "failure":
      return m.admin_activity_outcome_failure();
    case "refused":
      return m.admin_activity_outcome_refused();
    default: {
      const unknown: never = outcome;
      return unknown;
    }
  }
}

/** Returns the name of who acted when it was not a user: eduLIMS itself, or someone not signed in. */
export function activityNonUserActorLabel(actor: "system" | "anonymous"): string {
  return actor === "system" ? m.admin_activity_actor_system() : m.admin_activity_actor_anonymous();
}

/** An object an event is about, other than a user. */
export interface ActivityObjectTarget {
  type: Exclude<AuditTargetType, "user">;
  id: string;
}

/**
 * Returns what a non-user target is: its kind, and for an identity provider its name from
 * `labels` (its id when it has none, such as a deleted provider).
 */
export function activityTargetLabel(
  target: ActivityObjectTarget,
  labels: ProviderLabels = {},
): string {
  switch (target.type) {
    case "session":
      return m.admin_activity_target_session();
    case "simulation":
      return m.admin_activity_target_simulation();
    case "lab":
      return m.admin_activity_target_lab();
    case "test":
      return m.admin_activity_target_test();
    case "upload":
      return m.admin_activity_target_upload();
    case "identity_provider":
      return m.admin_activity_target_identity_provider({ name: labels[target.id] ?? target.id });
    case "admin_grant":
      return m.admin_activity_target_admin_grant();
    case "analyser":
      return m.admin_activity_target_analyser();
    case "scim_user":
      return m.admin_activity_target_scim_user();
    case "scim_group":
      return m.admin_activity_target_scim_group();
    case "integration": {
      const integration = parseIntegration(target.id);
      const name = integration ? integrationLabel(integration) : target.id;
      return m.admin_activity_target_integration({ name });
    }
    default: {
      const unknown: never = target.type;
      return unknown;
    }
  }
}

const REASON_LABELS: Readonly<Record<string, () => string>> = {
  access_denied: m.admin_activity_reason_access_denied,
  account_deprovisioned: m.admin_activity_reason_account_deprovisioned,
  address_domain: m.admin_activity_reason_address_domain,
  email_fold_collision: m.admin_activity_reason_email_fold,
  http_404: m.admin_activity_reason_not_found,
  provider_disabled: m.admin_activity_reason_provider_disabled,
  token_expired: m.admin_activity_reason_token_expired,
  token_missing: m.admin_activity_reason_token_missing,
  token_refused: m.admin_activity_reason_token_refused,
  token_revoked: m.admin_activity_reason_token_revoked,
  token_unknown: m.admin_activity_reason_token_unknown,
  uniqueness: m.admin_activity_reason_uniqueness,
  user_deprovisioned: m.admin_activity_reason_user_deprovisioned,
  admin_grant: m.admin_activity_reason_admin_grant,
  admin_grant_override: m.admin_activity_reason_admin_grant_override,
  admin_revoke: m.admin_activity_reason_admin_revoke,
  banned_user: m.admin_activity_reason_banned_user,
  cannot_change_own_roles: m.admin_activity_reason_own_roles,
  cannot_delete_self: m.admin_activity_reason_cannot_delete_self,
  last_admin: m.admin_activity_reason_last_admin,
  has_students: m.admin_activity_reason_has_students,
  has_records: m.admin_activity_reason_has_records,
  invalid_input: m.admin_activity_reason_invalid_input,
  another_running: m.admin_activity_reason_another_running,
  missing_limits: m.admin_activity_reason_missing_limits,
  not_prepared: m.admin_activity_reason_not_prepared,
  running: m.admin_activity_reason_running,
  not_running: m.admin_activity_reason_not_running,
  test_not_found: m.admin_activity_reason_test_not_found,
  test_retired: m.admin_activity_reason_test_retired,
  test_removed: m.admin_activity_reason_test_removed,
  requester_required: m.admin_activity_reason_requester_required,
  released: m.admin_activity_reason_released,
  no_tolerance: m.admin_activity_reason_no_tolerance,
  tolerance_changed: m.admin_activity_reason_tolerance_changed,
  ehr_pending: m.admin_activity_reason_ehr_pending,
  release_missing: m.admin_activity_reason_release_missing,
  release_no_patient: m.admin_activity_reason_release_no_patient,
  release_unknown_source: m.admin_activity_reason_release_unknown_source,
  uid_conflict: m.admin_activity_reason_uid_conflict,
  foreign_contribution: m.admin_activity_reason_foreign_contribution,
  value_invalid: m.admin_activity_reason_value_invalid,
  not_manual_test: m.admin_activity_reason_not_manual_test,
  source_mismatch: m.admin_activity_reason_source_mismatch,
  lab_has_students: m.admin_activity_reason_lab_has_students,
  in_other_lab: m.admin_activity_reason_in_other_lab,
  in_other_simulation: m.admin_activity_reason_in_other_simulation,
  simulation_finished: m.admin_activity_reason_simulation_finished,
  last_teacher: m.admin_activity_reason_last_teacher,
  only_simulation_teacher: m.admin_activity_reason_only_simulation_teacher,
  invalid_email_or_password: m.admin_activity_reason_invalid_password,
  no_edulims_role: m.admin_activity_reason_no_role,
  not_a_teacher: m.admin_activity_reason_not_a_teacher,
  role_conflict: m.admin_activity_reason_role_conflict,
  roles_changed: m.admin_activity_reason_roles_changed,
  endpoint_closed: m.admin_activity_reason_endpoint_closed,
  not_an_admin: m.admin_activity_reason_not_an_admin,
  roles_not_local: m.admin_activity_reason_roles_not_local,
  sign_in_refused: m.admin_activity_reason_sign_in_refused,
  state_not_found: m.admin_activity_reason_state_not_found,
  user_banned: m.admin_activity_reason_user_banned,
  user_deleted: m.admin_activity_reason_user_deleted,
  unknown_code: m.admin_activity_reason_unknown_code,
  malformed_code: m.admin_activity_reason_malformed_code,
  code_expired: m.admin_activity_reason_code_expired,
  code_used_up: m.admin_activity_reason_code_used_up,
  lab_deleted: m.admin_activity_reason_lab_deleted,
  removed: m.admin_activity_reason_removed,
  not_a_student: m.admin_activity_reason_not_a_student,
  rate_limited_user: m.admin_activity_reason_rate_limited_user,
  rate_limited_ip: m.admin_activity_reason_rate_limited_ip,
  timeout: m.admin_activity_reason_check_timeout,
  unreachable: m.admin_activity_reason_check_unreachable,
  auth_refused: m.admin_activity_reason_check_auth_refused,
  http_client_error: m.admin_activity_reason_check_http_client,
  http_server_error: m.admin_activity_reason_check_http_server,
  unexpected_response: m.admin_activity_reason_check_unexpected,
  template_missing: m.admin_activity_reason_check_template_missing,
  readiness_down: m.admin_activity_reason_check_readiness_down,
};

/**
 * Returns the reason of an event in words. A code this version has no words for is shown as the
 * code itself, labelled as one, so nothing the log holds is hidden.
 */
export function activityReasonLabel(code: string): string {
  const label = Object.hasOwn(REASON_LABELS, code) ? REASON_LABELS[code] : undefined;
  return label ? label() : m.admin_activity_reason_code({ code });
}

/** Returns the result of an identity provider's test sign-in in words. */
export function activityTestOutcomeLabel(outcome: string): string {
  if (outcome === "roles") return m.admin_activity_test_roles();
  if (outcome === "local") return m.admin_activity_test_local();
  if (outcome === "default") return m.admin_activity_test_default();
  return activityReasonLabel(outcome);
}

function roleList(value: string): Role[] {
  return value.split(",").filter(isRole);
}

/** Returns how a student came into a lab, in words (S10). */
export function joinViaLabel(via: NonNullable<AuditMetadata["join_via"]>): string {
  switch (via) {
    case "email":
      return m.admin_activity_join_via_email();
    case "code":
      return m.admin_activity_join_via_code();
    default: {
      const unknown: never = via;
      return unknown;
    }
  }
}

/** The simulation parts of an event's metadata (D10, S10): ids as ids, codes in words. */
function simulationParts(metadata: AuditMetadata): string[] {
  const parts: string[] = [];
  if (metadata.simulation_id) {
    parts.push(m.admin_activity_detail_simulation({ id: metadata.simulation_id }));
  }
  if (metadata.user_id) parts.push(m.admin_activity_detail_person({ id: metadata.user_id }));
  if (metadata.previous_lab_id) {
    parts.push(m.admin_activity_detail_previous_lab({ id: metadata.previous_lab_id }));
  }
  if (metadata.join_via) {
    parts.push(m.admin_activity_detail_join_via({ via: joinViaLabel(metadata.join_via) }));
  }
  if (metadata.count !== undefined) {
    parts.push(m.admin_activity_detail_count({ count: formatNumber(metadata.count) }));
  }
  if (metadata.valid_days !== undefined) {
    parts.push(m.admin_activity_detail_valid_days({ days: formatNumber(metadata.valid_days) }));
  }
  if (metadata.max_uses !== undefined) {
    parts.push(m.admin_activity_detail_max_uses({ count: formatNumber(metadata.max_uses) }));
  }
  return parts;
}

/** The integration parts of an event's metadata (B3, #227): states and steps in words. */
function integrationParts(metadata: AuditMetadata): string[] {
  const parts: string[] = [];
  if (metadata.check_state) {
    parts.push(
      m.admin_activity_detail_check_state({ state: integrationStateLabel(metadata.check_state) }),
    );
  }
  if (metadata.previous_check_state) {
    const state = integrationStateLabel(metadata.previous_check_state);
    parts.push(m.admin_activity_detail_previous_check_state({ state }));
  }
  if (metadata.check_step) {
    parts.push(
      m.admin_activity_detail_check_step({ step: ferroEhrStepLabel(metadata.check_step) }),
    );
  }
  if (metadata.auth_reason) {
    parts.push(m.admin_activity_detail_auth_reason({ code: metadata.auth_reason }));
  }
  if (metadata.http_status !== undefined) {
    parts.push(m.admin_activity_detail_http_status({ status: String(metadata.http_status) }));
  }
  if (metadata.openehr_code) {
    parts.push(m.admin_activity_detail_openehr_code({ code: metadata.openehr_code }));
  }
  return parts;
}

function metadataParts(metadata: AuditMetadata, labels: ProviderLabels): string[] {
  const parts: string[] = [];
  if (metadata.provider_id) {
    const name = labels[metadata.provider_id] ?? metadata.provider_id;
    parts.push(m.admin_activity_detail_identity_provider({ name }));
  }
  if (metadata.protocol) {
    parts.push(m.admin_activity_detail_protocol({ protocol: metadata.protocol.toUpperCase() }));
  }
  if (metadata.roles) {
    parts.push(m.admin_activity_detail_roles({ roles: rolesLabel(roleList(metadata.roles)) }));
  }
  if (metadata.previous_roles) {
    const roles = rolesLabel(roleList(metadata.previous_roles));
    parts.push(m.admin_activity_detail_previous_roles({ roles }));
  }
  if (metadata.ban_expires_at) {
    const date = formatDateTime(metadata.ban_expires_at);
    parts.push(m.admin_activity_detail_ban_until({ date }));
  }
  if (metadata.fields && metadata.fields.length > 0) {
    parts.push(m.admin_activity_detail_fields({ fields: metadata.fields.join(", ") }));
  }
  if (metadata.attest_pkce !== undefined) {
    parts.push(
      metadata.attest_pkce
        ? m.admin_activity_detail_pkce_attested()
        : m.admin_activity_detail_pkce_not_attested(),
    );
  }
  if (metadata.sessions_ended !== undefined) {
    const count = formatNumber(metadata.sessions_ended);
    parts.push(m.admin_activity_detail_sessions_ended({ count }));
  }
  if (metadata.test_outcome) {
    const result = activityTestOutcomeLabel(metadata.test_outcome);
    parts.push(m.admin_activity_detail_test_outcome({ result }));
  }
  if (metadata.analyser_status) {
    const status = analyserStatusLabel(metadata.analyser_status);
    parts.push(m.admin_activity_detail_analyser_status({ status }));
  }
  parts.push(...simulationParts(metadata), ...integrationParts(metadata));
  if (metadata.token_expires_at) {
    const date = formatDateTime(metadata.token_expires_at);
    parts.push(m.admin_activity_detail_token_expires({ date }));
  }
  if (metadata.previous_token_valid_until) {
    const date = formatDateTime(metadata.previous_token_valid_until);
    parts.push(m.admin_activity_detail_previous_token_until({ date }));
  }
  if (metadata.refused_count !== undefined) {
    const count = formatNumber(metadata.refused_count);
    parts.push(m.admin_activity_detail_refused_count({ count }));
  }
  const removed = [
    [metadata.removed_audit_events, m.admin_activity_detail_removed_events],
    [metadata.removed_sessions, m.admin_activity_detail_removed_sessions],
    [metadata.removed_waiting_addresses, m.admin_activity_detail_removed_waiting_addresses],
    [metadata.removed_admin_grants, m.admin_activity_detail_removed_grants],
    [metadata.resealed_providers, m.admin_activity_detail_resealed_providers],
    [metadata.resealed_id_tokens, m.admin_activity_detail_resealed_id_tokens],
  ] as const;
  for (const [value, message] of removed) {
    if (value !== undefined) parts.push(message({ count: formatNumber(value) }));
  }
  return parts;
}

/** What an event's details column shows: the reason, the sign-in method and the metadata. */
export interface ActivityDetailsSource {
  reason: string | null;
  provider: AuditProvider | null;
  metadata: AuditMetadata | "unreadable" | null;
}

/**
 * Returns the details of an event as short translated sentences, in a fixed order. `labels`
 * names the identity providers (ADR 0015); a provider without one shows its id.
 */
export function activityDetails(
  event: ActivityDetailsSource,
  labels: ProviderLabels = {},
): string[] {
  const parts: string[] = [];
  if (event.reason) {
    parts.push(m.admin_activity_detail_reason({ reason: activityReasonLabel(event.reason) }));
  }
  if (event.provider) {
    const provider = signInMethodLabel(event.provider, labels);
    parts.push(m.admin_activity_detail_provider({ provider }));
  }
  if (event.metadata === "unreadable") parts.push(m.admin_activity_detail_unreadable());
  else if (event.metadata) parts.push(...metadataParts(event.metadata, labels));
  return parts;
}
