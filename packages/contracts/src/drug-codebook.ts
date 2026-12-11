/**
 * Shared contract for the transcoded offline Drug Codebook (`drug-codebook.json`) and
 * Clinical Recommendation Briefings (`kr-briefings.json`).
 *
 * Design invariants:
 * - Zero repetition of long Russian prose: diagnoses, symptoms, adverse effects, contraindications,
 *   and red flags store canonical ICD-10 / ICD-11 codes or short custom dictionary IDs (`C*`, `E*`,
 *   `R*`, `M*`, `A*`, `G*`), paired with a short clinical qualifier ONLY when nuance would otherwise
 *   be lost (`[code, note]`).
 * - Unconfirmed receptor hypotheses are explicitly flagged (`confirmed: false`) whenever an
 *   instruction states a clinical effect without substantiating its receptor mechanism.
 * - Provenance is preserved (`sourceDocIds`, `krId`, `sectionId`): these packs power instant
 *   first-screen briefings and never replace official full texts.
 */

/** Either a bare dictionary/ICD code (`"I10"`, `"11:BA00"`, `"C12"`) or `[code, qualifier]`. */
export type CodedTermRef = string | readonly [code: string, note: string];

export interface CodedConditionDictEntry {
  readonly ru: string;
  readonly icd10?: string | undefined;
  readonly icd11?: string | undefined;
}

export interface CodedEffectDictEntry {
  readonly ru: string;
  /** Default candidate receptor IDs (`R*`) associated with this effect when unconfirmed by label. */
  readonly rec?: readonly string[] | undefined;
}

export interface CodedReceptorDictEntry {
  readonly name: string;
  readonly zone?: string | undefined;
}

export interface CodedAntidoteDictEntry {
  readonly ru: string;
  readonly inn?: string | undefined;
}

export interface CodedTextbookGroupEntry {
  /** Memorable clinical / textbook class name (e.g. «Атипичный антипсихотик», «Петлевой диуретик»). */
  readonly ru: string;
  readonly short?: string | undefined;
  /** Optional clinical mnemonic / generation / subclass note. */
  readonly alt?: string | undefined;
}

export interface CodedFormDescriptionEntry {
  readonly ru: string;
  readonly route: string;
  readonly desc: string;
}

export interface DrugCodebookDictionary {
  /** Referenced ICD-10 codes -> Russian title (subset used by the pack). */
  readonly icd10: Readonly<Record<string, string>>;
  /** Referenced ICD-11 MMS codes (without `11:` prefix) -> Russian title. */
  readonly icd11: Readonly<Record<string, string>>;
  /** Automatic WHO ICD-10 -> ICD-11 crosswalk for referenced ICD-10 codes. */
  readonly icd10To11: Readonly<Record<string, readonly string[]>>;
  /** Custom clinical conditions / non-ICD contraindications / cautions (`C1`, `C2`, ...). */
  readonly cond: Readonly<Record<string, CodedConditionDictEntry>>;
  /** Canonical pharmacological / clinical effects (`E1`, `E2`, ...). */
  readonly eff: Readonly<Record<string, CodedEffectDictEntry>>;
  /** Canonical molecular targets / receptors (`R1`, `R2`, ...). */
  readonly rec: Readonly<Record<string, CodedReceptorDictEntry>>;
  /** Lab & clinical monitoring parameters (`M1`, `M2`, ...). */
  readonly mon: Readonly<Record<string, string>>;
  /** Specific pharmacological antidotes (`A1`, `A2`, ...). */
  readonly ant: Readonly<Record<string, CodedAntidoteDictEntry>>;
  /** Memorable textbook / clinical group names (`G1`, `G2`, ...). */
  readonly grp: Readonly<Record<string, CodedTextbookGroupEntry>>;
  /** Short clinical descriptions of dosage forms / routes for the Form modal. */
  readonly formDesc: Readonly<Record<string, CodedFormDescriptionEntry>>;
}

export interface CodedEffectEntry {
  /** Effect dictionary ID (`E*`). */
  readonly e: string;
  /** Receptor IDs (`R*`) linked to this effect. */
  readonly r?: readonly string[] | undefined;
  /**
   * `true` for an instruction-derived effect; if `r` is present the link must also
   * be substantiated by the instruction / curated receptor profile;
   * `false` when inferred from pharmacological class / effect (must render with an explicit
   * «предположительно / не подтверждено инструкцией» marker).
   */
  readonly confirmed: boolean;
  readonly note?: string | undefined;
}

