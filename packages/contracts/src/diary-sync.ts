/**
 * Wire contract of the connected diary service (ADR-0026). The server validates every request with
 * these schemas and the clients validate every response. Record bodies are ciphertext: nothing here
 * carries a name, a medicine or a value.
 */
import { z } from 'zod';

const base64Url = z.string().regex(/^[A-Za-z0-9_-]+$/u);
const sealed = z.string().regex(/^[A-Za-z0-9_-]+(\.[A-Za-z0-9_-]+){1,2}$/u);

export const DiaryIdSchema = z.string().regex(/^[a-z0-9]{12,32}$/u);
export const DiaryAuthorSchema = z.string().regex(/^[dp]:[a-z0-9]{12,32}$/u);
export const DiaryEmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(200)
  .regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/u);

export const DiaryPublicIdentitySchema = z.object({
  wrap: base64Url.max(200),
  sign: base64Url.max(200),
});
export type DiaryPublicIdentity = z.infer<typeof DiaryPublicIdentitySchema>;

export const DiaryKdfSchema = z.object({
  salt: base64Url.max(64),
  iterations: z.number().int().min(100_000).max(5_000_000),
});

/**
 * The doctor's consent to the service's privacy policy: the version of the text the doctor read
 * (the server stamps the time). Sent with registration and with `POST /api/auth/privacy`.
 */
export const DiaryPrivacyAcceptanceSchema = z.object({
  version: z.string().trim().min(1).max(64),
});
export type DiaryPrivacyAcceptance = z.infer<typeof DiaryPrivacyAcceptanceSchema>;

/** What the server keeps of that consent: the accepted version and when; null before the doctor accepted. */
export const DiaryPrivacyRecordSchema = z
  .object({ version: z.string(), at: z.string() })
  .nullable();
export type DiaryPrivacyRecord = z.infer<typeof DiaryPrivacyRecordSchema>;

export const DiaryRegisterRequestSchema = z.object({
  email: DiaryEmailSchema,
  name: z.string().trim().min(1).max(120),
  authKey: base64Url.max(100),
  kdf: DiaryKdfSchema,
  identity: DiaryPublicIdentitySchema,
  identityBlob: sealed.max(8000),
  recovery: z.object({ authKey: base64Url.max(100), identityBlob: sealed.max(8000) }),
  /** The sign-up code as typed: only clients before SEC-AUDIT1 send it. */
  invite: z.string().trim().max(64).optional(),
  /** `inviteProof(code)`: the code itself never reaches the server (SEC-AUDIT1). */
  inviteProof: base64Url.max(100).optional(),
  /** Required by the server (152-ФЗ ст. 9): a registration without it is refused. */
  privacy: DiaryPrivacyAcceptanceSchema.optional(),
});
export type DiaryRegisterRequest = z.infer<typeof DiaryRegisterRequestSchema>;

export const DiaryPreloginRequestSchema = z.object({ email: DiaryEmailSchema });
export const DiaryPreloginResponseSchema = z.object({ kdf: DiaryKdfSchema });

export const DiaryLoginRequestSchema = z.object({
  email: DiaryEmailSchema,
  authKey: base64Url.max(100),
});

export const DiaryDoctorProfileSchema = z.object({
  id: DiaryIdSchema,
  email: DiaryEmailSchema,
  name: z.string(),
  identity: DiaryPublicIdentitySchema,
});
export type DiaryDoctorProfile = z.infer<typeof DiaryDoctorProfileSchema>;

export const DiarySessionResponseSchema = z.object({
  token: base64Url,
  doctor: DiaryDoctorProfileSchema,
  identityBlob: sealed,
  /** The doctor's accepted privacy policy version; null for an account made before the policy. */
  privacy: DiaryPrivacyRecordSchema.optional(),
});
export type DiarySessionResponse = z.infer<typeof DiarySessionResponseSchema>;

