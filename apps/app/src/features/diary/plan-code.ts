import { PlanEnvelopeSchema, PlanReceiptSchema } from '@localmed/contracts';
import {
  deriveAccountSecrets,
  fromBase64Url,
  randomBytes,
  toBase64Url,
} from '@localmed/diary-sync';
import { createDiaryApi, DiaryApiError } from '@/features/diary/connected/diary-api';
import { readInvitationFragment } from '@/features/diary/diary-codec';
import { diaryServiceBase } from '@/features/diary/diary-links';

const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const keys = (code: string) =>
  deriveAccountSecrets(code, {
    salt: toBase64Url(new TextEncoder().encode('Signum-plan-v1!!')),
    iterations: 200000,
  });
const api = () => createDiaryApi(() => undefined, diaryServiceBase());

export async function depositPlan(url: string) {
  const raw = Array.from(randomBytes(12), (b) => alphabet[b % 32]).join('');
  const { authKey, wrapKey } = await keys(raw);
  const iv = randomBytes(12);
  const cipher = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    wrapKey,
    new TextEncoder().encode(new URL(url).hash),
  );
  const sealed = toBase64Url(new Uint8Array([...iv, ...new Uint8Array(cipher)]));
  if (sealed.length > 12000) throw new RangeError('Plan too large');
  const { expiresAt } = await api().call('POST', '/api/plans/deposit', PlanReceiptSchema, {
    lookup: authKey,
    sealed,
  });
  return { code: raw.match(/.{4}/gu)?.join(' ') ?? raw, expiresAt };
}

export function normalizeCode(value: string) {
  const raw = value.toUpperCase().replace(/[\s-]/gu, '');
  return raw.length === 12 && Array.from(raw).every((c) => alphabet.includes(c)) ? raw : '';
}

export async function takePlan(value: string) {
  const raw = normalizeCode(value);
  if (!raw) throw new RangeError('Invalid code');
  const { authKey, wrapKey } = await keys(raw);
  const { sealed } = await api().call('POST', '/api/plans/take', PlanEnvelopeSchema, {
    lookup: authKey,
  });
  const bytes = fromBase64Url(sealed);
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: bytes.slice(0, 12) },
    wrapKey,
    bytes.slice(12),
  );
  const invitation = await readInvitationFragment(new TextDecoder().decode(plain));
  if (!invitation || invitation.consent) throw new Error('Invalid plan');
  return invitation;
}

export function planCodeError(error: unknown) {
  if (error instanceof DiaryApiError) {
    if (error.status === 404)
      return 'Проверьте код. Если он уже использован или прошло 15 минут, попросите новый.';
    if (error.status === 429) return 'Слишком много попыток. Попробуйте позже.';
  }
  return 'Не удалось передать план. Проверьте интернет или используйте ссылку от врача.';
}
