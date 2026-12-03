import { type Accessor, createSignal, onCleanup, onMount } from 'solid-js';

import type { PatientVaultSnapshot } from '@/state/patient-domain';
import {
  isPatientVaultUnlocked,
  PATIENT_VAULT_EVENT,
  PATIENT_VAULT_LOCK_EVENT,
  readPatientVault,
} from '@/state/patient-vault';

/**
 * The patients a recording can go to, for the picker row in the recorder window and the recording
 * sheet. Follows the vault without unlocking it on mount (owner 2026-12-03): opening the recorder
 * must never trigger a vault authorization prompt until the doctor explicitly picks a patient or
 * saves into the vault. `null` while locked (the picker offers to open it on tap).
 */
export function usePatientSnapshot(_onError?: (message: string) => void): {
  readonly snapshot: Accessor<PatientVaultSnapshot | null>;
  readonly setSnapshot: (snapshot: PatientVaultSnapshot | null) => void;
} {
  const [snapshot, setSnapshot] = createSignal<PatientVaultSnapshot | null>(null);
  let request = 0;
  const load = (): void => {
    const current = ++request;
    if (!isPatientVaultUnlocked()) {
      setSnapshot(null);
      return;
    }
    void readPatientVault()
      .then((next) => {
        if (current === request && isPatientVaultUnlocked()) setSnapshot(next);
      })
      .catch(() => {
        if (current === request) setSnapshot(null);
      });
  };
  onMount(() => {
    load();
    window.addEventListener(PATIENT_VAULT_EVENT, load);
    window.addEventListener(PATIENT_VAULT_LOCK_EVENT, load);
    onCleanup(() => {
      window.removeEventListener(PATIENT_VAULT_EVENT, load);
      window.removeEventListener(PATIENT_VAULT_LOCK_EVENT, load);
    });
  });
  return { snapshot, setSnapshot };
}

export function patientName(snapshot: PatientVaultSnapshot | null, patientId: string): string {
  return snapshot?.profiles.find((profile) => profile.id === patientId)?.displayName ?? '';
}
