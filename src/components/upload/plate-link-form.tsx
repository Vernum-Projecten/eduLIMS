// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

import { revalidateLogic, useStore } from "@tanstack/react-form";
import { LinkIcon, TriangleAlertIcon } from "lucide-react";
import { useState } from "react";
import { z } from "zod";
import { useAppForm } from "@/components/form/app-form";
import { FOCUSABLE_HEADING } from "@/components/simulations/focus";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { m } from "@/i18n/messages";
import { calibrate } from "@/lib/calibration";
import { applyServerRefusal } from "@/lib/forms/server-refusal";
import {
  calibrationRefusalItem,
  plateRefusalItem,
  type UploadErrorItem,
  uploadPlainMessage,
} from "@/lib/i18n/upload-labels";
import { formatLabNumber } from "@/lib/lab-number";
import type { WellId } from "@/lib/plate";
import {
  calibrationInput,
  inReadingOrder,
  markGroups,
  markSamples,
  markStandards,
  markWells,
  type PlateMark,
  type PlateMarks,
  sentMarks,
  unmarkedWells,
} from "@/lib/plate-marks";
import { unitSymbol } from "@/lib/ucum";
import type { LinkGen5Input } from "@/server/upload/schemas";
import type { UploadOutcome, UploadView } from "@/server/upload/uploads";
import { CalibrationView } from "./calibration-view";
import { UploadErrorSummary } from "./error-summary";
import { groupName, type MarkableSample, MarkGroups, MarkToolbar } from "./mark-controls";
import { PlateGrid } from "./plate-grid";

/** An Epoch 2 test of the lab's requests, with the samples whose request names it (#278). */
export interface PlateTest {
  readonly testId: string;
  readonly name: string;
  readonly unit: string | null;
  readonly samples: readonly MarkableSample[];
}

/** Returns the wells Gen5 marked as an overflow (`OVRFLW`): they hold no value (W8). */
function overflowWells(view: UploadView): WellId[] {
  return view.wells.filter((well) => well.absorbance === null).map((well) => well.well);
}

/** Names the overflow wells of the plate and what the team can do (S4, W8). */
function OverflowNotice({ view }: Readonly<{ view: UploadView }>) {
  const wells = overflowWells(view);
  if (wells.length === 0) return null;
  return (
    <Alert>
      <TriangleAlertIcon aria-hidden="true" />
      <AlertTitle>{m.upload_overflow_title()}</AlertTitle>
      <AlertDescription>{m.upload_overflow_body({ wells: wells.join(", ") })}</AlertDescription>
    </Alert>
  );
}

/** Returns the absorbance of every well, `null` for an overflow. */
function absorbances(view: UploadView): Map<WellId, string | null> {
  return new Map(view.wells.map((well) => [well.well, well.absorbance]));
}

/** Returns each marked sample's number on the plate, 1 for the first in reading order. */
function sampleIndexOf(marks: PlateMarks): Map<string, number> {
  return new Map(
    markGroups(marks).flatMap((group) =>
      group.role === "sample" ? [[group.labNumber, group.index] as const] : [],
    ),
  );
}

/**
 * Marking a stored plate (S4, #278): the team names the test the plate measures, selects wells
 * and marks them as blanks, standards with their concentration, or samples. eduLIMS draws the
 * calibration line and calculates each sample's concentration as the team marks, and the server
 * calculates it again when the team saves. Before saving, the team reads that the marks are
 * final (owner decision on #400). Every refusal is listed in the error summary.
 */