export interface CodedTargetEntry {
  /** Receptor/target ID (`R*`). */
  readonly r: string;
  readonly action: string;
  readonly zone?: string | null | undefined;
  readonly confirmed: boolean;
}

export interface CompiledDrugRegimen {
  readonly ind?: string | null | undefined;
  readonly state?: string | null | undefined;
  readonly pop?: string | null | undefined;
  readonly ageMinY?: number | null | undefined;
  readonly dMin?: number | null | undefined;
  readonly dMax?: number | null | undefined;
  readonly u?: string | null | undefined;
  readonly perKg?: boolean | undefined;
  readonly freqMin?: number | null | undefined;
  readonly freqMax?: number | null | undefined;
  readonly intervalH?: number | null | undefined;
  readonly intervalD?: number | null | undefined;
  readonly maxDay?: number | null | undefined;
  readonly durMinD?: number | null | undefined;
  readonly durMaxD?: number | null | undefined;
}

export interface CompiledIvProtocol {
  readonly dilSol?: string | null | undefined;
  readonly volMlMin?: number | null | undefined;
  readonly volMlMax?: number | null | undefined;
  readonly rateMin?: number | null | undefined;
  readonly rateMax?: number | null | undefined;
  readonly rateU?: string | null | undefined;
  readonly durMinM?: number | null | undefined;
  readonly durMaxM?: number | null | undefined;
  readonly device?: string | null | undefined;
  readonly rateDep?: string | null | undefined;
}

export interface CompiledTherapyStage {
  readonly step?: number | null | undefined;
  readonly phase?: string | null | undefined;
  readonly route?: string | null | undefined;
  readonly dose?: string | null | undefined;
  readonly days?: number | null | undefined;
  readonly repeatD?: number | null | undefined;
}

export interface CompiledDrugPk {
  readonly tHalfMinH?: number | undefined;
  readonly tHalfMaxH?: number | undefined;
  readonly tmaxMinH?: number | undefined;
  readonly tmaxMaxH?: number | undefined;
  readonly bioavailPct?: number | undefined;
  readonly proteinBindPct?: number | undefined;
  readonly renalExcrPct?: number | undefined;
  readonly bbb?: string | undefined;
  readonly cyp?: readonly string[] | undefined;
  readonly cypInh?: readonly string[] | undefined;
  readonly cypInd?: readonly string[] | undefined;
  readonly activeMetabolite?: boolean | undefined;
}

export interface CompiledDrugSafety {
  readonly minAgeY?: number | null | undefined;
  readonly maxAgeY?: number | null | undefined;
  readonly childMinKg?: number | null | undefined;
  readonly elderly?: string | null | undefined;
  readonly elderlyAgeY?: number | null | undefined;
  readonly pregnancy?: string | null | undefined;
  readonly pregAvoidTri?: readonly number[] | undefined;
  readonly lactation?: string | null | undefined;
  readonly renalAdj?: string | null | undefined;
  readonly renalRedEgfr?: number | null | undefined;
  readonly renalContraEgfr?: number | null | undefined;
  readonly hepaticAdj?: string | null | undefined;
  readonly hepaticCpContra?: string | null | undefined;
  readonly alcohol?: string | null | undefined;
  readonly driving?: string | null | undefined;
  readonly rx?: boolean | null | undefined;
}

export interface CompiledDrugForm {
  /** Human-readable dosage form name (e.g. «таблетки», «раствор для инъекций»). */
  readonly form: string;
  readonly route: string;
  /**
   * Clinically distinct modified formula / salt / delivery system tag when this form/trade-name
   * differs pharmacologically from the base INN (e.g. «Липосомальный», «Пролонг», «Депо»,
   * «Сукцинат», «Тартрат», «Диспергируемый», «Калиевая соль»).
   */
  readonly variantTag?: string | undefined;
  /** Key into `dict.formDesc` for the form modal short description. */
  readonly descKey?: string | undefined;
  readonly strengths: readonly string[];
  readonly tradeNames?: readonly string[] | undefined;
  readonly food?: string | null | undefined;
  readonly rx?: boolean | null | undefined;
  readonly storageMaxC?: number | null | undefined;
  readonly shelfOpenD?: number | null | undefined;
  readonly missedDose?: string | null | undefined;
  readonly taper?: boolean | undefined;
  readonly indications?: readonly CodedTermRef[] | undefined;
  readonly regimens: readonly CompiledDrugRegimen[];
  readonly ivProtocols?: readonly CompiledIvProtocol[] | undefined;
  readonly stages?: readonly CompiledTherapyStage[] | undefined;
  readonly sourceDocIds: readonly string[];
}