export const DiaryRecoverFetchRequestSchema = z.object({
  email: DiaryEmailSchema,
  recoveryAuthKey: base64Url.max(100),
});
export const DiaryRecoverFetchResponseSchema = z.object({ identityBlob: sealed });
export const DiaryRecoverResetRequestSchema = z.object({
  email: DiaryEmailSchema,
  recoveryAuthKey: base64Url.max(100),
  authKey: base64Url.max(100),
  kdf: DiaryKdfSchema,
  identityBlob: sealed.max(8000),
});

export const DiaryRoleSchema = z.enum(['owner', 'editor', 'reader']);
export type DiaryRole = z.infer<typeof DiaryRoleSchema>;

/** A patient data key locked for one member: `d:<doctorId>` or `p:<deviceId>`. */
export const DiaryWrappedKeySchema = z.object({
  epoch: z.number().int().min(1),
  recipient: DiaryAuthorSchema,
  wrapped: sealed.max(600),
});
export type DiaryWrappedKey = z.infer<typeof DiaryWrappedKeySchema>;

export const DiaryEnvelopeSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]{1,40}$/u),
  rev: z.number().int().min(1).max(1_000_000),
  epoch: z.number().int().min(1),
  author: DiaryAuthorSchema,
  body: sealed.max(256_000),
  sig: base64Url.max(200),
});
export type DiaryEnvelope = z.infer<typeof DiaryEnvelopeSchema>;

export const DIARY_MEDIA_WINDOW_MS = 5 * 60_000;
export const DIARY_CHAT_RECORD = /^chat-[a-z0-9]{20}$/u;
export const DIARY_CHAT_TEXT_LIMIT = 4000;
export const DiaryChatTextSchema = z
  .object({
    kind: z.literal('chat'),
    text: z.string().trim().min(1).max(DIARY_CHAT_TEXT_LIMIT),
  })
  .strict();

export const PASSIVE_DAILY_RECORD_PREFIX = 'pd-';
/** `pd-<dayStartMs>`: Unix timestamp (ms) of local midnight for that calendar day. */
export const DIARY_PASSIVE_DAILY_RECORD = /^pd-(\d{12,15})$/u;
export const MAX_PASSIVE_DAILY_SUMMARIES = 365;

export const PASSIVE_INTRADAY_RECORD_PREFIX = 'pi-';
/** `pi-<dayStartMs>`: Unix timestamp (ms) of local midnight for intraday 15-min vitals buckets. */
export const DIARY_PASSIVE_INTRADAY_RECORD = /^pi-(\d{12,15})$/u;
/** Retention window for E2EE intraday vitals shared with the clinician (last 14 days). */
export const MAX_PASSIVE_INTRADAY_DAYS = 14;
export const PASSIVE_INTRADAY_BUCKET_MINUTES = 15;

const PASSIVE_MIN_UNIX_MS = 946_684_800_000; // 2000-01-01T00:00:00Z
const PASSIVE_MAX_UNIX_MS = 4_102_444_800_000; // 2100-01-01T00:00:00Z
const PASSIVE_MS_PER_DAY = 86_400_000;
const PASSIVE_MS_PER_MIN = 60_000;

export const PASSIVE_TELEMETRY_SOURCES = [
  'health_connect',
  'apple_health',
  'phone_steps',
  'gadgetbridge_import',
  'ble_direct',
] as const;
export const TelemetrySourceSchema = z.enum(PASSIVE_TELEMETRY_SOURCES);
export type TelemetrySource = z.infer<typeof TelemetrySourceSchema>;

/**
 * Daily sleep summary. Missing sleep omits `sleep` or sets it to `null` (never `durationMin: 0`).
 * No sleep stages (REM/Deep) in v1 due to low accuracy on budget wearables.
 */
export const PassiveSleepSummarySchema = z
  .object({
    /** Sleep onset as Unix timestamp in ms (within ±12h of `dayStartMs`). */
    onsetMs: z.number().int().min(PASSIVE_MIN_UNIX_MS).max(PASSIVE_MAX_UNIX_MS),
    /** Wake time as Unix timestamp in ms (strictly > `onsetMs`, within -3h..+24h of `dayStartMs`). */
    wakeMs: z.number().int().min(PASSIVE_MIN_UNIX_MS).max(PASSIVE_MAX_UNIX_MS),
    durationMin: z.number().int().min(1).max(1440),
    awakenings: z.number().int().min(0).max(200).optional(),
    inBedMin: z.number().int().min(1).max(1440).optional(),
  })
  .strict();
