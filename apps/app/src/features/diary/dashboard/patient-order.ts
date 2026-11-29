import type { DoctorPatient } from '@/features/diary/connected/doctor-workspace';
import { analyzePassiveTelemetry } from '@/features/diary/telemetry/baseline';

/**
 * How the doctor's patient list is ordered (owner 2026-10-28): by the patient's latest entry, by
 * the doctor's latest plan change, by sustained passive regime shifts (≥4 days or ≥5 days silence),
 * or by name. Urgent marks stay on top in every order.
 */
export type PatientOrder = 'patient' | 'doctor' | 'shift' | 'name';

export const PATIENT_ORDER_LABEL: Readonly<Record<PatientOrder, string>> = {
  patient: 'Пациент',
  doctor: 'Врач',
  shift: 'Сдвиг режима',
  name: 'А–Я',
};

/** Count of active sustained passive-telemetry shifts or engagement gaps (0 when none). */
export function patientPassiveShiftCount(patient: DoctorPatient, nowMs = Date.now()): number {
  const passiveDaily = Object.values(patient.replica.passiveDaily ?? {});
  if (!passiveDaily.length) return 0;
  const entryTimesMs = [...patient.replica.entries.values()]
    .map((entry) => Date.parse(entry.at))
    .filter((ms) => Number.isFinite(ms));
  return analyzePassiveTelemetry({
    summaries: passiveDaily,
    diaryEntryTimesMs: entryTimesMs,
    asOfMs: nowMs,
  }).flags.length;
}

/** Short neutral source tag for the patient list row when passive telemetry is present. */
export function patientPassiveSourceTag(patient: DoctorPatient): string | undefined {
  const passiveDaily = Object.values(patient.replica.passiveDaily ?? {});
  if (!passiveDaily.length) return undefined;
  const latest = passiveDaily.toSorted((a, b) => a.dayStartMs - b.dayStartMs).at(-1);
  if (!latest) return undefined;
  return latest.wearableConnected ? 'браслет' : 'только телефон';
}

/** The latest entry the patient wrote (doctor corrections do not count), ISO or ''. */
export function lastPatientEntry(patient: DoctorPatient): string {
  let latest = '';
  for (const entry of patient.replica.entries.values()) {
    if (patient.replica.entryAuthors.get(entry.id)?.startsWith('d:')) continue;
    if (entry.at > latest) latest = entry.at;
  }
  return latest;
}

function name(patient: DoctorPatient): string {
  return patient.replica.profile?.label ?? '';
}

export function orderPatients(
  patients: readonly DoctorPatient[],
  order: PatientOrder,
  nowMs = Date.now(),
): DoctorPatient[] {
  const key = (patient: DoctorPatient): string =>
    order === 'patient'
      ? lastPatientEntry(patient)
      : order === 'doctor'
        ? (patient.replica.invitation?.issuedAt ?? patient.summary.createdAt)
        : '';
  const shifts =
    order === 'shift'
      ? new Map(
          patients.map((patient) => [patient.summary.id, patientPassiveShiftCount(patient, nowMs)]),
        )
      : undefined;
  return patients.toSorted((left, right) => {
    if (left.summary.openAlerts !== right.summary.openAlerts) {
      return right.summary.openAlerts - left.summary.openAlerts;
    }
    if (order === 'shift' && shifts) {
      const diff = (shifts.get(right.summary.id) ?? 0) - (shifts.get(left.summary.id) ?? 0);
      if (diff !== 0) return diff;
      return (
        lastPatientEntry(right).localeCompare(lastPatientEntry(left)) ||
        name(left).localeCompare(name(right), 'ru')
      );
    }
    if (order === 'name') return name(left).localeCompare(name(right), 'ru');
    return key(right).localeCompare(key(left)) || name(left).localeCompare(name(right), 'ru');
  });
}
