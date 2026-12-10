// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

import type { FocusEventHandler, ReactNode, Ref } from "react";
import { cn } from "@/lib/utils";

// NOTE: WCAG 2.1.1 and 1.4.10; the same container as the data table's: a wide table scrolls in
// a named region the keyboard can reach and scroll, never the page.
const SCROLL_REGION =
  "relative overflow-x-auto rounded-lg border outline-none focus-visible:ring-3 focus-visible:ring-ring/50 [&>[data-slot=table-container]]:overflow-visible";

/** A keyboard-reachable scroll region around a table, named by its heading. */
export function ScrollRegion({
  id,
  label,
  children,
  ref,
  onFocus,
  onBlur,
  className,
}: Readonly<{
  id?: string;
  label: string;
  children: ReactNode;
  ref?: Ref<HTMLElement>;
  onFocus?: FocusEventHandler<HTMLElement>;
  onBlur?: FocusEventHandler<HTMLElement>;
  /** Classes added to the region, such as a height limit and scroll padding. */
  className?: string;
}>) {
  return (
    <section
      id={id}
      ref={ref}
      onFocus={onFocus}
      onBlur={onBlur}
      aria-label={label}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region must be reachable by keyboard (WCAG 2.1.1).
      tabIndex={0} // NOSONAR: a scrollable region must be keyboard reachable (WCAG 2.1.1)
      className={cn(SCROLL_REGION, className)}
    >
      {children}
    </section>
  );
}