export type PassiveSleepSummary = z.infer<typeof PassiveSleepSummarySchema>;

/** Daily step/activity aggregate. Absent sensor data omits `activity` / sets `null` (never 0). */
export const PassiveActivitySummarySchema = z
  .object({
    steps: z.number().int().min(0).max(200_000),
    /** Steps between 00:00 and 05:00 local time. */
    nightSteps: z.number().int().min(0).max(50_000).optional(),
    activeMinutes: z.number().int().min(0).max(1440).optional(),
  })
  .strict();
export type PassiveActivitySummary = z.infer<typeof PassiveActivitySummarySchema>;

/** Daily nocturnal/resting heart-rate aggregate. */
export const PassiveCardioSummarySchema = z
  .object({
    restingHr: z.number().min(25).max(220).optional(),
    sleepMeanHr: z.number().min(25).max(220).optional(),
    hrvRmssd: z.number().min(1).max(300).optional(),
  })
  .strict();
export type PassiveCardioSummary = z.infer<typeof PassiveCardioSummarySchema>;

/**
 * Signed, encrypted daily passive telemetry aggregate (E2EE inside `DiaryEnvelope.body`).
 * All timestamps are Unix epoch milliseconds; the diary server never sees plaintext fields.
 */
export const PassiveDailySummarySchema = z
  .object({
    kind: z.literal('passive_daily'),
    /** Unix timestamp (ms) of local midnight 00:00:00.000 in `tzOffsetMin` (idempotent upsert key). */
    dayStartMs: z.number().int().min(PASSIVE_MIN_UNIX_MS).max(PASSIVE_MAX_UNIX_MS),
    /** Local timezone offset in minutes (e.g. +180 for UTC+3). */
    tzOffsetMin: z.number().int().min(-720).max(840),
    source: TelemetrySourceSchema,
    wearableConnected: z.boolean(),
    deviceLabel: z.string().trim().min(1).max(80).optional(),
    /** Fraction of the day with valid coverage, 0..1. */
    completeness: z.number().min(0).max(1),
    sleep: PassiveSleepSummarySchema.nullable().optional(),
    activity: PassiveActivitySummarySchema.nullable().optional(),
    cardio: PassiveCardioSummarySchema.nullable().optional(),
    /** Unix timestamp (ms) when this aggregate was captured. */
    capturedAtMs: z.number().int().min(PASSIVE_MIN_UNIX_MS).max(PASSIVE_MAX_UNIX_MS),
  })
  .strict()
  .superRefine((value, ctx) => {
    const shifted = value.dayStartMs + value.tzOffsetMin * PASSIVE_MS_PER_MIN;
    if (((shifted % PASSIVE_MS_PER_DAY) + PASSIVE_MS_PER_DAY) % PASSIVE_MS_PER_DAY !== 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['dayStartMs'],
        message: 'dayStartMs must align to local midnight for tzOffsetMin',
      });
    }
    if (value.sleep) {
      const onsetOffsetMin = (value.sleep.onsetMs - value.dayStartMs) / PASSIVE_MS_PER_MIN;
      const wakeOffsetMin = (value.sleep.wakeMs - value.dayStartMs) / PASSIVE_MS_PER_MIN;
      if (onsetOffsetMin < -720 || onsetOffsetMin > 720) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['sleep', 'onsetMs'],
          message: 'onsetMs must be within ±12h of dayStartMs',
        });
      }
      if (
        wakeOffsetMin < -180 ||
        wakeOffsetMin > 1440 ||
        value.sleep.wakeMs <= value.sleep.onsetMs
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['sleep', 'wakeMs'],
          message: 'wakeMs must be after onsetMs and within [-3h, +24h] of dayStartMs',
        });
      }
    }
  });
