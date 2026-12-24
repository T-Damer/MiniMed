#!/usr/bin/env bun
/**
 * Compiles structured first-screen briefings, verified missing cross-links (drugs/terms/scales),
 * dual ICD-10 + ICD-11 codes, and an OCR/structural flaw audit across ALL active official
 * Minzdrav Clinical Recommendations (КР).
 *
 * Reads (read-only):
 *   - data/build/official-clinical-coverage-ledger.json   (active КР list)
 *   - data/raw/official-clinical-documents/*.json        (official GetClinrec2 JSONs)
 *   - data/build/kr-schemas/tables.jsonl                 (deterministic extracted tables)
 *   - data/build/clinical-medication-relations/*.json    (existing deterministic КР->drug links)
 *   - data/build/drug-codebook/drug-codebook.json        (compiled INN / trade-name vocabulary)
 *   - apps/app/src/features/icd11/icd10-icd11-map.json   (WHO 2026-01 ICD-10 -> ICD-11 crosswalk)
 *
 * Outputs (in `data/build/kr-briefs/`):
 *   - kr-briefings.json       (structured briefings for all active КР)
 *   - kr-briefings.json.gz    (gzipped companion pack for core download)
 *   - flaws.jsonl             (OCR/table/section defects queue for targeted re-OCR/repair)
 *   - report.json             (corpus metrics)
 *
 * Usage:
 *   bun scripts/compile-kr-briefings.ts --candidates --publish-public
 *   python3 scripts/select-kr-brief-points.py
 *   python3 scripts/build-kr-algorithms.py
 *   bun scripts/compile-kr-briefings.ts --publish-public
 *   python3 scripts/check-kr-brief-coverage.py --require-selection
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import type {
  CompiledDrugCodebookPack,
  CompiledKrBriefing,
  CompiledKrBriefingsPack,
  KrBriefCrossLink,
  KrBriefTreatmentLine,
  KrDocumentFlaw,
  KrSchemeSection,
} from '@localmed/contracts';

const LEDGER_PATH = 'data/build/official-clinical-coverage-ledger.json';
const RAW_KR_DIR = 'data/raw/official-clinical-documents';
const REPAIRED_KR_DIR = 'data/intermediate/kr-ocr-repaired';
const KR_RELATIONS_DIR = 'data/build/clinical-medication-relations';
const KR_TABLES_JSONL = 'data/build/kr-schemas/tables.jsonl';
const KR_ENCODED_JSONL = 'data/build/kr-encoded/kr.jsonl';
const DRUG_CODEBOOK_PATH = 'data/build/drug-codebook/drug-codebook.json';
const ICD10_TO_11_PATH = 'apps/app/src/features/icd11/icd10-icd11-map.json';

function stripHtml(html: string): string {
  if (!html) return '';
  return html
    .replace(/<img\b[^>]*>/giu, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/giu, ' ')
    .replace(/<script\b[\s\S]*?<\/script>/giu, ' ')
    .replace(/<(?:br|\/p|\/div|\/li|\/tr|\/h[1-6])[^>]*>/giu, '\n')
    .replace(/<[^>]+>/gu, ' ')
    .replace(/&nbsp;/giu, ' ')
    .replace(/&laquo;/giu, '«')
    .replace(/&raquo;/giu, '»')
    .replace(/&ndash;/giu, '–')
    .replace(/&mdash;/giu, '—')
    .replace(/&quot;/giu, '"')
    .replace(/&amp;/giu, '&')
    .replace(/&lt;/giu, '<')
    .replace(/&gt;/giu, '>')
    .replace(/&#(\d+);/gu, (_, n: string) => String.fromCharCode(Number(n)))
    .replace(/\u00ad/gu, '')
    .replace(/([а-яёa-z])-\s+([а-яёa-z])/giu, '$1$2')
    .replace(/[ \t\r]+/gu, ' ')
    .replace(/\n[ \t]+/gu, '\n')
    .replace(/\n{3,}/gu, '\n\n')
    .trim();
}

const timingSignal =
  /(?:кажд(?:ые?|ую|ый)|через|в течение|не реже|не позднее|раз в|интервалом)\s+(?:\d|недел|месяц|год|суток|сутки)|ежегодно|ежемесячно|еженедельно|ежедневно|\d+\s*(?:раза?|раз)\s+в\s+(?:год|месяц|недел|сутки)/iu;

const SCHEME_STAGES: ReadonlyArray<{
  stage: KrSchemeSection['stage'];
  ids: RegExp;
  prefer?: RegExp;
  requireMatch?: boolean;
}> = [
  { stage: 'definition', ids: /^doc_crat_info_1_1$/u },
  { stage: 'etiology', ids: /^doc_crat_info_1_2$/u },
  { stage: 'classification', ids: /^doc_crat_info_1_5$/u },
  { stage: 'epidemiology', ids: /^doc_crat_info_1_3$/u },
  { stage: 'diagnostics', ids: /^doc_diag_2(?:_\d+)?$/u, prefer: /рекоменду|критери/iu },
  {
    stage: 'treatment',
    ids: /^doc_3(?:_\d+)*$/u,
    prefer:
      /\d[\s–—.,/\d-]*(?:мг|мкг|мл|МЕ)|при тяж[её]лом|при л[её]гком|терапи[яию] первой линии/iu,
  },
  { stage: 'rehabilitation', ids: /^doc_[45]$/u, prefer: /рекоменду|контрол|наблюдени/iu },
  {
    stage: 'timing',
    ids: /^doc_[3456]$/u,
    prefer: timingSignal,
    requireMatch: true,
  },
];

interface DraftPoint {
  stage: string;
  sectionId: string;
  text: string;
  quote: string;
}

function readDraft(
  officialId: string,
  sourceSha256: string,
  candidatesOnly: boolean,
): DraftPoint[] {
  const editorialPath = join('data/intermediate/kr-brief-drafts', `${officialId}.json`);
  const path =
    candidatesOnly || existsSync(editorialPath)
      ? editorialPath
      : join('data/intermediate/kr-brief-selections', `${officialId}.json`);
  if (!existsSync(path)) return [];
  const draft = JSON.parse(readFileSync(path, 'utf8'));
  if (draft.officialId !== officialId) return [];
  if (draft.sourceSha256 !== sourceSha256) {
    const original = join(RAW_KR_DIR, `${officialId}.json`);
    if (
      !existsSync(original) ||
      createHash('sha256').update(readFileSync(original)).digest('hex') !== draft.sourceSha256
    )
      return [];
  }
  if (!Array.isArray(draft.stages)) throw new Error(`Invalid draft for ${officialId}`);
  return draft.stages.filter(
    (point: DraftPoint) =>
      point &&
      (path === editorialPath || point.stage !== 'classification') &&
      ['stage', 'sectionId', 'text', 'quote'].every(
        (key) =>
          typeof point[key as keyof DraftPoint] === 'string' &&
          point[key as keyof DraftPoint].trim().length > 0,
      ),
  );
}

function sourceLinks(html: string) {
  const links = new Map<string, { title: string; href: string }>();
  let active: { href: string; start: number; host: string } | undefined;
  for (const tag of html.matchAll(/<a(?=[\s>])[^>]*>|<\/a\s*>/giu)) {
    if (!tag[0].startsWith('</')) {
      active = undefined;
      const attr = /\shref\s*=\s*(?:"([^"]*)"|'([^']*)')/iu.exec(tag[0]);
      const href = (attr?.[1] ?? attr?.[2] ?? '').replaceAll('&amp;', '&');
      if (!/^https?:\/\//iu.test(href) || !URL.canParse(href)) continue;
      const url = new URL(href);
      if (!url.username && !url.password)
        active = { href, host: url.hostname, start: tag.index + tag[0].length };
      continue;
    }
    if (!active) continue;
    const { href, host, start } = active;
    active = undefined;
    const label = stripHtml(html.slice(start, tag.index)).trim();
    links.set(href, { title: label && !/^https?:\/\//iu.test(label) ? label : host, href });
  }
  return [...links.values()];
}

type SchemeStage = KrSchemeSection['stage'];

const stageSignals: Record<SchemeStage, RegExp> = {
  definition: /(?:[—–]|характеризуется|представляет собой)/iu,
  etiology: /причин|обусловлен|фактор.{0,12}риска|патогенез|возникает вследствие/iu,
  classification: /классификац|подразделяют|различают|выделяют|степен.{0,8}тяжест|стади[ия]/iu,
  epidemiology: /распростран[её]нност|заболеваемост|на 100|%/iu,
  diagnostics: /диагноз|критери|для (?:подтверждения|выявления)|рекомендуется/iu,
  treatment: /первой линии|терапи[яию] выбора|рекомендуется|рекомендуют|показан[оа]? /iu,
  rehabilitation: /реабилитац|диспансерн|наблюдени|контрол/iu,
  timing: timingSignal,
};

function evidencePoints(lines: readonly string[], stage: SchemeStage) {
  const candidates: { text: string; quote: string; score: number; order: number }[] = [];
  const seen = new Set<string>();
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index] ?? '';
    if (
      /^(?:уровень |убедительность |достоверность |таблиц[аы] \d|рисунок |приложение |см\. |https?:)/iu.test(
        line,
      )
    )
      continue;
    let quote = line;
    // Keep the introduction and its dependent list together. Never select an
    // isolated dose, a subordinate clause, or the first members of a longer list.
    if (line.endsWith(':')) {
      const list = [];
      for (let next = index + 1; next < lines.length; next++) {
        const item = lines[next] ?? '';
        if (!item || item.endsWith(':') || /^(?:Комментари|Уровень |Рекомендуется)/iu.test(item))
          break;
        list.push(item);
        if (/[.!?]$/u.test(item)) break;
      }
      if (!list.length || !/[.!?]$/u.test(list.at(-1) ?? '')) continue;
      quote = [line, ...list].join('\n');
      index += list.length;
    }
    if (!/^(?:[•–—-]\s*)?(?:[А-ЯЁA-Z«]|\d+[а-яА-Яa-zA-Z-])/u.test(quote) || /[;:,…]$/u.test(quote))
      continue;
    const whole = cleanSentence(quote).replace(/^Комментарии?[:.]\s*/iu, '');
    const sentences = segmentSentences(quote);
    // Keep instructions and all their qualifications together. In descriptive
    // sections a self-contained opening sentence can stand for a long paragraph.
    const text =
      ['definition', 'etiology', 'epidemiology'].includes(stage) &&
      sentences.length > 1 &&
      !/^(?:однако|кроме|за исключением|только|при этом)/iu.test(sentences[1] ?? '')
        ? (sentences[0] ?? whole)
        : whole;
    if (
      text.length < 8 ||
      text.length > 1700 ||
      quote.length > 3600 ||
      seen.has(text) ||
      !isBriefText(text)
    )
      continue;
    const signal = stageSignals[stage].test(text);
    if (stage === 'timing' && !signal) continue;
    seen.add(text);
    candidates.push({
      text,
      quote,
      order: index,
      score:
        (signal ? 6 : 0) +
        (text.length < 650 ? 2 : 0) +
        (/^(?:Рекомендуется|Не рекомендуется)/iu.test(text) ? 1 : 0),
    });
  }
  return candidates
    .sort((a, b) => b.score - a.score || a.order - b.order)
    .slice(0, stage === 'treatment' ? 4 : stage === 'diagnostics' ? 1 : 2)
    .sort((a, b) => a.order - b.order)
    .map(({ text, quote }) => ({ text, quote }));
}