export interface CompiledDrugKrSchemaRef {
  readonly krId: string;
  readonly krTitle: string;
  readonly sectionId?: string | undefined;
  readonly line?: string | undefined;
  readonly offLabel?: boolean | undefined;
}

export interface CompiledDrugChildrenBlock {
  readonly minAgeY?: number | null | undefined;
  readonly minKg?: number | null | undefined;
  readonly regimens: readonly CompiledDrugRegimen[];
  readonly notes?: readonly string[] | undefined;
}

export interface CompiledDrugCombinationsBlock {
  readonly avoid: readonly CodedTermRef[];
  readonly incompatIv?: readonly string[] | undefined;
  readonly therapeutic?:
    | readonly {
        readonly with: string;
        readonly indication?: string | undefined;
        readonly krId?: string | undefined;
      }[]
    | undefined;
}

export interface CompiledDrugRecord {
  /** Normalized canonical INN key (matches ESKLP / comparison index). */
  readonly slug: string;
  /** Canonical Russian INN display name. */
  readonly inn: string;
  /** Authoritative ATC codes (from ESKLP/GRLS consensus, never raw LLM hallucination). */
  readonly atc: readonly string[];
  /** Memorable textbook / clinical group IDs (`G*`). */
  readonly textbookGroups: readonly string[];
  /** Official pharmacotherapeutic group names from ESKLP/GRLS. */
  readonly officialGroups: readonly string[];
  /** All known trade names for this INN. */
  readonly tradeNames: readonly string[];
  /** Reserved for colloquial / street / narcotic aliases. */
  readonly aliases: readonly string[];
  readonly safety: CompiledDrugSafety;
  readonly effects: readonly CodedEffectEntry[];
  readonly targets: readonly CodedTargetEntry[];
  readonly pk: CompiledDrugPk | null;
  readonly indications: readonly CodedTermRef[];
  readonly contraindications: readonly CodedTermRef[];
  readonly caution: readonly CodedTermRef[];
  readonly adverse: readonly CodedTermRef[];
  readonly redFlags: readonly CodedTermRef[];
  readonly monitoring: readonly CodedTermRef[];
  readonly children: CompiledDrugChildrenBlock | null;
  readonly combinations: CompiledDrugCombinationsBlock;
  readonly schemas: readonly CompiledDrugKrSchemaRef[];
  /** Verified specific pharmacological antidote IDs (`A*`). */
  readonly antidotes: readonly string[];
  /** Per-dosage-form / route breakdown for the Forms → Modal drill-down. */
  readonly forms: readonly CompiledDrugForm[];
  readonly sourceDocIds: readonly string[];
  readonly verified: boolean;
}

export interface CompiledDrugCodebookPack {
  readonly schemaVersion: 1;
  readonly builtAt: string;
  readonly stats: {
    readonly sourceRecords: number;
    readonly uniqueDrugs: number;
    readonly icd10CodesUsed: number;
    readonly icd11CodesUsed: number;
    readonly customConditions: number;
    readonly effectsCount: number;
    readonly receptorsCount: number;
    readonly textbookGroupsCount: number;
  };
  readonly dict: DrugCodebookDictionary;
  readonly drugs: readonly CompiledDrugRecord[];
}

/* -------------------------------------------------------------------------- */
/* Clinical Recommendations (КР) First-Screen Briefings & Audit Contract      */
/* -------------------------------------------------------------------------- */

