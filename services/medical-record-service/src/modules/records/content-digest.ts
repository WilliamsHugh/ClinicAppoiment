import { createHash } from "node:crypto";
import type { PrescriptionItem } from "../../repository.js";

export function computeContentDigest(record: {
  symptoms?: string | null;
  diagnosis?: string | null;
  notes?: string | null;
  treatmentPlan?: string | null;
  prescription?: PrescriptionItem[];
}): string {
  const norm = {
    diagnosis: record.diagnosis ?? "",
    notes: record.notes ?? "",
    prescription: (record.prescription ?? []).map(p => ({
      dosage: p.dosage,
      duration: p.duration,
      frequency: p.frequency,
      medicineName: p.medicineName
    })).sort((a, b) => a.medicineName.localeCompare(b.medicineName)),
    symptoms: record.symptoms ?? "",
    treatmentPlan: record.treatmentPlan ?? ""
  };
  return createHash("sha256").update(JSON.stringify(norm)).digest("hex");
}