/** Preserve explicit axes and their lists; words such as «формирование» are not diagnoses. */
function classificationPoints(html: string, lines: readonly string[]) {
  const axis =
    /(?:подразделя|делится на|делятся на|разделяют на|различают |выделяют |классифицир|классификац.{0,50}(?:по |включает)|форм[ыау].{0,18}(?:различают|выделяют)|по (?:степени тяжести|течению|этиологии|локализации).{0,50}:)/iu;
  const points: { text: string; quote: string }[] = [];
  const add = (text: string, quote: string) => {
    if (text.length >= 10 && isBriefText(text) && !points.some((point) => point.text === text))
      points.push({ text, quote });
  };
  for (const [index, line] of lines.entries()) {
    if (line.endsWith(':') && axis.test(line)) {
      const members: string[] = [];
      for (const member of lines.slice(index + 1)) {
        if (member.endsWith(':') || member.length > 500) break;
        members.push(member);
        if (/[.!?]$/u.test(member)) break;
      }
      if (members.length && /[.!?]$/u.test(members.at(-1) ?? '')) {
        const group = [line, ...members].join('\n');
        add(group, group);
      }
    } else {
      for (const sentence of segmentSentences(line)) {
        if (axis.test(sentence) && /[.!?]$/u.test(sentence) && line.includes(sentence))
          add(sentence, sentence);
      }
    }
  }
  // Unnumbered lists and lists with punctuation on every item still belong to the same axis.
  for (const list of html.matchAll(/<(ul|ol)\b[^>]*>([\s\S]*?)<\/\1>/giu)) {
    const items = Array.from((list[2] ?? '').matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/giu), (match) =>
      stripHtml(match[1] ?? '').trim(),
    );
    if (items.length < 2 || items.some((item) => !item || item.length > 260)) continue;
    const lead = stripHtml(html.slice(0, list.index)).split('\n').filter(Boolean).at(-1)?.trim();
    const group = [
      ...(lead && lead.length <= 220 && lead.endsWith(':') ? [lead] : []),
      ...items,
    ].join('\n');
    if (group.length <= 2200) add(group, group);
  }
  if (!points.length && /<table\b/iu.test(html)) {
    const caption = lines.find(
      (line) => /(?:классификац|стади|степени тяжести)/iu.test(line) && line.length <= 240,
    );
    const heading =
      caption ?? stripHtml(html.match(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/iu)?.[1] ?? '').trim();
    if (heading) add('Классификация приведена в таблице исходного раздела.', heading);
  }
  if (
    !points.length &&
    lines.length > 1 &&
    lines.join(' ').length <= 1600 &&
    lines.some((line) => /^[•–—-]|^\d+[.)]|;$/u.test(line))
  ) {
    const group = lines.join('\n');
    add(group, group);
  }
  if (!points.length) {
    const excerpt = lines.find((line) => line.length >= 12);
    if (excerpt) add('Классификация подробно приведена в исходном разделе КР.', excerpt);
  }
  return points;
}

let rejectedDraftQuotes = 0;
export function completeDraftPoint({ text, quote }: Pick<DraftPoint, 'text' | 'quote'>) {
  if (!isBriefText(quote)) return null;
  return { text: isBriefText(text) ? text : quote, quote };
}

function buildSchemeSections(
  sections: readonly { id?: string; title?: string; content?: string }[],
  draft: readonly DraftPoint[],
): KrSchemeSection[] {
  const result: KrSchemeSection[] = [];
  for (const rule of SCHEME_STAGES) {
    const stageDraft = draft.filter((point) => point.stage === rule.stage);
    const presented = new Set(stageDraft.map((point) => point.text));
    let additionalTreatment = 0;
    for (const section of sections) {
      if (!section.id || !section.title || !section.content) continue;
      const mapped = rule.ids.test(section.id);
      const explicit = draft.filter(
        (point) => point.stage === rule.stage && point.sectionId === section.id,
      );
      if (!mapped && !explicit.length) continue;
      // Keep paragraphs whole; never turn table cells into a prose dose or join a
      // dose in one paragraph to a subgroup mentioned only in another.
      const prose = section.content.replace(/<table\b[^>]*>[\s\S]*?<\/table>/giu, '\n');
      const sourceLines = stripHtml(prose)
        .split('\n')
        .map((text) => text.trim())
        .filter(Boolean);
      const paragraphs = sourceLines
        .map((text) => text.trim())
        .filter(
          (text) =>
            text.length >= 12 &&
            isBriefText(text) &&
            !/^(?:уровень убедительности|уровень достоверности|таблица \d|рисунок \d)/iu.test(text),
        );
      const preferred = paragraphs.filter((text) => rule.prefer?.test(text));
      const chosen = new Set(
        (rule.requireMatch ? preferred : [...preferred, ...paragraphs]).slice(
          0,
          rule.stage === 'treatment' ? 6 : 3,
        ),
      );
      const normalizeQuote = (text: string) => text.normalize('NFKC').replace(/\s+/gu, ' ').trim();
      const normalizedSource = normalizeQuote(stripHtml(section.content));
      const authored = explicit.filter((point) =>
        normalizedSource.includes(normalizeQuote(point.quote)),
      );
      if (authored.length !== explicit.length)
        throw new Error(`Unmatched editorial quote in ${section.id}`);
      const complete = authored.map(completeDraftPoint).filter((point) => point !== null);
      rejectedDraftQuotes += authored.length - complete.length;
      const stageHasDraft = stageDraft.length > 0 && !authored.length;
      const points = complete.length
        ? complete
        : stageHasDraft
          ? []
          : (rule.stage === 'classification'
              ? classificationPoints(section.content, sourceLines)
              : evidencePoints(sourceLines, rule.stage)
            ).filter((point) => normalizedSource.includes(normalizeQuote(point.quote)));
      if (
        mapped &&
        rule.stage === 'treatment' &&
        stageDraft.length > 0 &&
        additionalTreatment < 2
      ) {
        for (const point of evidencePoints(sourceLines, rule.stage)) {
          if (presented.has(point.text) || !normalizedSource.includes(normalizeQuote(point.quote)))
            continue;
          if (
            !/(?:первой линии|терапи[яию] выбора|при тяж[её]лом|в дозе|мг\/кг|противопоказан)/iu.test(
              point.text,
            )
          )
            continue;
          points.push(point);
          presented.add(point.text);
          if (++additionalTreatment === 2) break;
        }
      }
      const links = sourceLinks(section.content);
      if (chosen.size || points.length)
        result.push({
          stage: rule.stage,
          sectionId: section.id,
          sourceTitle: section.title,
          ...(links.length ? { links } : {}),
          ...(points.length ? { points: points.map(({ text, quote }) => ({ text, quote })) } : {}),
          paragraphs: mapped
            ? [...new Set(paragraphs.filter((text) => chosen.has(text)))]
            : complete.map((point) => point.quote),
        });
    }
  }
  return result;
}

// Captions describe the subject of the source, not a decision or a new recommendation.
// No model inference, leading-word truncation, or guessed branch is needed for a rebuild.
const manualMapCaptions: Record<string, readonly { cue: string; label: string }[]> = JSON.parse(
  readFileSync('apps/app/src/features/clinical/kr-map-captions.json', 'utf8'),
);
const topicSpans: Record<string, [number, number]> = JSON.parse(
  readFileSync('scripts/kr-path-topic-spans.json', 'utf8'),
);
const genericTopics = new Set([
  'Лечение',
  'Диагностика',
  'Профилактика',
  'Реабилитация',
  'Сроки контроля',
  'Классификационные признаки',
  'Классификация',
  'Прием',
  'Приём',
  'Консультации',
]);

function selectedTopic(quote: string): string | undefined {
  const key = createHash('sha256').update(quote).digest('hex').slice(0, 24);
  const span = topicSpans[key];
  if (!span) return;
  const chars = Array.from(quote);
  if (span[0] < 0 || span[1] <= span[0] || span[1] > chars.length)
    throw new Error(`Invalid clinical topic offsets for ${key}`);
  return captionCase(chars.slice(span[0], span[1]).join(''));
}