export function PlateLinkForm({
  view,
  tests,
  headingId,
  onLink,
  onLinked,
  onAnnounce,
}: Readonly<{
  view: UploadView;
  tests: readonly PlateTest[];
  headingId: string;
  onLink: (input: Omit<LinkGen5Input, "labId" | "uploadId">) => Promise<UploadOutcome<UploadView>>;
  onLinked: (view: UploadView) => void;
  onAnnounce: (text: string) => void;
}>) {
  const [summary, setSummary] = useState<readonly UploadErrorItem[] | null>(null);
  const [marks, setMarks] = useState<PlateMarks>(new Map());
  const [selected, setSelected] = useState<ReadonlySet<WellId>>(new Set());
  const overflow = new Set(overflowWells(view));
  const form = useAppForm({
    defaultValues: { testId: tests.length === 1 ? (tests[0]?.testId ?? "") : "" },
    validationLogic: revalidateLogic(),
    validators: {
      onDynamic: z.object({
        testId: z.string().min(1, { error: () => m.upload_test_required() }),
      }),
    },
    onSubmit: async ({ value, formApi }) => {
      setSummary(null);
      let outcome: UploadOutcome<UploadView>;
      try {
        outcome = await onLink({ testId: value.testId, wells: sentMarks(marks) });
      } catch {
        // NOTE: WCAG 3.3.1; a failed request is a refusal at the top of the form, never silent.
        applyServerRefusal(formApi, { form: uploadPlainMessage(null) });
        return;
      }
      if (outcome.ok) {
        onLinked(outcome.value);
        return;
      }
      switch (outcome.error) {
        case "plate_refused":
          setSummary(
            outcome.refusals.map((refusal) =>
              plateRefusalItem(refusal, (well) => {
                const mark = marks.get(well as WellId);
                return mark?.role === "sample" ? formatLabNumber(mark.labNumber) : null;
              }),
            ),
          );
          return;
        case "calibration_refused":
          setSummary(outcome.refusals.map(calibrationRefusalItem));
          return;
        case "file_refused":
          applyServerRefusal(formApi, { form: uploadPlainMessage(null) });
          return;
        default:
          applyServerRefusal(formApi, { form: uploadPlainMessage(outcome.error) });
      }
    },
  });
  const testId = useStore(form.store, (state) => state.values.testId);
  const test = tests.find((t) => t.testId === testId) ?? null;
  const unit = test?.unit ? unitSymbol(test.unit) : "";
  const sampleNumbers = new Map(
    tests.flatMap((t) => t.samples.map((s) => [s.labNumber, s.sampleNumber] as const)),
  );
  const groups = markGroups(marks);
  const result = calibrate(calibrationInput(absorbances(view), marks));

  function onSelect(wells: readonly WellId[], mode: "toggle" | "add") {
    const next = new Set(selected);
    if (mode === "toggle") {
      for (const well of wells) {
        if (next.has(well)) next.delete(well);
        else next.add(well);
      }
    } else if (wells.every((well) => next.has(well))) {
      for (const well of wells) next.delete(well);
    } else for (const well of wells) next.add(well);
    setSelected(next);
  }

  function onMark(mark: PlateMark | null) {
    const chosen = inReadingOrder(selected);
    if (chosen.length === 0) {
      onAnnounce(m.upload_select_first());
      return;
    }
    const usable = chosen.filter((well) => !overflow.has(well));
    const skipped = chosen.filter((well) => overflow.has(well));
    const next = markWells(marks, usable, mark);
    setMarks(next);
    setSelected(new Set());
    const marked = usable.join(", ");
    const what =
      mark === null
        ? m.upload_status_unmarked({ wells: marked })
        : m.upload_status_marked({
            wells: marked,
            mark:
              mark.role === "sample"
                ? groupName(
                    {
                      role: "sample",
                      labNumber: mark.labNumber,
                      index: sampleIndexOf(next).get(mark.labNumber) ?? 0,
                      wells: [],
                    },
                    sampleNumbers,
                  )
                : groupName({ ...mark, wells: [] }, sampleNumbers),
          });
    onAnnounce(
      skipped.length === 0
        ? what
        : `${what} ${m.upload_overflow_skipped({ wells: skipped.join(", ") })}`,
    );
  }

  function onMarkStandards(standards: ReadonlyMap<WellId, string>) {
    const usable = new Map([...standards].filter(([well]) => !overflow.has(well)));
    const skipped = [...standards.keys()].filter((well) => overflow.has(well));
    setMarks(markStandards(marks, usable));
    setSelected(new Set());
    const what = m.upload_status_standards({ count: String(usable.size) });
    onAnnounce(
      skipped.length === 0
        ? what
        : `${what} ${m.upload_overflow_skipped({ wells: skipped.join(", ") })}`,
    );
  }

  function onMarkSamples(samples: ReadonlyMap<WellId, string>) {
    const usable = new Map([...samples].filter(([well]) => !overflow.has(well)));
    const skipped = [...samples.keys()].filter((well) => overflow.has(well));
    setMarks(markSamples(marks, usable));
    setSelected(new Set());
    const what = m.upload_status_samples({
      wells: String(usable.size),
      samples: String(new Set(usable.values()).size),
    });
    onAnnounce(
      skipped.length === 0
        ? what
        : `${what} ${m.upload_overflow_skipped({ wells: skipped.join(", ") })}`,
    );
  }

  function onMarkRestBlank() {
    const rest = unmarkedWells(marks, absorbances(view));
    setMarks(markWells(marks, rest, { role: "blank" }));
    setSelected(new Set());
    onAnnounce(m.upload_status_rest_blank({ count: String(rest.length) }));
  }

  function onRemove(wells: readonly WellId[], name: string) {
    setMarks(markWells(marks, wells, null));
    onAnnounce(m.upload_status_group_removed({ group: name }));
  }

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h2 id={headingId} tabIndex={-1} className={FOCUSABLE_HEADING}>
          {m.upload_plate_heading()}
        </h2>
        <p className="text-muted-foreground">{m.upload_plate_description()}</p>
      </div>
      {tests.length === 0 ? (
        <Alert>
          <TriangleAlertIcon aria-hidden="true" />
          <AlertTitle>{m.upload_no_tests_title()}</AlertTitle>
          <AlertDescription>{m.upload_no_tests_body()}</AlertDescription>
        </Alert>
      ) : null}
      <OverflowNotice view={view} />
      {summary === null ? null : (
        <UploadErrorSummary title={m.upload_link_errors_title()} items={summary} />
      )}
      <form
        noValidate
        aria-labelledby={headingId}
        className="flex flex-col gap-6"
        onSubmit={(e) => {
          e.preventDefault();
          void form.handleSubmit();
        }}
      >
        <form.AppForm>
          <form.FormErrors />
          <form.AppField name="testId">
            {(field) => (
              <field.SelectField
                label={m.upload_test_label()}
                description={m.upload_test_help()}
                placeholder={m.upload_test_placeholder()}
                className="max-w-md"
                options={tests.map((t) => ({
                  value: t.testId,
                  label: t.unit ? `${t.name} (${unitSymbol(t.unit)})` : t.name,
                }))}
              />
            )}
          </form.AppField>
          <p className="text-muted-foreground text-sm">{m.upload_select_hint()}</p>
          <PlateGrid
            view={view}
            marks={marks}
            sampleIndex={sampleIndexOf(marks)}
            selection={{ selected, onSelect }}
          />
          <MarkToolbar
            key={testId}
            selected={inReadingOrder(selected)}
            samples={test?.samples ?? []}
            unit={unit}
            onMark={onMark}
            onMarkStandards={onMarkStandards}
            onMarkSamples={onMarkSamples}
            onMarkRestBlank={onMarkRestBlank}
            marked={
              new Set(
                [...marks.values()].flatMap((mark) =>
                  mark.role === "sample" ? [mark.labNumber] : [],
                ),
              )
            }
            onClear={() => setSelected(new Set())}
          />
          <MarkGroups groups={groups} sampleNumbers={sampleNumbers} onRemove={onRemove} />
          <CalibrationView
            result={result}
            groups={groups}
            unit={test?.unit ?? null}
            sampleNumbers={sampleNumbers}
          />
          <Alert>
            <TriangleAlertIcon aria-hidden="true" />
            <AlertTitle>{m.upload_final_title()}</AlertTitle>
            <AlertDescription>{m.upload_final_body()}</AlertDescription>
          </Alert>
          <div>
            <form.SubmitButton icon={<LinkIcon aria-hidden="true" data-icon="inline-start" />}>
              {m.upload_link_submit()}
            </form.SubmitButton>
          </div>
        </form.AppForm>
      </form>
    </section>
  );
}

