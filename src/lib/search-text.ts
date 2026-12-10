// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

// The one rule for the text of a list search (#441, ASVS V2.2.1): PostgreSQL refuses a NUL in a
// text parameter and no text column holds a lone surrogate, so neither may reach a query.

/** Control, format and lone surrogate characters, which no searchable text holds. */
const UNSEARCHABLE = /[\p{Cc}\p{Cf}\p{Cs}]/u;
const UNSEARCHABLE_ALL = /[\p{Cc}\p{Cf}\p{Cs}]/gu;

/** Tells whether `value` holds no control, format or lone surrogate character. */
export function isSearchable(value: string): boolean {
  return !UNSEARCHABLE.test(value);
}

/**
 * Returns the search text of a URL search param: those characters removed, trimmed and cut to
 * `maxLength`, or `undefined` when nothing is left. A hand-edited link still opens the list.
 */
export function cleanSearchText(value: string, maxLength: number): string | undefined {
  // The cut can split a surrogate pair, so the half it leaves is removed after it.
  const text = value
    .replace(UNSEARCHABLE_ALL, "")
    .trim()
    .slice(0, maxLength)
    .replace(UNSEARCHABLE_ALL, "")
    .trim();
  return text === "" ? undefined : text;
}