const mapStages = new Set<SchemeStage>([
  'classification',
  'diagnostics',
  'treatment',
  'timing',
  'rehabilitation',
]);
const topicBoundary =
  /(?=\s*(?:[,.();:[\]–—]|\d|$)|\s+(?:у |для |при |с целью |в целях |в случае |в зависимости |в том числе |в качестве |пациент|больн|детям|взрослым|всем |согласно |котор|что |если |поскольку |перед |после |в течение |в срок|в дозе|через |продолжительностью |в количестве |по показаниям|по требованию|необходим|проводится|назначается|рекоменд|осуществля|позволяет|является|показан|имеет|включает|должен|может|могут))/iu;
const actionTopic =
  /(?:^|(?<=\s))(?:проведение|выполнение|применение|использование|назначение|определение|исследование|оценка|измерение|выявление|коррекция|рассмотрение|выбор|контроль|наблюдение|мониторинг|консультация|осмотр|анализ|забор|сбор|удаление|резекция|введение|прием|приём|отмена|замена|профилактика|обследование|обучение|соблюдение|подтверждение|оптимизация|трансплантация|восстановление|вакцинация|лечение|терапия|реабилитация)\s+/giu;
const recommendedTopic = /рекоменд(?:уется|овано|уются|ованы)\s+/giu;
const interventionTopic =
  /(?:^|(?<=\s))(?:проводить|провести|выполнять|выполнить|применять|использовать|назначать|назначить|вводить|определять|выявлять|контролировать|регистрировать|рассматривать|соблюдать|оценить|оценивать|измерять)\s+/giu;

const namedTopics: readonly [RegExp, string][] = [
  [/гемотрансфузи|переливан.{0,5} крови/iu, 'Гемотрансфузии'],
  [/ингаляци/iu, 'Ингаляции'],
  [/массаж/iu, 'Массаж'],
  [/вскрыти.{0,5} панарици/iu, 'Вскрытие панариция'],
  [/некрэктоми/iu, 'Некрэктомия'],
  [/малоинвазивн.{0,5} вмешательств|малоинвазивн.{0,5} лечени/iu, 'Малоинвазивное вмешательство'],
  [/вакуумн.{0,5} терапи/iu, 'Вакуумная терапия'],
  [/гестаген/iu, 'Гестагены'],
  [/конкремент/iu, 'Конкременты'],
  [/фиброз/iu, 'Фиброз'],
  [/мертворожден/iu, 'Мертворождение'],
  [/гемоглобин/iu, 'Гемоглобин'],
  [/реконструкци/iu, 'Реконструкция'],
  [/имплантаци/iu, 'Имплантация'],
  [/реабилитационн.{0,5} команд/iu, 'Реабилитационная команда'],
  [/тренировк/iu, 'Тренировки'],
  [/гигиен/iu, 'Гигиена'],
  [/рубцеван/iu, 'Рубцевание'],
  [/гемостаз/iu, 'Гемостаз'],
  [/психотерапи/iu, 'Психотерапия'],
  [/иммунотерапи/iu, 'Иммунотерапия'],
  [/дезинфекци/iu, 'Дезинфекция'],
  [/дренирован/iu, 'Дренирование'],
  [/инфузи/iu, 'Инфузии'],
  [/психологическ.{0,5} помощ/iu, 'Психологическая помощь'],
  [/антигистаминн/iu, 'Антигистаминные средства'],
  [/функциональн.{0,5} исследован/iu, 'Функциональные исследования'],
  [/анамнестическ.{0,5} данн/iu, 'Анамнестические данные'],
  [/консультаци/iu, 'Консультации'],
  [/критери.{0,5} установлени.{0,5} диагноз/iu, 'Критерии диагноза'],
  [/длительност.{0,5} лечени/iu, 'Длительность лечения'],
  [/частот.{0,5} обращен/iu, 'Частота обращений'],
  [/приверженност/iu, 'Приверженность лечению'],
  [/хелаторн/iu, 'Хелаторная терапия'],
  [/эпидемиологическ.{0,5} анамнез/iu, 'Эпидемиологический анамнез'],
  [/анамнез/iu, 'Анамнез'],
  [/дифференциальн.{0,5} диагностик/iu, 'Дифференциальная диагностика'],
  [/гистологическ.{0,5} исследован/iu, 'Гистологическое исследование'],
  [/морфологическ.{0,5} исследован/iu, 'Морфологическое исследование'],
  [/иммуногистохимическ.{0,5} исследован/iu, 'Иммуногистохимическое исследование'],
  [/биохимическ.{0,5} анализ.{0,6} крови/iu, 'Биохимический анализ крови'],
  [/общ.{0,4} анализ.{0,6} крови/iu, 'Общий анализ крови'],
  [/общ.{0,4} анализ.{0,6} мочи/iu, 'Общий анализ мочи'],
  [/лабораторн.{0,5} исследован/iu, 'Лабораторные исследования'],
  [/рентгенограф/iu, 'Рентгенография'],
  [/компьютерн.{0,5} томограф/iu, 'Компьютерная томография'],
  [/магнитно.резонансн.{0,5} томограф/iu, 'Магнитно-резонансная томография'],
  [/ультразвуков.{0,5} исследован/iu, 'Ультразвуковое исследование'],
  [/электрокардиограф/iu, 'Электрокардиография'],
  [/эхокардиограф/iu, 'Эхокардиография'],
  [/эндоскоп/iu, 'Эндоскопия'],
  [/биопси/iu, 'Биопсия'],
  [/физикальн.{0,5} обследован/iu, 'Физикальное обследование'],
  [/осмотр/iu, 'Осмотр'],
  [/диспансерн.{0,5} наблюден/iu, 'Диспансерное наблюдение'],
  [/эффективност.{0,3} терапи/iu, 'Эффективность терапии'],
  [/побочн.{0,5} эффект|нежелательн.{0,5} реакци/iu, 'Нежелательные реакции'],
  [/осложнени/iu, 'Осложнения'],
  [/противопоказан/iu, 'Противопоказания'],
  [/антибактериальн.{0,5} терапи/iu, 'Антибактериальная терапия'],
  [/антикоагулянт/iu, 'Антикоагулянты'],
  [/антибиотик/iu, 'Антибиотики'],
  [/глюкокортикостероид/iu, 'Глюкокортикостероиды'],
  [/химиотерапи/iu, 'Химиотерапия'],
  [/лучев.{0,5} терапи/iu, 'Лучевая терапия'],
  [/хирургическ.{0,5} лечени/iu, 'Хирургическое лечение'],
  [/оперативн.{0,5} лечени/iu, 'Оперативное лечение'],
  [/наркоз|анестези/iu, 'Анестезия'],
  [/обезболивани/iu, 'Обезболивание'],
  [/физиотерапи/iu, 'Физиотерапия'],
  [/физическ.{0,5} активнос/iu, 'Физическая активность'],
  [/лечебн.{0,5} физкультур/iu, 'Лечебная физкультура'],
  [/вакцин/iu, 'Вакцинация'],
  [/питани|диет/iu, 'Питание'],
  [/личн.{0,5} гигиен/iu, 'Личная гигиена'],
  [/отказ.{0,5} от курени|курени/iu, 'Курение'],
  [/рецидив/iu, 'Рецидивы'],
  [/госпитализац/iu, 'Госпитализация'],
  [/групп.{0,5} риск/iu, 'Группы риска'],
  [/критери.{0,5} диагностик|диагностическ.{0,5} критери/iu, 'Диагностические критерии'],
  [/степен.{0,5} тяжест/iu, 'Степени тяжести'],
  [/клиническ.{0,5} форм/iu, 'Клинические формы'],
  [/морфологическ.{0,5} форм/iu, 'Морфологические формы'],
  [/стади[яиюей]/iu, 'Стадии заболевания'],
  [/локализац/iu, 'Локализация'],
  [/фенотип/iu, 'Фенотипы'],
  [/классификац/iu, 'Классификация'],
];

function captionCase(value: string) {
  return value.charAt(0).toLocaleUpperCase('ru') + value.slice(1);
}

function completeTopic(value: string) {
  return (
    value.length >= 5 &&
    value.length <= 76 &&
    value.split(/\s+/u).length <= 9 &&
    !/\d|…|\.\.\.|[#*<>«»]|^(?:не(?:\s|$)|всем|всех|взрослым|детям|пациент|больн|при |у |в |с |для |по |на |и |или |к |от |из |без )|\s(?:и|или|в|с|для|по|из|на|к|от|до|без|как|только|следующей|следующих|всех|через|каждые|более|менее|повторный|повторная|повторное|состоит)$/iu.test(
      value,
    ) &&
    !/(?:\s|^)(?:целесообразно|необходимо|следует|можно|учитывать|каждому|обязательно|решение|проводится|назначается|проводить|выполнять|назначать|назначить|рассматривать|рекомендуется|составляет|осуществляется|должны|должен|является|могут|может|имеет|применяется|приводит|включает|состоит|обратить|соблюдать|учитывает|рассмотреть)(?:\s|$)/iu.test(
      value,
    )
  );
}

