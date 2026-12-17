// SPDX-FileCopyrightText: Ruben Talstra
// SPDX-License-Identifier: Apache-2.0

// The demo analysers of `pnpm db:seed` (B3, #35): one Abbott Afinion 2 and two BioTek Epoch 2
// readers, with invented serial numbers and rooms. Relative imports: the seed loads this in
// plain Node.
import type { Kysely } from "kysely";
import type { AnalyserRoute } from "../../../lib/analysers.ts";
import type { DB } from "../schema.gen.ts";

/** One demo analyser; the serial numbers follow no manufacturer's scheme. */
export interface DemoAnalyser {
  model: string;
  serialNumber: string;
  location: string;
  route: AnalyserRoute;
  /** Free text in the register, such as the network settings of a direct demo link. */
  notes?: string;
}

/**
 * The settings of the demo's direct cable link to the Afinion 2 (docs/deployment.md, "A direct
 * link for a demo"): private addresses on their own subnet, apart from any network the host joins.
 */
export const AFINION_DEMO_LINK = {
  hostAddress: "192.168.50.1",
  analyserAddress: "192.168.50.10",
  netmask: "255.255.255.0",
  mllpPort: 2575,
} as const;

/** The demo register: the analysers the labs of the test set measure on. */
export const DEMO_ANALYSERS: readonly DemoAnalyser[] = [
  {
    model: "Abbott Afinion 2",
    serialNumber: "AF2-DEMO-0001",
    location: "Lab A, bench 1",
    route: "hl7_ferrobridge",
    notes:
      `Direct demo link: analyser IP ${AFINION_DEMO_LINK.analyserAddress}, netmask ` +
      `${AFINION_DEMO_LINK.netmask}, gateway ${AFINION_DEMO_LINK.hostAddress}, DHCP off. ` +
      `Connectivity: protocol HL7, server IP ${AFINION_DEMO_LINK.hostAddress}, port ` +
      `${AFINION_DEMO_LINK.mllpPort}, results sent on. Receiving application and facility empty.`,
  },
  {
    model: "BioTek Epoch 2",
    // NOTE: the serial in the invented Gen5 exports of tests/fixtures/gen5, so a demo upload of one
    // is accepted; a Gen5 serial is letters and digits only (docs/gen5-export.md).
    serialNumber: "EX000001",
    location: "Lab A, bench 2",
    route: "excel_upload",
  },
  {
    model: "BioTek Epoch 2",
    serialNumber: "EP2DEMO0002",
    location: "Lab B, bench 1",
    route: "excel_upload",
  },
];

/**
 * Adds the demo analysers that are not in the register yet and returns how many it added. A
 * second run adds none: the model and serial number are unique.
 */
export async function seedDemoAnalysers(db: Kysely<DB>): Promise<number> {
  const result = await db
    .insertInto("analysers")
    .values(
      DEMO_ANALYSERS.map((analyser) => ({
        model: analyser.model,
        serial_number: analyser.serialNumber,
        location: analyser.location,
        route: analyser.route,
        status: "in_use",
        notes: analyser.notes ?? null,
      })),
    )
    .onConflict((oc) => oc.columns(["model", "serial_number"]).doNothing())
    .executeTakeFirst();
  return Number(result.numInsertedOrUpdatedRows ?? 0);
}
