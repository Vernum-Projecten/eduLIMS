// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { LockIcon, RotateCcwIcon } from "lucide-react";
import { useState } from "react";
import { FOCUSABLE_HEADING, focusById } from "@/components/simulations/focus";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { m } from "@/i18n/messages";
import { fileErrorItem, plateRefusalItem, uploadPlainMessage } from "@/lib/i18n/upload-labels";
import type { LabResults } from "@/server/results/queries";
import { myResultsQueryOptions } from "@/server/results/query-options";
import { linkGen5UploadFn, uploadGen5Fn } from "@/server/upload/functions";
import { uploadInvalidation, uploadMutationOptions } from "@/server/upload/query-options";
import { GEN5_FORM_FIELDS, type LinkGen5Input } from "@/server/upload/schemas";
import type { UploadOutcome, UploadView } from "@/server/upload/uploads";
import { UploadErrorSummary } from "./error-summary";
import type { MarkableSample } from "./mark-controls";
import { LinkedPlate, PlateLinkForm, type PlateTest } from "./plate-link-form";
import { UploadFileForm } from "./upload-file-form";

const PLATE_HEADING = "upload-plate-heading";
const FILE_HEADING = "upload-file-heading";

/** Where the screen is: choosing a file, linking a stored plate, or done. */
type Step =
  | { readonly kind: "choose" }
  | { readonly kind: "link"; readonly view: UploadView }
  | { readonly kind: "linked"; readonly view: UploadView };

/**
 * Returns the Epoch 2 tests of the lab's requests, each with the samples whose request names it,
 * in the order the requests list them (S4, #278).
 */
function plateTests(results: LabResults): PlateTest[] {
  const tests = new Map<string, PlateTest & { samples: MarkableSample[] }>();
  for (const request of results.requests) {
    for (const test of request.tests) {
      if (test.source !== "epoch_upload") continue;
      const entry = tests.get(test.testId) ?? {
        testId: test.testId,
        name: test.name,
        unit: test.unit,
        samples: [],
      };
      for (const sample of request.samples) {
        if (!entry.samples.some((s) => s.labNumber === sample.labNumber)) {
          entry.samples.push({ labNumber: sample.labNumber, sampleNumber: sample.sampleNumber });
        }
      }
      tests.set(test.testId, entry);
    }
  }
  return [...tests.values()];
}

/**
 * The Gen5 upload of one of the student's own labs (S4, #157): the file, its outcome as a status
 * message (WCAG 4.1.3) with every error listed, then the plate where the team links its wells to
 * its blanks, standards and samples, and eduLIMS calculates the concentrations (#278). Nothing
 * here comes from a teacher: no correct value and no accuracy status (Q-SIM-1).
 */