// A complete explicit condition can occur in a leading subordinate clause or as
// the recommendation's patient-group qualifier. It is never inferred from a drug.
export function mapCondition(quote: string): string | undefined {
  const patterns = [
    /^\s*((?:При |В случае |Если )[^;.!?\n]{5,200}?)(?:,\s*)?(?=\s+(?:не\s+)?(?:рекоменд(?:уется|овано|ована|ованы|уются)|следует|необходимо|показан[оаы]?)(?=\s|[,.;]|$))/u,
    /(?:^|(?<=\s))((?:пациент(?:ам|кам|ов|ок)|детям|взрослым)\s+(?:с|при|в возрасте)\s+[^;.!?\n]{5,170}?)(?=\s+(?:не\s+)?(?:рекоменд(?:уется|овано)|выполнить|выполнять|применять|использовать|проводить|провести|назначать|назначить|рассмотреть|необходимо|следует|показан[оаы]?)(?=\s|[,.;]|$))/iu,
    /(?:^|(?<=\s))((?:при наличии|при отсутствии|при неэффективности|при невозможности|в случае)\s+[^;.!?\n]{5,170}?)(?:,\s*)?(?=\s+(?:не\s+)?(?:рекоменд(?:уется|овано)|выполнить|выполнять|применять|использовать|проводить|провести|назначать|назначить|рассмотреть|необходимо|следует|показан[оаы]?)(?=\s|[,.;]|$))/iu,
    /(?:^|(?<=\s))(у\s+пациентов\s+с\s+[^;.!?\n]{5,170}?)(?=\s*\[\d|[.!?]\s*$)/iu,
  ];
  for (const pattern of patterns) {
    const condition = quote.match(pattern)?.[1]?.trim().replace(/,$/u, '').trim();
    if (
      condition &&
      !/[()[\]#*]|…|\.\.\./u.test(condition) &&
      !/(?:возникает|включает|наблюдается|осуществляется|является|повышается|приводит|рекоменд|должен|должны|может|могут|выполнить|выполнять|проводить|проводится|необходимо|назначить|назначается)/iu.test(
        condition,
      ) &&
      !/(?:\s|,)(?:N|M|и|или|либо|с|при|в|на|по|пациентам|пациенток|всем|не|наличии|отсутствии|неэффективности|невозможности|развитии|случае|возрасте|фоне|условии|доказанной|вероятной|сопутствующей)$/iu.test(
        condition,
      ) &&
      !/не\s+(?:имеет|имеют|составляет|должен|должны|наблюдается|превышает|рекомендуется|проводится)(?:\s|$)/iu.test(
        condition,
      )
    )
      return condition;
  }
  return undefined;
}

// Preserve a second prerequisite placed after the treatment name in the same sentence.
export function additionalCondition(quote: string, condition: string) {
  const tail = quote.slice(quote.indexOf(condition) + condition.length).split(/[.!?;]/u)[0] ?? '';
  return tail
    .match(
      /\s((?:только\s+)?(?:при отсутствии|при неэффективности|при невозможности|при наличии|в случае)\s+[^.[\];!?]{4,180}?)(?=\s*(?:\[|$))/iu,
    )?.[1]
    ?.trim();
}

export function sourceMapCaption(stage: SchemeStage, sourceTitle: string, quote: string): string {
  const source = cleanSentence(quote).replace(/^Комментарии?[:.]\s*/iu, '');
  const leadingCondition = mapCondition(quote);
  const directive =
    leadingCondition && quote.startsWith(leadingCondition)
      ? quote.slice(leadingCondition.length).replace(/^[,\s]+/u, '')
      : source;
  const restricted =
    /^(?:не рекоменду|противопоказан|не показан|следует избегать|не следует)/iu.test(directive);
  const prefix = (topic: string) =>
    restricted && !/^(?:Противопоказания|Ограничения)/u.test(topic)
      ? `Ограничения · ${topic}`
      : topic;
  if (stage === 'classification') {
    const axes = [
      [/по степени тяжести|степени тяжести/iu, 'Степени тяжести'],
      [/по течению|характеру течения/iu, 'Варианты течения'],
      [/по локализации/iu, 'Локализация'],
      [/по распростран[её]нности/iu, 'Распространённость'],
      [/по этиологии|этиологическ/iu, 'Этиологические варианты'],
      [/по стадиям|стадии/iu, 'Стадии заболевания'],
      [/клиническ.{0,5} форм/iu, 'Клинические формы'],
      [/механизму возникновения/iu, 'Механизм возникновения'],
      [/объем.{0,3} циркулирующей крови/iu, 'Объём циркулирующей крови'],
      [/длительности/iu, 'Длительность'],
      [/подтип/iu, 'Подтипы'],
      [/выделяют.{0,30} форм|следующие формы|различают.{0,30} форм/iu, 'Формы заболевания'],
    ] as const;
    const axis = axes.find(([pattern]) => pattern.test(source));
    if (axis) return axis[1];
    if (/^(?:не применим[оа]|отсутствует|не разработана)[.!]?$/iu.test(source))
      return 'Классификация не предусмотрена';
    const heading = quote.split(/[:\n]/u)[0]?.trim() ?? '';
    if (
      completeTopic(heading) &&
      !/[,:;!?]/u.test(heading) &&
      !/выделя|различа|подразделя|классифицир|делится|делятся|представля/iu.test(heading)
    )
      return captionCase(heading.replace(/[.]$/u, ''));
    const named = namedTopics.find(([pattern]) => pattern.test(source));
    return named?.[1] ?? 'Классификационные признаки';
  }
  // A nominal action in the source yields a complete topic only when bounded by
  // punctuation or a grammatical qualifier. Don't truncate a missing boundary.
  for (const pattern of [actionTopic, interventionTopic, recommendedTopic]) {
    for (const match of source.matchAll(pattern)) {
      const tail = source.slice(match.index + match[0].length);
      const end = tail.search(topicBoundary);
      if (end < 0) continue;
      const subject = tail
        .slice(0, end)
        .trim()
        .replace(/\s[-–—](?:\s*[AА])?$/u, '')
        .trimEnd();
      const proposal = pattern === actionTopic ? `${match[0].trim()} ${subject}` : subject;
      if (!completeTopic(subject) || !completeTopic(proposal)) continue;
      if (/^[а-яё]+(?:ое|ее|ая|яя|ую|юю|ые|ие|ого|его)$/iu.test(subject)) continue;
      // Exclude dangling manner adverbs and purely generic short modifiers.
      if (
        /^(?:долгосрочно|своевременно|индивидуально|регулярно|тщательно|первично|повторно|активно|дополнительно|последующ|соответствующ|следующ|общих|наличие|отсутствие)/iu.test(
          subject,
        )
      )
        continue;
      return prefix(captionCase(proposal));
    }
  }
  // Prefer literal titles marked as a drug name in the source, not guessed from
  // a different paragraph's medication list. The marker is part of the official text.
  const drug = /#?([а-яёA-ZА-ЯЁa-z-]+(?:\s*\+\s*[а-яёA-ZА-ЯЁa-z-]+)*)\*\*/u.exec(source)?.[1];
  if (drug && drug.length >= 5 && stage === 'treatment') return prefix(`Препарат · ${drug}`);
  const named = namedTopics.find(([pattern]) => pattern.test(source));
  if (named) return prefix(named[1]);
  const heading = sourceTitle.replace(/^\d+(?:\.\d+)*\.?\s*/u, '').trim();
  if (
    /^(?:специфической реабилитации нет|медицинская реабилитация.{0,80}не разработана|реабилитация не предусмотрена)/iu.test(
      source,
    )
  )
    return 'Реабилитация не предусмотрена';
  if (stage === 'timing') return 'Сроки контроля';
  return prefix(heading);
}

function contextualHeading(quote: string, source: string): string | undefined {
  // Numbered subheading in the same section preceding the original quote. Do not
  // guess a new heading from neighboring instructions or table cells.
  const excerpt = quote.split('\n')[0]?.trim();
  if (!excerpt) return undefined;
  const offset = source.indexOf(excerpt);
  if (offset < 0) return undefined;
  const headings = source
    .slice(0, offset)
    .matchAll(/(?:^|\n)\s*\d+(?:\.\d+)+\.?\s+([^\n]{5,90})\s*(?=\n|$)/gu);
  let latest: string | undefined;
  for (const match of headings) {
    const title = match[1]?.trim().replace(/[:.]$/u, '') ?? '';
    if (completeTopic(title) && !/[!?.,]|\d/u.test(title)) latest = captionCase(title);
  }
  return latest;
}

function mapFields(
  stage: SchemeStage,
  section: string,
  text: string,
  quote: string,
  sourceSha256: string,
  source = '',
) {
  const manual = manualMapCaptions[sourceSha256]?.find(({ cue }) => text.includes(cue));
  const automatic = sourceMapCaption(stage, section, quote);
  const restriction = 'Ограничения · ';
  const base = automatic.startsWith(restriction) ? automatic.slice(restriction.length) : automatic;
  const topic =
    genericTopics.has(base) && (selectedTopic(quote) ?? contextualHeading(quote, source));
  const caption =
    manual?.label ?? (topic ? (base === automatic ? topic : restriction + topic) : automatic);
  const condition = mapCondition(quote);
  const additional = condition && additionalCondition(quote, condition);
  return {
    mapCaption: caption,
    ...(condition ? { mapCondition: condition } : {}),
    ...(additional ? { mapAdditionalCondition: additional } : {}),
  };
}

/** A compact extra sample of explicit conditional treatment passages, including later
 * source paragraphs beyond the legacy first-eight treatment lines. These remain citations,
 * not an inferred sequence or decision tree. Existing selections are never removed. */
function additionalConditionalPoints(
  sections: readonly KrSchemeSection[],
  sourceText: readonly string[],
  lines: readonly KrBriefTreatmentLine[],
  sourceSha256: string,
) {
  const normalized = (value: string) => cleanSentence(value).toLocaleLowerCase('ru');
  const known = new Set([
    ...sections.flatMap((section) =>
      (section.points ?? []).map((point) => normalized(point.quote)),
    ),
    ...lines.flatMap((line) => (line.mapQuote ? [normalized(line.mapQuote)] : [])),
  ]);
  // Select only clinical patient-care instructions. No laboratory handling or pathogen procedures.
  const isPatientCare = /(?:пациент|больн|детям|взрослым|беременн)/iu;
  const notCare =
    /культивирован|культур[аыуе] возбуд|штамм|инокуляц|генетическ.{0,8} модификац|пробирк|питательн.{0,8} сред|выращиван|аэрозол|посев|инфицирован.{0,12} животн/iu;
  const recommendation =
    /^(?:Рекомендуется|Не рекомендуется|Рекомендовано|Не рекомендовано|При |Если |В случае )/u;
  const result: NonNullable<KrSchemeSection['points']>[number][] = [];
  for (const source of sourceText) {
    const quote = source.trim();
    const key = normalized(quote);
    if (
      known.has(key) ||
      !isBriefText(key) ||
      quote.length < 45 ||
      quote.length > 1300 ||
      !/[.!?]$/u.test(quote) ||
      !recommendation.test(quote) ||
      !isPatientCare.test(quote) ||
      notCare.test(quote)
    )
      continue;
    const condition = mapCondition(quote);
    if (!condition) continue;
    const fields = mapFields(
      'treatment',
      'Лечение',
      cleanSentence(quote),
      quote,
      sourceSha256,
      sourceText.join('\n'),
    );
    if (fields.mapCaption === 'Лечение' || fields.mapCaption === 'Ограничения · Лечение') continue;
    result.push({ text: cleanSentence(quote), quote, ...fields });
    known.add(key);
    if (result.length >= 3) break;
  }
  return result;
}

const ABBREV_END_RE =
  /(?:(?:^|[\s(])(?:см|ср|п|пп|г|гг|гл|ст|рис|табл|др|пр|млн|тыс|руб|мин|сек|сут|нед|мес|кг|мг|мкг|мл|ед|разд|прил|т\.д|т\.п|т\.е|т\.к|т\.н)|(?:^|[\s(])[А-ЯЁA-Z])\.$/u;

function cleanSentence(s: string): string {
  return s
    .replace(/\u00ad/gu, '')
    .replace(/\[\s*\d+(?:\s*[,–-]\s*\d+)*\s*\]/gu, '')
    .replace(/(?:,\s*){2,}/gu, ', ')
    .replace(/\s+([.,;:])/gu, '$1')
    .replace(/\s+/gu, ' ')
    .trim()
    .replace(/;$/u, '.')
    .trim();
}

/** A fragment may still be useful in its source, but cannot stand alone on the brief. */
export function isBriefText(text: string): boolean {
  const value = text.trim();
  if (
    !/\p{L}/u.test(value) ||
    !/[\p{L}\d)]\p{P}*\s+[\p{L}\d(]/u.test(value) ||
    /(?:\.\.\.|[…,:]|(?:^|\s)(?:и|или|для|при|на|по|в|к|с|из|не))$/iu.test(value)
  )
    return false;
  let depth = 0;
  for (const c of value) {
    if (c === '(') depth++;
    if (c === ')' && --depth < 0) return false;
  }
  return depth === 0;
}

/**
 * Split text into complete sentences without breaking inside parentheses or after
 * Russian abbreviations/initials (e.g. «см.», «п.», «В.А.»).
 */
function segmentSentences(text: string): string[] {
  const out: string[] = [];
  let start = 0;
  let parenDepth = 0;
  let bracketDepth = 0;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '(') {
      parenDepth += 1;
    } else if (ch === ')' && parenDepth > 0) {
      parenDepth -= 1;
    } else if (ch === '[') bracketDepth += 1;
    else if (ch === ']' && bracketDepth > 0) bracketDepth -= 1;

    if (
      parenDepth === 0 &&
      bracketDepth === 0 &&
      (ch === '.' || ch === '!' || ch === '?') &&
      i + 2 < text.length &&
      text[i + 1] === ' ' &&
      /[А-ЯЁA-Z0-9«(]/u.test(text[i + 2] ?? '')
    ) {
      const tailSlice = text.slice(Math.max(start, i - 14), i + 1);
      if (
        ch === '.' &&
        (ABBREV_END_RE.test(tailSlice) || /(?:^|[:;])\s*\d{1,2}\.$/u.test(text.slice(start, i + 1)))
      )
        continue;
      const cleaned = cleanSentence(text.slice(start, i + 1));
      if (cleaned.length > 0) out.push(cleaned);
      start = i + 2;
    }
  }
  const tail = cleanSentence(text.slice(start));
  if (tail.length > 0) out.push(tail);
  return out;
}

function splitSentences(text: string, maxSentenceLen = 650): string[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(
      (line) => line.length >= 18 && !/^(?:комментари|приложени|таблиц|рис\.|рисунок)/iu.test(line),
    )
    .flatMap(segmentSentences)
    .filter((s) => s.length >= 20 && s.length <= maxSentenceLen && isBriefText(s));
}

/**
 * Keep only complete sentences — never chop a sentence mid-thought with `…`.
 */
function pickKeyBullets(text: string, maxItems: number, preferredPattern?: RegExp): string[] {
  const sentences = splitSentences(text);
  if (sentences.length === 0) return [];
  const prioritized = preferredPattern
    ? [
        ...sentences.filter((s) => preferredPattern.test(s)),
        ...sentences.filter((s) => !preferredPattern.test(s)),
      ]
    : sentences;
  const seen = new Set<string>();
  const out: string[] = [];
  for (const s of prioritized) {
    const key = s.toLowerCase().slice(0, 48);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(s);
    if (out.length >= maxItems) break;
  }
  return out;
}

/**
 * Reduce a long recommendation paragraph to its first 1–2 complete sentences without ever
 * truncating mid-sentence with an ellipsis.
 */
export function summarizeCompleteParagraph(para: string, softCap = 360): string {
  const clean = cleanSentence(para);
  if (clean.length <= softCap) return clean;
  if (/:\s*\d+[.)]\s/u.test(clean)) return clean;
  const sentences = segmentSentences(clean);
  if (!sentences[0] || sentences[0].length < 15 || !isBriefText(sentences[0])) return clean;
  const first = sentences[0] as string;
  if (
    sentences[1] &&
    isBriefText(sentences[1]) &&
    first.length + sentences[1].length + 1 <= softCap + 80
  ) {
    return `${first} ${sentences[1]}`;
  }
  return first;
}

interface EncodedKrData {
  readonly definition?: string;
  readonly epidemiology?: readonly string[];
  readonly course_variants?: readonly string[];
  readonly red_flags?: readonly string[];
  readonly diagnostics?: readonly string[];
  readonly treatment_lines?: readonly {
    readonly line?: string;
    readonly state?: string | null;
    readonly drugs?: readonly string[];
    readonly summary?: string;
    readonly uur?: 'A' | 'B' | 'C' | null;
    readonly udd?: number | null;
  }[];
  readonly non_drug?: readonly string[];
  readonly rehabilitation?: readonly string[];
  readonly key_drugs?: readonly string[];
}

function loadEncodedKrMap(): Map<string, EncodedKrData> {
  const out = new Map<string, EncodedKrData>();
  if (!existsSync(KR_ENCODED_JSONL)) return out;
  for (const line of readFileSync(KR_ENCODED_JSONL, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try {
      const rec = JSON.parse(line) as { kr_id?: string; data?: EncodedKrData };
      if (rec.kr_id && rec.data) out.set(rec.kr_id, rec.data);
    } catch {
      // skip
    }
  }
  return out;
}

function parseIcd10List(raw: unknown): string[] {
  const codes = new Set<string>();
  const pushStr = (s: string) => {
    for (const m of s.matchAll(/\b([A-Z]\d{2}(?:\.\d{1,2})?)\b/gu)) {
      if (m[1]) codes.add(m[1].toUpperCase());
    }
  };
  if (typeof raw === 'string') pushStr(raw);
  else if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item === 'string') pushStr(item);
      else if (item && typeof item === 'object') {
        const rec = item as Record<string, unknown>;
        if (typeof rec['MkbCode'] === 'string') pushStr(rec['MkbCode']);
        if (typeof rec['code'] === 'string') pushStr(rec['code']);
      }
    }
  }
  return [...codes];
}

function loadIcd10To11Map(): Map<string, string[]> {
  const map = new Map<string, string[]>();
  if (!existsSync(ICD10_TO_11_PATH)) return map;
  const raw = JSON.parse(readFileSync(ICD10_TO_11_PATH, 'utf8')) as {
    targets: readonly [string, string, string, number, string][];
    one: Record<string, number | [number, string]>;
    multiple: Record<string, (number | [number, string])[]>;
  };
  const codeOf = (entry: number | [number, string]): string | null =>
    typeof entry === 'number'
      ? (raw.targets[entry]?.[1] ?? null)
      : (raw.targets[entry[0]]?.[1] ?? null);
  for (const [k, v] of Object.entries(raw.one)) {
    const c = codeOf(v);
    if (c) map.set(k.toUpperCase(), [c]);
  }
  for (const [k, arr] of Object.entries(raw.multiple)) {
    const codes = [...new Set(arr.map(codeOf).filter((x): x is string => Boolean(x)))].slice(0, 2);
    if (codes.length > 0 && !map.has(k.toUpperCase())) map.set(k.toUpperCase(), codes);
  }
  return map;
}

const LEGIT_MIXED_OR_CAMEL =
  /^(?:ТлюбаяNлюбая|мкМоль|ФиброТест[А-Яа-яЁё]*|ФиброМакс[А-Яа-яЁё]*|ФиброМетр[А-Яа-яЁё]*|СтеатоТест[А-Яа-яЁё]*|АктиТест[А-Яа-яЁё]*|иброТест[А-Яа-яЁё]*|иброМакс[А-Яа-яЁё]*|иброМетр[А-Яа-яЁё]*|театоТест[А-Яа-яЁё]*|ктиТест[А-Яа-яЁё]*|МакДональд[А-Яа-яЁё]*|акДональд[А-Яа-яЁё]*|МакРобертс[А-Яа-яЁё]*|акРобертс[А-Яа-яЁё]*|МакКензи[А-Яа-яЁё]*|акКензи[А-Яа-яЁё]*|МакКьюн[А-Яа-яЁё]*|акКьюн[А-Яа-яЁё]*|ИнформМед|нформМед|МедКом|едКом|СпецЛит|пецЛит|ФортеПринт|ортеПринт|ФенАмин|енАмин|АланинаминоТрансфераза|анинаминоТрансфераза|АспартатаминоТрансфераза|партатаминоТрансфераза|ГаммаГлутамилТрансфераза|лутамилТрансфераза)$/u;

function detectSectionFlaws(
  sectionId: string,
  rawHtml: string,
  plainText: string,
): KrDocumentFlaw[] {
  const flaws: KrDocumentFlaw[] = [];
  if (/[\uFFFD]|Ð[\u0090-\u00BF]|Ñ[\u0080-\u008F]/u.test(plainText)) {
    flaws.push({
      kind: 'ocr_garbled',
      where: sectionId,
      note: 'Обнаружены битые символы кодировки (mojibake / replacement char)',
    });
  }
  // Mixed Latin homoglyphs inside Cyrillic words (classic Russian PDF OCR defect)
  const mixedMatches = (plainText.match(/[А-Яа-яЁё]{2,}[A-Za-z][А-Яа-яЁё]{2,}/gu) ?? []).filter(
    (w) => !LEGIT_MIXED_OR_CAMEL.test(w),
  );
  if (mixedMatches.length >= 4) {
    flaws.push({
      kind: 'ocr_garbled',
      where: sectionId,
      note: `Смешение латиницы и кириллицы в словах (${mixedMatches.length}x: ${mixedMatches.slice(0, 3).join(', ')})`,
    });
  }
  // Weird mid-word uppercase in Russian words (e.g. «выводЯтсЯ»), excluding known CamelCase brands/eponyms
  const weirdCaps = (plainText.match(/[а-яё]{2,}[А-ЯЁ][а-яё]{2,}/gu) ?? []).filter(
    (w) => !LEGIT_MIXED_OR_CAMEL.test(w),
  );
  if (weirdCaps.length >= 4) {
    flaws.push({
      kind: 'ocr_garbled',
      where: sectionId,
      note: `Сбой регистра внутри слов (${weirdCaps.length}x: ${weirdCaps.slice(0, 3).join(', ')})`,
    });
  }
  // Broken HTML table artifacts or unclosed tags leaking into text
  if (/<(?:td|tr|table)\b/iu.test(plainText)) {
    flaws.push({
      kind: 'broken_table',
      where: sectionId,
      note: 'Остатки HTML-разметки таблицы в тексте',
    });
  }
  if (
    /<table\b/iu.test(rawHtml) &&
    /<td>\s*<\/td>\s*<td>\s*<\/td>\s*<td>\s*<\/td>/iu.test(rawHtml)
  ) {
    const emptyRuns = rawHtml.match(/<td>\s*<\/td>\s*<td>\s*<\/td>\s*<td>\s*<\/td>/giu) ?? [];
    if (emptyRuns.length >= 5) {
      flaws.push({
        kind: 'broken_table',
        where: sectionId,
        note: `Таблица с множественными пустыми ячейками (${emptyRuns.length} фрагментов)`,
      });
    }
  }
  return flaws;
}

const UUR_UDD_RE =
  /Уровень\s+убедительности\s+рекомендаций\s*[–—:-]?\s*([ABCАВС])[^.\n]{0,80}?уровень\s+достоверности\s+доказательств\s*[–—:-]?\s*([1-5])/iu;

/** Remove a trailing evidence grade as one block, including any parentheses
 * that belong to the grade. Preserve qualifiers when prose follows the grade. */
export function treatmentSummary(para: string): string {
  const grade = UUR_UDD_RE.exec(para);
  if (!grade || !/^[\s).;]*$/u.test(para.slice(grade.index + grade[0].length))) {
    return cleanSentence(para);
  }
  return cleanSentence(para.slice(0, grade.index).replace(/[\s(–—-]+$/u, ''));
}

function normalizeUur(raw: string): string {
  const c = raw.toUpperCase();
  if (c === 'А') return 'A';
  if (c === 'В') return 'B';
  if (c === 'С') return 'C';
  return c;
}

function inferTreatmentLineKind(text: string): KrBriefTreatmentLine['line'] {
  const low = text.toLowerCase();
  if (/перв\w*\s+лин|препарат\w*\s+выбора|стартов\w*\s+терап|рекомендуется\s+всем/u.test(low)) {
    return '1st';
  }
  if (/втор\w*\s+лин|при\s+неэффективност|непереносимост/u.test(low)) return '2nd';
  if (/альтернатив|резерв/u.test(low)) return 'alt';
  if (/неотложн|экстрен|купирован|скор\w*\s+помощ/u.test(low)) return 'rescue';
  if (/профилактик|предотвращен/u.test(low)) return 'prophylaxis';
  if (/поддерживающ|длительн\w*\s+терап/u.test(low)) return 'maintenance';
  return 'other';
}

interface DrugVocabItem {
  readonly stem: string;
  readonly inn: string;
  readonly slug: string;
}

function loadDrugVocab(): DrugVocabItem[] {
  if (!existsSync(DRUG_CODEBOOK_PATH)) return [];
  const pack = JSON.parse(readFileSync(DRUG_CODEBOOK_PATH, 'utf8')) as CompiledDrugCodebookPack;
  const out: DrugVocabItem[] = [];
  const seen = new Set<string>();
  for (const drug of pack.drugs) {
    if (drug.inn.includes('+') || drug.inn.length < 6) continue;
    const low = drug.inn.toLowerCase().replaceAll('ё', 'е').trim();
    if (!/^[а-я]{6,28}$/u.test(low)) continue;
    // Strip common 1-2 char Russian noun endings to match inflected forms («рисперидона», «амоксициллином»)
    const stem = low.length >= 8 ? low.slice(0, -1) : low;
    if (seen.has(stem)) continue;
    seen.add(stem);
    out.push({ stem, inn: drug.inn, slug: drug.slug });
  }
  return out;
}

function loadExistingKrDrugs(): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>();
  if (!existsSync(KR_RELATIONS_DIR)) return map;
  for (const file of readdirSync(KR_RELATIONS_DIR)) {
    if (!file.endsWith('.json')) continue;
    try {
      const parsed = JSON.parse(readFileSync(join(KR_RELATIONS_DIR, file), 'utf8')) as {
        entities?: readonly {
          entityType?: string;
          canonicalName?: string;
          externalIds?: { officialClinicalId?: string };
          metadata?: { sourceDocumentId?: string };
        }[];
      };
      const entities = parsed.entities ?? [];
      const cond = entities.find((e) => e.entityType === 'condition');
      const krId =
        cond?.metadata?.sourceDocumentId ??
        (cond?.externalIds?.officialClinicalId
          ? `kr.rf.${cond.externalIds.officialClinicalId}`
          : null);
      if (!krId) continue;
      let set = map.get(krId);
      if (!set) {
        set = new Set();
        map.set(krId, set);
      }
      for (const ent of entities) {
        if (ent.entityType === 'medication' && ent.canonicalName) {
          set.add(ent.canonicalName.toLowerCase().replaceAll('ё', 'е').trim());
        }
      }
    } catch {
      // ignore
    }
  }
  return map;
}