export type PassiveDailySummary = z.infer<typeof PassiveDailySummarySchema>;

/** One 15-minute heart-rate bucket anchored to absolute local wall-clock slots. */
export const PassiveIntradayHrBucketSchema = z
  .object({
    bucketStartMs: z.number().int().min(PASSIVE_MIN_UNIX_MS).max(PASSIVE_MAX_UNIX_MS),
    meanBpm: z.number().min(25).max(240),
    minBpm: z.number().min(25).max(240),
    maxBpm: z.number().min(25).max(240),
    sampleCount: z.number().int().min(1).max(3600),
    /** True when bucket overlaps a recorded workout/exercise session (excluded from dose stats). */
    inWorkout: z.boolean().optional(),
    /** True when bucket overlaps a sleep session. */
    inSleep: z.boolean().optional(),
  })
  .strict()
  .superRefine((bucket, ctx) => {
    if (bucket.minBpm > bucket.meanBpm + 0.5 || bucket.maxBpm < bucket.meanBpm - 0.5) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['meanBpm'],
        message: 'meanBpm must lie within [minBpm, maxBpm]',
      });
    }
  });
export type PassiveIntradayHrBucket = z.infer<typeof PassiveIntradayHrBucketSchema>;

/** One sparse blood-pressure reading (from HealthKit, Health Connect, or manual cuff). */
export const PassiveBloodPressurePointSchema = z
  .object({
    atMs: z.number().int().min(PASSIVE_MIN_UNIX_MS).max(PASSIVE_MAX_UNIX_MS),
    systolic: z.number().min(50).max(280),
    diastolic: z.number().min(30).max(200),
  })
  .strict()
  .superRefine((point, ctx) => {
    if (point.diastolic >= point.systolic) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['diastolic'],
        message: 'diastolic must be strictly lower than systolic',
      });
    }
  });
export type PassiveBloodPressurePoint = z.infer<typeof PassiveBloodPressurePointSchema>;

/**
 * Signed, E2EE intraday vitals day (15-min HR buckets + sparse BP points) shared ONLY when
 * the patient enables the separate intraday opt-in consent. Bounded to the newest 14 days.
 */
export const PassiveIntradayDaySchema = z
  .object({
    kind: z.literal('passive_intraday'),
    dayStartMs: z.number().int().min(PASSIVE_MIN_UNIX_MS).max(PASSIVE_MAX_UNIX_MS),
    tzOffsetMin: z.number().int().min(-720).max(840),
    source: TelemetrySourceSchema,
    deviceLabel: z.string().trim().min(1).max(80).optional(),
    bucketMinutes: z.literal(PASSIVE_INTRADAY_BUCKET_MINUTES),
    hrBuckets: z.array(PassiveIntradayHrBucketSchema).max(96),
    bpPoints: z.array(PassiveBloodPressurePointSchema).max(48).optional(),
    restingHr: z.number().min(25).max(220).optional(),
    capturedAtMs: z.number().int().min(PASSIVE_MIN_UNIX_MS).max(PASSIVE_MAX_UNIX_MS),
  })
  .strict()
  .superRefine((value, ctx) => {
    const shifted = value.dayStartMs + value.tzOffsetMin * PASSIVE_MS_PER_MIN;
    if (((shifted % PASSIVE_MS_PER_DAY) + PASSIVE_MS_PER_DAY) % PASSIVE_MS_PER_DAY !== 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['dayStartMs'],
        message: 'dayStartMs must align to local midnight for tzOffsetMin',
      });
    }
    const dayEndMs = value.dayStartMs + PASSIVE_MS_PER_DAY;
    for (let i = 0; i < value.hrBuckets.length; i += 1) {
      const b = value.hrBuckets[i];
      if (b && (b.bucketStartMs < value.dayStartMs || b.bucketStartMs >= dayEndMs)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['hrBuckets', i, 'bucketStartMs'],
          message: 'hrBucket must fall inside [dayStartMs, dayStartMs + 24h)',
        });
      }
    }
    for (let i = 0; i < (value.bpPoints?.length ?? 0); i += 1) {
      const p = value.bpPoints?.[i];
      if (p && (p.atMs < value.dayStartMs || p.atMs >= dayEndMs)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['bpPoints', i, 'atMs'],
          message: 'bpPoint must fall inside [dayStartMs, dayStartMs + 24h)',
        });
      }
    }
  });
