// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

import { CircleAlertIcon } from "lucide-react";
import { useEffect, useRef } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { m } from "@/i18n/messages";
import type { UploadErrorItem } from "@/lib/i18n/upload-labels";

/**
 * The list of everything the server refused in an upload or a link: per item the place, the
 * value in error when there is one, and what to do (WCAG 2.1 SC 3.3.1, 3.3.3). It takes the focus
 * when it appears, so a keyboard and screen-reader user lands on the reasons.
 */
export function UploadErrorSummary({
  title,
  items,
}: Readonly<{ title: string; items: readonly UploadErrorItem[] }>) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.focus();
  }, []);
  return (
    <Alert
      ref={ref}
      tabIndex={-1}
      variant="destructive"
      className="outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <CircleAlertIcon aria-hidden="true" />
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription>
        <ul className="flex list-disc flex-col gap-1 pl-4">
          {items.map((item, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: the list is replaced whole, never reordered.
            <li key={index}>
              <span className="font-medium">{item.where}</span>
              {item.value === null ? null : <> ({m.upload_error_value({ value: item.value })})</>}:{" "}
              {item.message}
            </li>
          ))}
        </ul>
      </AlertDescription>
    </Alert>
  );
}