/** Returns the marks a stored plate holds. */
function storedMarks(view: UploadView): PlateMarks {
  const marks = new Map<WellId, PlateMark>();
  for (const { well, mark } of view.wells) {
    if (mark?.role === "sample") marks.set(well, { role: "sample", labNumber: mark.labNumber });
    else if (mark) marks.set(well, mark);
  }
  return marks;
}

/**
 * A linked plate, read only (S4, #278): its marks, its test, the calibration line and the
 * concentrations eduLIMS calculated from them, as they were saved.
 */
export function LinkedPlate({
  view,
  headingId,
}: Readonly<{ view: UploadView; headingId: string }>) {
  const marks = storedMarks(view);
  const groups = markGroups(marks);
  const sampleNumbers = new Map(
    view.wells.flatMap(({ mark }) =>
      mark?.role === "sample" ? [[mark.labNumber, mark.sampleNumber] as const] : [],
    ),
  );
  const result = calibrate(calibrationInput(absorbances(view), marks));
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h2 id={headingId} tabIndex={-1} className={FOCUSABLE_HEADING}>
          {m.upload_linked_title()}
        </h2>
        <p className="text-muted-foreground">
          {view.test
            ? m.upload_linked_body({
                test: view.test.name,
              })
            : m.upload_linked_body({ test: "" })}
        </p>
      </div>
      <PlateGrid view={view} marks={marks} sampleIndex={sampleIndexOf(marks)} />
      <MarkGroups groups={groups} sampleNumbers={sampleNumbers} />
      <CalibrationView
        result={result}
        groups={groups}
        unit={view.test?.unit ?? null}
        sampleNumbers={sampleNumbers}
      />
    </section>
  );
}