export type PassiveIntradayDay = z.infer<typeof PassiveIntradayDaySchema>;

export const DIARY_MEDIA_RECORD = /^media-(offer|answer|cancel)-([a-z0-9]{20})$/u;
export const DiaryMediaSignalSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('offer'), sdp: z.string().min(1).max(12_000) }).strict(),
  z.object({ kind: z.literal('answer'), sdp: z.string().min(1).max(12_000) }).strict(),
  z.object({ kind: z.literal('cancel') }).strict(),
]);
export type DiaryMediaSignal = z.infer<typeof DiaryMediaSignalSchema>;

export const DiaryMediaIceSchema = z.object({
  iceServers: z
    .array(
      z.object({
        urls: z.string().regex(/^(?:stuns?|turns?):[^\s]+$/u),
        username: z.string().optional(),
        credential: z.string().optional(),
      }),
    )
    .max(4),
});

export const DiaryStoredEnvelopeSchema = DiaryEnvelopeSchema.extend({
  seq: z.number().int().min(1),
  at: z.string(),
});
export type DiaryStoredEnvelope = z.infer<typeof DiaryStoredEnvelopeSchema>;

export const DiaryPatientCreateSchema = z.object({
  id: DiaryIdSchema,
  /** The owner's copy of the epoch-1 key. */
  key: DiaryWrappedKeySchema,
});

/**
 * Presence definition. A patient's phone talks to the service on open, when it becomes visible or
 * online again, on every live-event reconnect and every `SYNC_INTERVAL_MS` (60 s) while the diary is
 * visible; each of those authenticated requests stamps the device's `last_seen_at`. A patient is
 * «online» while the newest stamp over her phones is younger than 2.5 sync intervals, so one missed
 * beat does not flicker the indicator and a closed diary turns offline within ~2.5 minutes.
 */
export const DIARY_ONLINE_WINDOW_MS = 150_000;
/** The service tells a patient's doctors at most this often about a changed `lastSeenAt`. */
export const DIARY_PRESENCE_EVENT_INTERVAL_MS = 60_000;

export const DiaryPatientSummarySchema = z.object({
  id: DiaryIdSchema,
  role: DiaryRoleSchema,
  status: z.enum(['active', 'pending', 'withdrawn']),
  ownerId: DiaryIdSchema,
  keys: z.array(DiaryWrappedKeySchema),
  epoch: z.number().int().min(1),
  lastSeq: z.number().int().min(0),
  lastRecordAt: z.string().nullable(),
  openAlerts: z.number().int().min(0),
  /** The patient's own phones (carers' are counted in `carers`). */
  devices: z.number().int().min(0),
  carers: z.number().int().min(0).default(0),
  /** Latest authenticated request of any of the patient's own phones (presence metadata only). */
  lastSeenAt: z.string().optional(),
  /** A phone made a request within `DIARY_ONLINE_WINDOW_MS`. */
  online: z.boolean(),
  createdAt: z.string(),
});
export type DiaryPatientSummary = z.infer<typeof DiaryPatientSummarySchema>;

/** Content-free live event `presence`: a patient went online or offline, or was seen again. */
export const DiaryPresenceEventSchema = z.object({
  patientId: DiaryIdSchema,
  online: z.boolean(),
  lastSeenAt: z.string().optional(),
});
export type DiaryPresenceEvent = z.infer<typeof DiaryPresenceEventSchema>;

/**
 * Who a paired device belongs to: the patient, or a carer (опекун, DIARY25) whom the doctor added
 * with the patient's consent. A carer's phone reads and marks the diary like the patient's; it
 * cannot withdraw the patient's consent, and it is told when a dose goes unmarked.
 */
