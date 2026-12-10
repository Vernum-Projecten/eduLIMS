// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { FlaskConicalIcon } from "lucide-react";
import { portalPageTitle } from "@/components/portal/portal-pages";
import { Page } from "@/components/shell/page-header";
import { PageSkeleton } from "@/components/shell/page-skeleton";
import { RouteErrorState } from "@/components/shell/route-error";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Gen5Upload } from "@/components/upload/gen5-upload";
import { m } from "@/i18n/messages";
import { portalNavigation, sectionOf } from "@/lib/navigation";
import { myResultsQueryOptions } from "@/server/results/query-options";
import { myLabQueryOptions } from "@/server/simulations/query-options";

export const Route = createFileRoute("/_authed/student/upload")({
  loader: async ({ context }) => {
    const lab = await context.queryClient.ensureQueryData(myLabQueryOptions());
    if (!lab) return;
    await context.queryClient.ensureQueryData(myResultsQueryOptions(lab.labId));
  },
  head: () => ({
    meta: [{ title: portalPageTitle(portalNavigation("student"), sectionOf("student", "upload")) }],
  }),
  pendingComponent: PageSkeleton,
  errorComponent: RouteErrorState,
  component: UploadPage,
});

function UploadPage() {
  const section = sectionOf("student", "upload");
  // NOTE: #379 (owner, 2026-11-20); one simulation at a time, so the server picks the one lab.
  const { data: lab } = useSuspenseQuery(myLabQueryOptions());
  return (
    <Page title={section.label()} description={<p>{section.description()}</p>}>
      {lab === null ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <FlaskConicalIcon aria-hidden="true" />
            </EmptyMedia>
            <EmptyTitle>{m.student_labs_empty_title()}</EmptyTitle>
            <EmptyDescription>{m.student_labs_empty_body()}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <>
          <p className="text-muted-foreground">
            {m.records_lab_choice({ lab: lab.labName, simulation: lab.simulationName })}
          </p>
          <Gen5Upload key={lab.labId} labId={lab.labId} />
        </>
      )}
    </Page>
  );
}
