---
name: ui-hazards
description: UI hazards confirmed in earlier eduLIMS reviews, one line each with the rule it breaks; check new diffs for the same patterns
metadata:
  type: feedback
---

<!-- SPDX-FileCopyrightText: Ruben Talstra -->
<!-- SPDX-License-Identifier: Apache-2.0 -->

Confirmed hazards (one line each, with the rule; last checked against the code 2026-12-10):

- Copy button calling `navigator.clipboard.writeText` unguarded: `navigator.clipboard` is undefined outside a secure context, so it throws before the promise and the `role="status"` outcome never shows (WCAG 4.1.3). Seen PR #331; the fix is the NOTE in `src/components/simulations/join-code-panel.tsx`, and a call inside `try` is safe.
- `applyServerRefusal(..., { fields: { x: simulationErrorMessage(code) } })` with `code === null` (network or 500) puts "The change could not be saved" at a field it is not about (react-ui.md section 2: field refusal only when it concerns the field; WCAG 3.3.1). Seen PR #331 join-lab-form.
- A `role="status"` region whose text does not change on a repeat action (same "Copied." twice) is not re-announced (WCAG 4.1.3). Seen PR #331.
- `AlertDialogContent` (shadcn default: fixed, centred, no max height) holding a long body (a `dl`, an `Alert`) is clipped top and bottom at 200% zoom or 320x256, with the body scroll locked (WCAG 1.4.4, 1.4.10). Fix: `max-h-[calc(100dvh-2rem)] overflow-y-auto`, as the Dialogs here use. Seen PR #374 release-dialog.
- A `tabIndex={-1}` focus target (heading after an action) styled `outline-none` with no ring; the repo convention is `FOCUSABLE_HEADING` in `src/components/simulations/focus.ts` (WCAG 2.4.7). Seen PR #374 requested-test.
- An in-dialog confirm button `disabled={isPending}` drops focus to `body` on a refusal; the repo's `ConfirmDialog` uses `aria-disabled` and ignores the click (WCAG 2.4.3). Seen PR #374 release-dialog.
- A dialog whose target is a snapshot in `useState` stays stale after a refusal that changes the data (`tolerance_changed`, `released`); the refetch removes the opener, so Cancel loses focus to `body` (WCAG 2.4.3). Seen PR #374 student-results.
- Toaster z-index lowered below Radix overlays (`z-40!` in `ui/sonner.tsx`, overlay `z-50 backdrop-blur-xs`): a dialog that stays open after a save (AddCorrectValueDialog) loses its only visible confirmation, blurred under the overlay; needs an in-dialog `role="status"` (react-ui.md section 3, status). Seen PR #403.
- Focus moved from code to a heading (blocked Start to the checklist step `h3`) whose status and reason sit outside the heading's name: the screen reader hears only the title, not why (WCAG 4.1.3 intent, react-ui.md section 3). Seen PR #403.
- A nullable check (`checkMeasuredValue` returns `null` when it cannot judge) rendered through `check === null ? <positive message>`: unknown shown as "inside" (reliability.md, fail loud). Seen PR #374 release-dialog.
- A Base UI popup (the shadcn `combobox`) inside a Radix `Dialog`: Radix DismissableLayer 1.2.1 listens for Escape on the document in the capture phase and the Base UI popup is no Radix layer, so Escape on the open list dismisses the whole dialog (and a form dialog that resets on close loses its input); needs `onEscapeKeyDown` guarding an expanded combobox, or a Radix-based list (WCAG 2.1.1 intent, APG combobox). Seen from code, PR #404 test-form-dialog.
- `ComboboxField` with `none` maps "" to the "No unit" item: Base UI single-select sets the value to null when the input is emptied, so clearing the text to search, or a new form, silently selects "No unit" (error prevention). Seen PR #404.
- A stored code shown as a different symbol (`umol/L` as `µmol/L`, `[IU]/L` as `IU/L`) while the table search matches the stored code: a search for what the screen shows finds nothing. Seen PR #404 catalogue queries.
- A dependent field auto-filled only by a listener on another field (analyte fills unit) goes stale when a third field toggles (source away and back); a read-only field then holds an error its user cannot fix (WCAG 3.3.3). Seen PR #404.
- Removing a section `h2` above a data table leaves the table's `Empty` state `h3` directly under the page `h1` (WCAG 1.3.1); other PageFrame tables use `h2`. Seen PR #404 catalogue-table.
- A `role="status"` with `empty:hidden` is `display:none` until its first message, so it is outside the accessibility tree when the text arrives and the first update is often not announced; keep the region rendered and empty (WCAG 4.1.3). Seen PR #408 values page; still in `src/components/admin-activity/user-filter.tsx` on 2026-12-10.
- An in-place cell editor in a grid whose rows (or columns) are derived from the stored values: clearing the last value of a row removes the row on refetch, the editor unmounts and focus drops to `body` (WCAG 2.4.3). Seen PR #408 values-grid.
- A paste preview capped at N rows while the field error says "marked in the preview": a problem past row N is counted but shown nowhere (WCAG 3.3.1). Seen PR #408 grid-paste.
- A redesign that turns a confirmed delete (ConfirmDialog) into "save the cell empty" with no confirm or undo (WCAG 3.3.4, react-ui.md section 2 irreversible action). Seen PR #408 values-grid.
- A controlled shadcn `Dialog` with no `DialogTrigger` loses focus to `body` on close: Radix Dialog 1.3.1's `onCloseAutoFocus` prevents the default and focuses `triggerRef`, which is null. The opener must pass `onCloseAutoFocus` that focuses its button, and a `key` that changes on close unmounts the dialog mid-close (WCAG 2.4.3; react-ui.md section 3). Seen PR #353.
- `ui/table.tsx` wraps the table in an `overflow-x-auto` div with no `tabIndex`; a plain `Table` with no focusable cell content that overflows at 320 px is unreachable by keyboard (axe `scrollable-region-focusable`, WCAG 2.1.1). `src/components/data-table/data-table.tsx` has the focusable container. Seen PR #353.
- With a native `type="date"` input, a partial date submits `""` and the browser shows the locale's notation, so an error that asks for `YYYY-MM-DD` or says "enter the date" misleads (WCAG 3.3.3). Seen PR #353.

**Why:** each was found in a real diff here; the same helpers (`useSimulationAction`, `applyServerRefusal`, `FreshCode`-style one-time secrets) get reused.
**How to apply:** grep a new diff for `navigator.clipboard`, `simulationErrorCode(error)` passed into `fields:`, static status text, controlled dialogs, raw `Table` use and native date inputs; ask for an e2e `toBeFocused()` after a dialog closes and a 320 px overflow test; verify against current code before citing.

Verified non-issues (do not re-flag): TanStack Query v5 dispatches mutation `success` (sets `data`) only after `onSuccess` and `onSettled` (with awaited invalidation) resolve, so a "show once" value appears with the refetched state. `FieldError` renders `role="alert"`. Radix modals do not silence toasts: `aria-hidden` 1.2.6 `hideOthers` keeps every `[aria-live]` element, so Sonner's section still announces during a dialog. `src/lib/toast.ts` makes error toasts persistent with a close button.