export const DiaryDeviceKindSchema = z.enum(['patient', 'carer']);
export type DiaryDeviceKind = z.infer<typeof DiaryDeviceKindSchema>;

export const DiaryPairingCreateSchema = z.object({
  secretHash: base64Url.max(100),
  /** The device's key copies for every epoch, sealed with a key derived from the secret. */
  keys: sealed.max(20_000),
  /** Absent: the patient's own phone. */
  kind: DiaryDeviceKindSchema.optional(),
});

export const DiaryPairRequestSchema = z
  .object({
    patientId: DiaryIdSchema,
    /** `pairingProof(secret)` (SEC-AUDIT1); the secret seals the keys and stays on the phone. */
    proof: base64Url.max(100).optional(),
    /** The secret itself: only phones before SEC-AUDIT1 send it. */
    secret: base64Url.max(100).optional(),
    identity: DiaryPublicIdentitySchema,
  })
  .refine((input) => (input.proof === undefined) !== (input.secret === undefined), {
    message: 'proof or secret',
  });
export const DiaryPairResponseSchema = z.object({
  deviceId: DiaryIdSchema,
  token: base64Url,
  keys: sealed,
  kind: DiaryDeviceKindSchema.default('patient'),
});

/**
 * What a push tells the device, inside the payload encrypted for its browser (RFC 8291): the kind
 * of event and, for a reminder, its moment. Never a name, a medicine or a value (ADR-0026).
 */
export const DIARY_PUSH_KINDS = [
  'plan',
  'tip',
  'correction',
  'reminder',
  'alert',
  'withdrawn',
  'invite',
  /** To a carer: a dose was not marked taken `DIARY_MISSED_AFTER_MS` after its moment `at`. */
  'missed',
  /** To the patient's phones: a carer joined the diary. */
  'carer',
] as const;
export const DiaryPushPayloadSchema = z.object({
  kind: z.enum(DIARY_PUSH_KINDS),
  /** The reminder's (or the missed dose's) moment (ISO). */
  at: z.string().datetime().optional(),
});
export type DiaryPushPayload = z.infer<typeof DiaryPushPayloadSchema>;
/** What a doctor's records change for the patient, so the patient's notification can say it. */
export const DiaryRecordsNoticeSchema = z.enum(['plan', 'tip', 'correction']);
export type DiaryRecordsNotice = z.infer<typeof DiaryRecordsNoticeSchema>;

export const DiaryRecordsPushSchema = z.object({
  records: z.array(DiaryEnvelopeSchema).min(1).max(200),
  notice: DiaryRecordsNoticeSchema.optional(),
  mediaOfferSeq: z.number().int().positive().optional(),
});
export const DiaryRecordsPushResponseSchema = z.object({ seqs: z.array(z.number().int()) });
export const DiaryRecordsPageSchema = z.object({
  records: z.array(DiaryStoredEnvelopeSchema),
  last: z.number().int().min(0),
  more: z.boolean(),
});

export const DiaryMemberSchema = z.object({
  doctor: DiaryDoctorProfileSchema,
  role: DiaryRoleSchema,
  status: z.enum(['active', 'pending']),
  addedAt: z.string(),
});
export type DiaryMember = z.infer<typeof DiaryMemberSchema>;

export const DiaryDeviceSchema = z.object({
  id: DiaryIdSchema,
  kind: DiaryDeviceKindSchema.default('patient'),
  identity: DiaryPublicIdentitySchema,
  createdAt: z.string(),
  lastSeenAt: z.string().nullable(),
});
export type DiaryDevice = z.infer<typeof DiaryDeviceSchema>;

export const DiaryPatientDetailSchema = z.object({
  members: z.array(DiaryMemberSchema),
  devices: z.array(DiaryDeviceSchema),
});
export type DiaryPatientDetail = z.infer<typeof DiaryPatientDetailSchema>;

export const DiaryMemberInviteSchema = z.object({
  doctorId: DiaryIdSchema,
  role: z.enum(['editor', 'reader']),
  keys: z.array(DiaryWrappedKeySchema).min(1).max(200),
});
export const DiaryMemberPatchSchema = z.object({ role: z.enum(['editor', 'reader']) });