export interface KrBriefTreatmentLine {
  readonly line: '1st' | '2nd' | 'alt' | 'rescue' | 'prophylaxis' | 'maintenance' | 'other';
  readonly state?: string | null | undefined;
  readonly drugs: readonly string[];
  readonly summary: string;
  /** Short navigation topic, valid only for this source edition. */
  readonly mapCaption?: string;
  /** Verbatim condition from mapQuote; never an inferred decision branch. */
  readonly mapCondition?: string;
  readonly mapAdditionalCondition?: string;
  /** Full original source passage for the map (not an encoded or condensed summary). */
  readonly mapQuote?: string;
  readonly uur?: string | null | undefined;
  readonly udd?: number | null | undefined;
  readonly sectionId?: string | null | undefined;
}

export interface KrBriefCrossLink {
  readonly kind: 'drug' | 'term' | 'icd' | 'scale';
  readonly surface: string;
  readonly canonical: string;
  readonly targetId?: string | null | undefined;
  readonly sectionId?: string | null | undefined;
}

export interface KrDocumentFlaw {
  readonly kind:
    | 'ocr_garbled'
    | 'broken_table'
    | 'missing_section'
    | 'broken_links'
    | 'bad_headers'
    | 'truncated'
    | 'other';
  readonly where: string;
  readonly note: string;
}

export interface KrSchemeSection {
  readonly stage:
    | 'definition'
    | 'etiology'
    | 'classification'
    | 'epidemiology'
    | 'diagnostics'
    | 'treatment'
    | 'rehabilitation'
    | 'timing';
  readonly sectionId: string;
  readonly sourceTitle: string;
  readonly paragraphs: readonly string[];
  readonly links?: readonly { readonly title: string; readonly href: string }[];
  readonly points?: readonly {
    readonly text: string;
    readonly quote: string;
    /** Short navigation topic for the original passage. */
    readonly mapCaption?: string;
    /** Verbatim condition from quote; never an inferred decision branch. */
    readonly mapCondition?: string;
    readonly mapAdditionalCondition?: string;
  }[];
}

export interface CompiledKrBriefing {
  readonly algorithms?: readonly {
    readonly image: string;
    readonly sourceTitle: string;
    readonly sectionId: string;
    readonly caption?: string;
  }[];
  /** Official КР document ID (`kr.rf.<officialId>`). */
  readonly krId: string;
  readonly officialId: string;
  /** SHA-256 hex digest of the raw source КР JSON file for exact version/change tracking. */
  readonly sourceSha256?: string | undefined;
  readonly title: string;
  readonly year?: number | null | undefined;
  readonly population: 'adult' | 'child' | 'both';
  /** ICD-10 codes covered by this КР. */
  readonly icd10: readonly string[];
  /** ICD-11 codes mapped from ICD-10 or directly matched. */
  readonly icd11: readonly string[];
  /** Concise 1–2 sentence definition of the condition. */
  readonly definition: string;
  /** Who gets it most often / key risk groups & epidemiology. */
  readonly epidemiology: readonly string[];
  readonly etiology?: readonly string[];
  readonly followUpTiming?: readonly string[];
  readonly schemeSections?: readonly KrSchemeSection[];
  /** Clinical course variants / phenotypes / stages. */
  readonly courseVariants: readonly string[];
  /** Key diagnostic steps, criteria, labs, imaging, scales. */
  readonly diagnostics: readonly string[];
  /** Structured treatment lines / schemas & key drug combinations. */
  readonly treatmentLines: readonly KrBriefTreatmentLine[];
  /** Non-pharmacological treatment / surgery / urgent red flags. */
  readonly nonDrugAndUrgent: readonly string[];
  /** Rehabilitation, follow-up & secondary prevention. */
  readonly rehabilitation: readonly string[];
  /** Newly discovered verified cross-links (drugs, terms, scales) missing in raw HTML. */
  readonly crossLinks: readonly KrBriefCrossLink[];
  /** Detected OCR / table / structural defects flagging this КР for re-OCR / repair. */
  readonly flaws: readonly KrDocumentFlaw[];
  readonly needsRepair: boolean;
}

export interface CompiledKrBriefingsPack {
  readonly schemaVersion: 1;
  readonly builtAt: string;
  readonly stats: {
    readonly totalKr: number;
    readonly withTreatmentLines: number;
    readonly flaggedForRepair: number;
    readonly discoveredCrossLinks: number;
  };
  readonly briefings: readonly CompiledKrBriefing[];
}