function loadActiveKrIds(): Set<string> {
  const ids = new Set<string>();
  if (existsSync(LEDGER_PATH)) {
    const ledger = JSON.parse(readFileSync(LEDGER_PATH, 'utf8')) as {
      records?: readonly { officialId?: string; status?: string; applyStatus?: string }[];
    };
    for (const r of ledger.records ?? []) {
      if (r.officialId && r.status !== 'superseded' && r.applyStatus !== 'replaced') {
        ids.add(r.officialId);
      }
    }
  }
  if (ids.size === 0 && existsSync(RAW_KR_DIR)) {
    for (const f of readdirSync(RAW_KR_DIR)) {
      if (f.endsWith('.json')) ids.add(f.replace(/\.json$/u, ''));
    }
  }
  return ids;
}

function main(): void {
  const args = process.argv.slice(2);
  let outDir = 'data/build/kr-briefs';
  let publishPublic = false;
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--out' && args[i + 1]) outDir = args[++i] ?? outDir;
    if (args[i] === '--publish-public') publishPublic = true;
  }

  console.log(
    '[compile-kr-briefings] Loading ICD-10->11 map, drug vocabulary, existing КР links...',
  );
  const icd10To11 = loadIcd10To11Map();
  const drugVocab = loadDrugVocab();
  const drugByNormInn = new Map<string, DrugVocabItem>();
  for (const item of drugVocab) {
    drugByNormInn.set(item.inn.toLowerCase().replaceAll('ё', 'е').trim(), item);
  }
  const existingKrDrugs = loadExistingKrDrugs();
  const encodedKrMap = loadEncodedKrMap();
  const activeIds = loadActiveKrIds();
  const manifestPath = 'data/build/kr-algorithms/manifest.json';
  const algorithms: Record<
    string,
    { sourceSha256: string; figures: NonNullable<CompiledKrBriefing['algorithms']> }
  > = args.includes('--candidates') ? {} : JSON.parse(readFileSync(manifestPath, 'utf8'));
  console.log(
    `  Active КР IDs: ${activeIds.size}, drug stems: ${drugVocab.length}, encoded КР overlays: ${encodedKrMap.size}`,
  );

  // Also load therapy table drugs per КР
  const krTableDrugs = new Map<string, Set<string>>();
  if (existsSync(KR_TABLES_JSONL)) {
    for (const line of readFileSync(KR_TABLES_JSONL, 'utf8').split('\n')) {
      if (!line.trim()) continue;
      try {
        const t = JSON.parse(line) as { kr_id?: string; kind?: string; linked_inns?: string[] };
        if (!t.kr_id || !t.linked_inns?.length) continue;
        let set = krTableDrugs.get(t.kr_id);
        if (!set) {
          set = new Set();
          krTableDrugs.set(t.kr_id, set);
        }
        for (const inn of t.linked_inns) set.add(inn);
      } catch {
        // skip
      }
    }
  }

  const briefings: CompiledKrBriefing[] = [];
  const flawRecords: { krId: string; title: string; flaws: KrDocumentFlaw[] }[] = [];
  let discoveredCrossLinksTotal = 0;

  const sortedIds = [...activeIds].toSorted();
  for (const officialId of sortedIds) {
    const repairedPath = join(REPAIRED_KR_DIR, `${officialId}.json`);
    const jsonPath = existsSync(repairedPath)
      ? repairedPath
      : join(RAW_KR_DIR, `${officialId}.json`);
    if (!existsSync(jsonPath)) continue;
    let rawText: string;
    let raw: Record<string, unknown>;
    try {
      rawText = readFileSync(jsonPath, 'utf8');
      raw = JSON.parse(rawText) as Record<string, unknown>;
    } catch {
      continue;
    }
    const sourceSha256 = createHash('sha256').update(rawText, 'utf8').digest('hex');

    const krId = `kr.rf.${officialId}`;
    const title = String(raw['name'] ?? officialId).trim();
    const publishDate = String(raw['publish_date'] ?? raw['approved'] ?? '');
    const yearMatch = publishDate.match(/\b(20\d{2})\b/u);
    const year = yearMatch ? Number(yearMatch[1]) : null;
    const isAdult = Boolean(raw['adult']);
    const isChild = Boolean(raw['child']);
    const population: CompiledKrBriefing['population'] =
      isAdult && isChild ? 'both' : isChild ? 'child' : 'adult';

    const icd10 = parseIcd10List(raw['mkbs'] ?? raw['mkb']);
    const icd11Set = new Set<string>();
    for (const c10 of icd10) {
      const mapped = icd10To11.get(c10) ?? icd10To11.get(c10.split('.')[0] ?? c10);
      for (const c11 of mapped ?? []) icd11Set.add(c11);
    }

    const obj =
      (raw['obj'] as { sections?: { id?: string; title?: string; content?: string }[] }) ?? {};
    const sections = obj.sections ?? [];
    const secHtml = new Map<string, string>();
    const secText = new Map<string, string>();
    const allFlaws: KrDocumentFlaw[] = [];

    for (const s of sections) {
      const sid = s.id ?? '';
      if (!sid || sid === 'doc_whole') continue;
      const html = s.content ?? '';
      const plain = stripHtml(html);
      secHtml.set(sid, html);
      secText.set(sid, plain);
      if (plain.length > 40) {
        allFlaws.push(...detectSectionFlaws(sid, html, plain));
      }
    }

    const defText =
      (secText.get('doc_crat_info_1_1') ?? '').trim() ||
      (secText.get('doc_1') ?? '').trim() ||
      (secText.get('doc_terms') ?? '').trim();
    const epiText = secText.get('doc_crat_info_1_3') ?? '';
    const diagText = [
      secText.get('doc_diag_2'),
      secText.get('doc_diag_2_1'),
      secText.get('doc_diag_2_2'),
      secText.get('doc_diag_2_3'),
      secText.get('doc_diag_2_4'),
      secText.get('doc_diag_2_5'),
    ]
      .filter(Boolean)
      .join('\n');
    const treatText = secText.get('doc_3') ?? '';
    const rehabText = [secText.get('doc_4'), secText.get('doc_5')].filter(Boolean).join('\n');
    const orgText = secText.get('doc_6') ?? '';

    if (defText.length < 30) {
      allFlaws.push({
        kind: 'missing_section',
        where: 'doc_crat_info_1_1',
        note: 'Отсутствует или пуст раздел 1.1 Определение',
      });
    }
    if (treatText.length < 80) {
      allFlaws.push({
        kind: 'missing_section',
        where: 'doc_3',
        note: 'Отсутствует или слишком короткий раздел 3 Лечение',
      });
    }
    if (diagText.length < 80) {
      allFlaws.push({
        kind: 'missing_section',
        where: 'doc_diag_2',
        note: 'Отсутствует или слишком короткий раздел 2 Диагностика',
      });
    }

    const encoded = encodedKrMap.get(krId);
    const cleanNonEmpty = (arr: readonly string[] | undefined): string[] =>
      (arr ?? [])
        .map((x) => cleanSentence(String(x ?? '')))
        .filter((x) => x.length >= 6 && !x.includes('…') && isBriefText(x));

    // Build first-screen briefing fields (deterministic official sentences first; fill gaps from verified kr.jsonl)
    const defSentences = pickKeyBullets(defText, 2);
    const encodedDef =
      encoded?.definition && !encoded.definition.includes('…')
        ? cleanSentence(encoded.definition)
        : '';
    const definition =
      defSentences.join(' ') ||
      (encodedDef.length >= 20 && isBriefText(encodedDef) ? encodedDef : '') ||
      title;
    const detEpidemiology = pickKeyBullets(
      epiText,
      3,
      /распространен|заболеваемост|чаще|возраст|мужчин|женщин|дет|случаев|на\s+100\s*000|%/iu,
    );
    const epidemiology =
      detEpidemiology.length > 0
        ? detEpidemiology
        : cleanNonEmpty(encoded?.epidemiology).slice(0, 3);
    const schemeSections = buildSchemeSections(
      sections,
      readDraft(officialId, sourceSha256, args.includes('--candidates')),
    ).map((section) => ({
      ...section,
      ...(section.points && mapStages.has(section.stage)
        ? {
            points: section.points.map((point) => ({
              ...point,
              ...mapFields(
                section.stage,
                section.sourceTitle,
                point.text,
                point.quote,
                sourceSha256,
                secText.get(section.sectionId) ?? '',
              ),
            })),
          }
        : {}),
    }));
    const definitionPoints = schemeSections
      .filter((section) => section.stage === 'definition')
      .flatMap((section) => section.points?.map((point) => point.text) ?? []);
    const courseVariants = schemeSections
      .filter((section) => section.stage === 'classification')
      .flatMap((section) => section.points?.map((point) => point.text) ?? []);
    const detDiagnostics = pickKeyBullets(
      diagText,
      5,
      /рекомендуется|критери|анализ|кт|мрт|узи|экг|рентген|биопси|шкал|тест/iu,
    );
    const diagnostics =
      detDiagnostics.length > 0 ? detDiagnostics : cleanNonEmpty(encoded?.diagnostics).slice(0, 5);
    const detNonDrugAndUrgent = pickKeyBullets(
      `${treatText}\n${orgText}`,
      3,
      /госпитализац|хирургическ|оперативн|неотложн|экстрен|диет|немедикаментозн/iu,
    );
    const nonDrugAndUrgent =
      detNonDrugAndUrgent.length > 0
        ? detNonDrugAndUrgent
        : [...cleanNonEmpty(encoded?.red_flags), ...cleanNonEmpty(encoded?.non_drug)].slice(0, 4);
    const detRehabilitation = pickKeyBullets(
      rehabText,
      3,
      /реабилитац|диспансер|наблюден|профилактик|лфк/iu,
    );
    const rehabilitation =
      detRehabilitation.length > 0
        ? detRehabilitation
        : cleanNonEmpty(encoded?.rehabilitation).slice(0, 3);

    // Discover verified drug mentions & missing cross-links in section 3 (Лечение)
    const knownDrugs = existingKrDrugs.get(krId) ?? new Set<string>();
    const treatLow = treatText.toLowerCase().replaceAll('ё', 'е');
    const matchedInTreat: DrugVocabItem[] = [];
    const crossLinks: KrBriefCrossLink[] = [];
    if (treatLow.length > 40) {
      for (const item of drugVocab) {
        if (!treatLow.includes(item.stem)) continue;
        // Verify word boundary so short stems never match inside unrelated words
        const idx = treatLow.indexOf(item.stem);
        const before = idx > 0 ? (treatLow[idx - 1] ?? ' ') : ' ';
        if (/[а-яa-z]/u.test(before)) continue;
        matchedInTreat.push(item);
        const normInn = item.inn.toLowerCase().replaceAll('ё', 'е');
        if (!knownDrugs.has(normInn) && crossLinks.length < 20) {
          crossLinks.push({
            kind: 'drug',
            surface: item.stem,
            canonical: item.inn,
            targetId: `esklp.mnn.${item.slug}`,
            sectionId: 'doc_3',
          });
        }
      }
    }
    discoveredCrossLinksTotal += crossLinks.length;

    // Extract structured treatment lines from recommendation paragraphs in doc_3
    const treatmentLines: KrBriefTreatmentLine[] = [];
    const sourceTreatLines = stripHtml(
      (secHtml.get('doc_3') ?? '').replace(/<table\b[^>]*>[\s\S]*?<\/table>/giu, '\n'),
    )
      .split('\n')
      .filter((text) => text.trim());
    const rawTreatLines = treatText
      .split('\n')
      .map(cleanSentence)
      .filter((p) => p.length > 0);
    for (let i = 0; i < rawTreatLines.length; i += 1) {
      let para = rawTreatLines[i] ?? '';
      if (para.length < 35) continue;
      if (
        !/рекомендуется|рекомендован|назнача|терапи|препарат|лечени|хирургическ|оперативн|коррекц/iu.test(
          para,
        )
      ) {
        continue;
      }
      // If a recommendation paragraph introduces a bulleted list (ends with ':'), attach its items
      if (para.endsWith(':')) {
        const listParts: string[] = [];
        for (let j = i + 1; j < rawTreatLines.length; j += 1) {
          const next = rawTreatLines[j] ?? '';
          if (UUR_UDD_RE.test(next) || /^(?:комментари|3\.\d)/iu.test(next)) break;
          if (/^(?:[•\-–—*]|\d+[.)]|[а-яё])/u.test(next)) {
            listParts.push(next.replace(/^[•\-–—*]\s*/u, '').replace(/[;.]$/u, ''));
          } else {
            break;
          }
        }
        if (listParts.length > 0) {
          para = `${para} ${listParts.join('; ')}.`;
        } else {
          continue;
        }
      }
      const nextLine = rawTreatLines[i + 1] ?? '';
      const uurMatch =
        UUR_UDD_RE.exec(para) ??
        (nextLine.length < 180 && /^уровень\s+убедительности/iu.test(nextLine)
          ? UUR_UDD_RE.exec(nextLine)
          : null);
      const low = para.toLowerCase().replaceAll('ё', 'е');
      const drugsInPara = matchedInTreat
        .filter((d) => low.includes(d.stem))
        .map((d) => d.inn)
        .slice(0, 6);
      if (drugsInPara.length === 0 && !uurMatch) continue;
      const summary = treatmentSummary(para);
      if (summary.length < 25 || !isBriefText(summary)) continue;
      // Keep the complete source paragraph when a dose occurs, including its population and limits.
      const condensed = /\d\s*(?:мкг|мг|мл|МЕ|ЕД|г\/кг)/iu.test(summary)
        ? summary
        : summarizeCompleteParagraph(summary);
      if (!isBriefText(condensed)) continue;
      const sourceQuote = sourceTreatLines.find(
        (original) => cleanSentence(original) === rawTreatLines[i],
      );
      // A colon-led list in this legacy parser may have been clipped. Only expose
      // whole standalone source paragraphs in the map.
      const mapQuote =
        sourceQuote && !sourceQuote.trim().endsWith(':') && /[.!?]\s*$/u.test(sourceQuote)
          ? sourceQuote.trim()
          : undefined;
      treatmentLines.push({
        ...(mapQuote
          ? {
              mapQuote,
              ...mapFields('treatment', 'Лечение', condensed, mapQuote, sourceSha256, treatText),
            }
          : {}),
        line: inferTreatmentLineKind(condensed),
        drugs: drugsInPara,
        summary: condensed,
        uur: uurMatch?.[1] ? normalizeUur(uurMatch[1]) : null,
        udd: uurMatch?.[2] ? Number(uurMatch[2]) : null,
        sectionId: 'doc_3',
      });
      if (treatmentLines.length >= 8) break;
    }

    // Fill from verified encoded kr.jsonl treatment_lines when deterministic paragraph scan
    // missed them OR missed distinct drug-bearing therapy lines
    const VALID_LINE_KINDS = new Set<KrBriefTreatmentLine['line']>([
      '1st',
      '2nd',
      'alt',
      'rescue',
      'prophylaxis',
      'maintenance',
      'other',
    ]);
    if (encoded?.treatment_lines?.length) {
      const coveredDrugs = new Set(
        treatmentLines.flatMap((t) => t.drugs.map((d) => d.toLowerCase().replaceAll('ё', 'е'))),
      );
      const needAny = treatmentLines.length === 0;
      for (const row of encoded.treatment_lines) {
        if (treatmentLines.length >= 8) break;
        const summ = cleanSentence(row.summary ?? '');
        if (summ.length < 8 || summ.includes('…') || !isBriefText(summ)) continue;
        const drugs = (row.drugs ?? [])
          .map((d) => cleanSentence(d))
          .filter(Boolean)
          .slice(0, 6);
        const hasNewDrug = drugs.some(
          (d) => !coveredDrugs.has(d.toLowerCase().replaceAll('ё', 'е')),
        );
        if (!needAny && !hasNewDrug) continue;
        const kind = VALID_LINE_KINDS.has(row.line as KrBriefTreatmentLine['line'])
          ? (row.line as KrBriefTreatmentLine['line'])
          : inferTreatmentLineKind(summ);
        treatmentLines.push({
          line: kind,
          drugs,
          summary: summ,
          uur: row.uur ?? null,
          udd: typeof row.udd === 'number' && Number.isInteger(row.udd) ? row.udd : null,
          sectionId: 'doc_3',
        });
        for (const d of drugs) coveredDrugs.add(d.toLowerCase().replaceAll('ё', 'е'));
      }
    }

    // Fallback: if no paragraph or encoded lines matched, synthesize from linked therapy tables
    if (treatmentLines.length === 0) {
      const tableInns = [...(krTableDrugs.get(krId) ?? [])].slice(0, 8);
      if (tableInns.length > 0) {
        treatmentLines.push({
          line: 'other',
          drugs: tableInns,
          summary: `Препараты из терапевтических таблиц КР: ${tableInns.join(', ')}.`,
          sectionId: 'doc_3',
        });
      }
    }

    const mapExtras = additionalConditionalPoints(
      schemeSections,
      sourceTreatLines,
      treatmentLines,
      sourceSha256,
    );
    const treatmentSection = schemeSections.findIndex(
      (section) => section.stage === 'treatment' && section.sectionId === 'doc_3',
    );
    if (mapExtras.length && treatmentSection >= 0) {
      const section = schemeSections[treatmentSection];
      if (section)
        schemeSections[treatmentSection] = {
          ...section,
          points: [...(section.points ?? []), ...mapExtras],
        };
    }

    // Enrich crossLinks with verified drug INNs from treatmentLines & encoded key_drugs
    const existingCrossCanonical = new Set(
      crossLinks.map((c) => c.canonical.toLowerCase().replaceAll('ё', 'е')),
    );
    const candidateDrugNames = [
      ...treatmentLines.flatMap((l) => l.drugs),
      ...(encoded?.key_drugs ?? []),
    ];
    for (const rawName of candidateDrugNames) {
      if (crossLinks.length >= 24) break;
      const norm = cleanSentence(rawName).toLowerCase().replaceAll('ё', 'е');
      if (!norm || existingCrossCanonical.has(norm)) continue;
      const vocabHit =
        drugByNormInn.get(norm) ??
        drugVocab.find((v) => v.stem.length >= 6 && norm.startsWith(v.stem));
      if (!vocabHit) continue;
      const hitNorm = vocabHit.inn.toLowerCase().replaceAll('ё', 'е');
      if (existingCrossCanonical.has(hitNorm)) continue;
      existingCrossCanonical.add(hitNorm);
      crossLinks.push({
        kind: 'drug',
        surface: rawName,
        canonical: vocabHit.inn,
        targetId: `esklp.mnn.${vocabHit.slug}`,
        sectionId: 'doc_3',
      });
      discoveredCrossLinksTotal += 1;
    }

    const dedupedFlaws = allFlaws.slice(0, 12);
    const needsRepair = dedupedFlaws.some(
      (f) => f.kind === 'ocr_garbled' || f.kind === 'broken_table' || f.kind === 'missing_section',
    );
    if (needsRepair) {
      flawRecords.push({ krId, title, flaws: dedupedFlaws });
    }

    const original = algorithms[officialId];
    if (!args.includes('--candidates') && original?.sourceSha256 !== sourceSha256) {
      throw new Error(`Rebuild source figures for ${officialId}`);
    }
    briefings.push({
      ...(original?.figures.length ? { algorithms: original.figures } : {}),
      krId,
      officialId,
      sourceSha256,
      title,
      year,
      population,
      icd10,
      icd11: [...icd11Set],
      definition: definitionPoints.join(' ') || definition,
      schemeSections,
      etiology: pickKeyBullets(secText.get('doc_crat_info_1_2') ?? '', 3),
      followUpTiming: splitSentences(rehabText)
        .filter((sentence) =>
          /(?:через|каждые|в течение|не реже|раз в|ежегодно|ежемесячно)/iu.test(sentence),
        )
        .slice(0, 4),
      epidemiology,
      courseVariants,
      diagnostics,
      treatmentLines,
      nonDrugAndUrgent,
      rehabilitation,
      crossLinks,
      flaws: dedupedFlaws,
      needsRepair,
    });
  }

  const covered = new Set(
    briefings
      .filter((brief) => brief.schemeSections?.some((section) => section.points?.length))
      .map((brief) => brief.officialId),
  );
  const missing = [...activeIds].filter((id) => !covered.has(id));
  if (missing.length)
    throw new Error(
      `Missing source-linked briefs for ${missing.length} active recommendations: ${missing.join(', ')}`,
    );

  const pack: CompiledKrBriefingsPack = {
    schemaVersion: 1,
    builtAt: new Date().toISOString(),
    stats: {
      totalKr: briefings.length,
      withTreatmentLines: briefings.filter((b) => b.treatmentLines.length > 0).length,
      flaggedForRepair: flawRecords.length,
      discoveredCrossLinks: discoveredCrossLinksTotal,
    },
    briefings,
  };

  mkdirSync(outDir, { recursive: true });
  const jsonStr = JSON.stringify(pack);
  const jsonPath = join(outDir, 'kr-briefings.json');
  const gzPath = join(outDir, 'kr-briefings.json.gz');
  writeFileSync(jsonPath, jsonStr, 'utf8');
  const gzBuf = gzipSync(Buffer.from(jsonStr, 'utf8'), { level: 9 });
  writeFileSync(gzPath, gzBuf);

  writeFileSync(
    join(outDir, 'flaws.jsonl'),
    `${flawRecords.map((r) => JSON.stringify(r)).join('\n')}\n`,
    'utf8',
  );

  const report = {
    builtAt: pack.builtAt,
    stats: pack.stats,
    rejectedDraftQuotes,
    ocrGarbledKr: flawRecords.filter((r) => r.flaws.some((f) => f.kind === 'ocr_garbled')).length,
    brokenTableKr: flawRecords.filter((r) => r.flaws.some((f) => f.kind === 'broken_table')).length,
    missingSectionKr: flawRecords.filter((r) => r.flaws.some((f) => f.kind === 'missing_section'))
      .length,
    jsonBytes: statSync(jsonPath).size,
    gzBytes: gzBuf.byteLength,
  };
  writeFileSync(join(outDir, 'report.json'), JSON.stringify(report, null, 2), 'utf8');

  if (publishPublic) {
    mkdirSync('apps/app/public/content', { recursive: true });
    writeFileSync('apps/app/public/content/kr-briefings.json.gz', gzBuf);
    const directory = 'apps/app/public/content/kr-briefings';
    mkdirSync(directory, { recursive: true });
    for (const briefing of briefings) {
      if (!/^\d+(?:_\d+)?$/u.test(briefing.officialId))
        throw new Error('Invalid official КР identifier');
      writeFileSync(join(directory, `${briefing.officialId}.json`), JSON.stringify(briefing));
    }
  }

  console.log('[compile-kr-briefings] Done!');
  console.log(JSON.stringify(report, null, 2));
}

if (import.meta.main) main();