/** A new epoch after a removal: the new key for every member and device left. */
export const DiaryEpochCreateSchema = z.object({
  epoch: z.number().int().min(2),
  keys: z.array(DiaryWrappedKeySchema).min(1).max(500),
});

export const DiaryDeviceKeysSchema = z.object({ keys: z.array(DiaryWrappedKeySchema) });

/** `GET /api/auth/me`: the signed-in doctor; `admin` is present (true) only for the service owner. */
export const DiaryMeResponseSchema = z.object({
  doctor: DiaryDoctorProfileSchema,
  identityBlob: sealed,
  admin: z.boolean().optional(),
  privacy: DiaryPrivacyRecordSchema.optional(),
});
export type DiaryMeResponse = z.infer<typeof DiaryMeResponseSchema>;

/** Weeks in the service overview's time series (`DiaryAdminStats.weeks`). */
export const DIARY_ADMIN_WEEKS = 12;

const count = z.number().int().min(0);

/** Upper bound of any figure in `DiaryDoctorTotals` (and of the sums over all doctors). */
export const DIARY_TOTALS_MAX = 10_000_000;
const totalsCount = z.number().int().min(0).max(DIARY_TOTALS_MAX);
const intakes = z
  .object({ done: totalsCount, total: totalsCount })
  .refine((value) => value.done <= value.total, 'done exceeds total');

/**
 * `PUT /api/doctor/totals`: one doctor's app reports summary numbers over the diaries the doctor
 * owns (ADR-0026 §7): never per patient, no ids, no names. `adherence7` / `adherence30` are the
 * planned (`total`) and marked (`done`) intakes of the last 7 / 30 days.
 */
export const DiaryDoctorTotalsSchema = z
  .object({
    /** Owned diaries with at least one active plan item. */
    diaries: totalsCount,
    /** Active plan items (not ended), summed over those diaries. */
    prescriptions: totalsCount,
    adherence7: intakes,
    adherence30: intakes,
    // Strict: a client that adds anything else (an id, a name) is refused, not trimmed.
  })
  .strict();
export type DiaryDoctorTotals = z.infer<typeof DiaryDoctorTotalsSchema>;

/**
 * `GET /api/admin/stats` (super-admin, `DIARY_ADMIN_EMAILS`): aggregates over what the server
 * already sees (ADR-0026 §7): counts and times, doctors' names and e-mails. No patient is
 * identified, no record is read.
 */
export const DiaryAdminStatsSchema = z.object({
  generatedAt: z.string(),
  doctors: z.object({
    total: count,
    /** Doctors who have at least one active diary. */
    withPatients: count,
    new7: count,
    new30: count,
  }),
  patients: z.object({
    /** Diaries not withdrawn. */
    total: count,
    withdrawn: count,
    /** With at least one paired patient phone. */
    withPhone: count,
    /** With at least one paired carer phone. */
    withCarer: count,
    /** A record in the last 7 / 30 days. */
    active7: count,
    active30: count,
    new7: count,
    new30: count,
  }),
  /** Paired phones that are not revoked. */
  phones: z.object({ patient: count, carer: count }),
  records: z.object({ total: count, last7: count, last30: count }),
  alerts: z.object({ total: count, open: count }),
  /**
   * Sums of the totals the doctors' apps reported (`DiaryDoctorTotalsSchema`); a doctor who never
   * reported adds nothing, and a report is kept however old it is.
   */
  diariesWithPlan: count,
  prescriptions: count,
  adherence7: z.object({ done: count, total: count }),
  adherence30: z.object({ done: count, total: count }),
  /** Oldest first; `start` is the Monday (UTC, YYYY-MM-DD) of a week. */
  weeks: z.array(z.object({ start: z.string(), newDoctors: count, newPatients: count })),
  /** Newest activity first. */
  doctorRows: z.array(
    z.object({
      name: z.string(),
      email: z.string(),
      patients: count,
      activePatients: count,
      /** Time of the newest record in the doctor's diaries. */
      lastActivityAt: z.string().nullable(),
      /** Active plan items the doctor's app reported; null: it never reported. */
      prescriptions: count.nullable(),
      /** Marked share of planned intakes over 30 days, 0–1; null: nothing reported or planned. */
      adherence30: z.number().min(0).max(1).nullable(),
      /** When the doctor's app last reported its totals. */
      totalsAt: z.string().nullable(),
    }),
  ),
});
export type DiaryAdminStats = z.infer<typeof DiaryAdminStatsSchema>;

