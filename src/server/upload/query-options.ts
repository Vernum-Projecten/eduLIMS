// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

// The TanStack Query layer of a lab's Gen5 uploads (S4, #157). An upload stores a plate and
// changes no read; a link adds measurements, so it invalidates the lab's results page.
import { mutationOptions, type QueryClient, type QueryKey } from "@tanstack/react-query";
import { resultsKeys } from "../results/query-options.ts";
import type { UploadOutcome, UploadView } from "./uploads.ts";

/** What each write of this area invalidates. */
export const uploadInvalidation = {
  /** An upload stores a plate that no read lists yet. */
  upload: (): QueryKey[] => [],
  /** A link adds the team's results as measurements of the lab (S14). */
  link: (labId: string): QueryKey[] => [resultsKeys.mine(labId)],
};

/** A server function of the upload area, as `useServerFn` returns it. */
export type UploadCall<TInput> = (options: { data: TInput }) => Promise<UploadOutcome<UploadView>>;

/**
 * The mutation options of an upload action. The outcome, refused or not, is the mutation's
 * value, so the screen lists every item in error; the keys `invalidates` names are invalidated
 * once it settles.
 */
export function uploadMutationOptions<TInput>(
  queryClient: QueryClient,
  call: UploadCall<TInput>,
  invalidates: readonly QueryKey[],
) {
  return mutationOptions({
    mutationFn: (data: TInput) => call({ data }),
    onSettled: () =>
      Promise.all(invalidates.map((queryKey) => queryClient.invalidateQueries({ queryKey }))),
  });
}