export function Gen5Upload({ labId }: Readonly<{ labId: string }>) {
  const queryClient = useQueryClient();
  const { data: results } = useSuspenseQuery(myResultsQueryOptions(labId));
  const upload = useMutation(
    uploadMutationOptions(queryClient, useServerFn(uploadGen5Fn), uploadInvalidation.upload()),
  );
  const link = useMutation(
    uploadMutationOptions(
      queryClient,
      useServerFn(linkGen5UploadFn),
      uploadInvalidation.link(labId),
    ),
  );
  const [step, setStep] = useState<Step>({ kind: "choose" });
  const [status, setStatus] = useState("");
  const [fileErrors, setFileErrors] = useState<ReturnType<typeof fileErrorItem>[] | null>(null);
  const [fileRefusal, setFileRefusal] = useState<string | null>(null);

  async function onUpload(file: File) {
    setFileErrors(null);
    setFileRefusal(null);
    setStatus(m.upload_status_uploading({ name: file.name }));
    const data = new FormData();
    data.set(GEN5_FORM_FIELDS.labId, labId);
    data.set(GEN5_FORM_FIELDS.file, file);
    let outcome: UploadOutcome<UploadView>;
    try {
      outcome = await upload.mutateAsync(data);
    } catch {
      setStatus(m.upload_status_refused({ name: file.name }));
      setFileRefusal(uploadPlainMessage(null));
      return;
    }
    if (outcome.ok) {
      setStatus(
        m.upload_status_uploaded({
          name: file.name,
          wavelength: String(outcome.value.wavelengthNm),
        }),
      );
      setStep({ kind: "link", view: outcome.value });
      requestAnimationFrame(() => focusById(PLATE_HEADING));
      return;
    }
    setStatus(m.upload_status_refused({ name: file.name }));
    switch (outcome.error) {
      case "file_refused":
        setFileErrors(outcome.errors.map(fileErrorItem));
        return;
      case "plate_refused":
        setFileErrors(outcome.refusals.map((refusal) => plateRefusalItem(refusal, () => null)));
        return;
      case "calibration_refused":
        setFileRefusal(uploadPlainMessage(null));
        return;
      default:
        setFileRefusal(uploadPlainMessage(outcome.error));
    }
  }

  async function onLink(
    view: UploadView,
    input: Omit<LinkGen5Input, "labId" | "uploadId">,
  ): Promise<UploadOutcome<UploadView>> {
    setStatus(m.upload_status_linking());
    try {
      const outcome = await link.mutateAsync({ labId, uploadId: view.uploadId, ...input });
      setStatus(outcome.ok ? "" : m.upload_status_link_refused());
      return outcome;
    } catch (error) {
      setStatus(m.upload_status_link_refused());
      throw error;
    }
  }

  function onLinked(view: UploadView) {
    const wells = view.wells.filter((well) => well.mark !== null).length;
    setStatus(
      m.upload_status_linked({ wells: String(wells), results: String(view.measurements.length) }),
    );
    setStep({ kind: "linked", view });
    requestAnimationFrame(() => focusById(PLATE_HEADING));
  }

  function startOver() {
    setStep({ kind: "choose" });
    setStatus("");
    setFileErrors(null);
    setFileRefusal(null);
    requestAnimationFrame(() => focusById(FILE_HEADING));
  }

  if (!results.running) {
    return (
      <Alert>
        <LockIcon aria-hidden="true" />
        <AlertTitle>{m.results_not_running_title()}</AlertTitle>
        <AlertDescription>{m.upload_error_not_running()}</AlertDescription>
      </Alert>
    );
  }
  return (
    <div className="flex flex-col gap-6">
      <div role="status" className="min-h-6 font-medium">
        {status}
      </div>
      {step.kind === "choose" ? (
        <section aria-labelledby={FILE_HEADING} className="flex flex-col gap-4">
          <h2 id={FILE_HEADING} tabIndex={-1} className={FOCUSABLE_HEADING}>
            {m.upload_file_heading()}
          </h2>
          {fileErrors === null ? null : (
            <UploadErrorSummary title={m.upload_errors_title()} items={fileErrors} />
          )}
          {fileRefusal === null ? null : (
            <UploadErrorSummary
              title={m.upload_errors_title()}
              items={[{ where: m.upload_error_where_file(), value: null, message: fileRefusal }]}
            />
          )}
          <UploadFileForm onUpload={onUpload} busy={upload.isPending} />
        </section>
      ) : step.kind === "link" ? (
        <PlateLinkForm
          key={step.view.uploadId}
          view={step.view}
          tests={plateTests(results)}
          headingId={PLATE_HEADING}
          onLink={(input) => onLink(step.view, input)}
          onLinked={onLinked}
          onAnnounce={setStatus}
        />
      ) : (
        <LinkedPlate view={step.view} headingId={PLATE_HEADING} />
      )}
      {step.kind === "choose" ? null : (
        <div>
          <Button type="button" variant="outline" onClick={startOver}>
            <RotateCcwIcon aria-hidden="true" data-icon="inline-start" />
            {m.upload_another()}
          </Button>
        </div>
      )}
    </div>
  );
}