export const DiaryAlertSchema = z.object({
  id: z.number().int(),
  patientId: DiaryIdSchema,
  kind: z.enum(['urgent', 'withdrawn']),
  at: z.string(),
});
export type DiaryAlert = z.infer<typeof DiaryAlertSchema>;

/**
 * A push service address the server may POST to (SEC-AUDIT1): https on the default port, a public
 * host name, no credentials. Push services (FCM, Mozilla, Apple, Microsoft, browser vendors) all
 * look like that; loopback, private and metadata addresses, IP literals and local names do not, so
 * a subscription cannot point the server at its own network.
 */
export function isPushEndpoint(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:' || url.username || url.password) return false;
  if (url.port !== '' && url.port !== '443') return false;
  const host = url.hostname.toLowerCase().replace(/\.$/u, '');
  if (!host.includes('.') || host.startsWith('[')) return false;
  if (/^[\d.]+$/u.test(host) || /^0x/u.test(host)) return false;
  return !/(^|\.)(localhost|local|internal|intranet|lan|home\.arpa|test)$/u.test(host);
}

export const DiaryPushSubscriptionSchema = z.object({
  endpoint: z.string().url().max(1000).refine(isPushEndpoint, 'https push service only'),
  /** The browser's payload keys (`PushSubscription.toJSON().keys`); without them pushes are empty. */
  keys: z.object({ p256dh: base64Url.max(120), auth: base64Url.max(40) }).optional(),
});

/**
 * Dose and checkpoint reminders of a patient's phone: only the moments, computed on the phone for
 * the next days (the server never sees the plan). Each `PUT` replaces the phone's list.
 */
export const DIARY_REMINDER_DAYS = 14;
export const DIARY_REMINDER_MAX = 400;
/** A reminder the server could not send this long after its moment is dropped. */
export const DIARY_REMINDER_GRACE_MS = 20 * 60_000;
/** A carer hears of a dose that is still not marked taken this long after its moment. */
export const DIARY_MISSED_AFTER_MS = 30 * 60_000;
export const DiaryRemindersSchema = z.object({
  at: z.array(z.string().datetime()).max(DIARY_REMINDER_MAX),
  /**
   * Only while the diary has a carer (DIARY25). From the patient's phone: the dose moments of the
   * coming days not all marked taken, kept for the missed-dose notice (this list replaces the
   * earlier one). From any phone: the moments whose doses are all marked taken.
   */
  checks: z.array(z.string().datetime()).max(DIARY_REMINDER_MAX).optional(),
  taken: z.array(z.string().datetime()).max(DIARY_REMINDER_MAX).optional(),
});

/** What the service tells a client before sign-in. */
export const DiaryServerInfoSchema = z.object({ signup: z.enum(['open', 'invite']) });

export const DiaryPushKeySchema = z.object({ publicKey: base64Url.nullable() });

export const DiaryErrorSchema = z.object({ error: z.string() });

// Standalone plan handoff. Neither the human code nor the invitation reaches this service.
export const PlanLookupSchema = z
  .object({ lookup: z.string().regex(/^[A-Za-z0-9_-]{43}$/u) })
  .strict();
export const PlanEnvelopeSchema = z
  .object({ sealed: z.string().regex(/^[A-Za-z0-9_-]{40,12000}$/u) })
  .strict();
export const PlanDepositSchema = PlanLookupSchema.extend(PlanEnvelopeSchema.shape);
export const PlanReceiptSchema = z.object({ expiresAt: z.string().datetime() });
