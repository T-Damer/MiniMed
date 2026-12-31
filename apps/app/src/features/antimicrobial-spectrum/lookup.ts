import { directory, type Profile } from '@/features/antimicrobial-spectrum/directory';
import { type Infection, infections } from '@/features/antimicrobial-spectrum/infections';
import { SPECTRUM_TOOL } from '@/features/antimicrobial-spectrum/spectrum-tool';

export function normalize(value: string) {
  return value
    .toLowerCase()
    .replaceAll('ё', 'е')
    .replace(
      /(гепатит[а-я]*\s+)([авс])(?=$|[^а-я])/gu,
      (_, prefix: string, letter: string) =>
        prefix + (letter === 'а' ? 'a' : letter === 'в' ? 'b' : 'c'),
    )
    .replace(/[^a-zа-я0-9]+/gu, ' ')
    .trim();
}

const equivalents: Readonly<Record<string, string>> = {
  температура: 'лихорадка',
  температурой: 'лихорадка',
  жар: 'лихорадка',
  понос: 'диарея',
  дизурия: 'мочеиспускание',
  высыпания: 'сыпь',
  сыпью: 'сыпь',
  кашля: 'кашель',
  кашлем: 'кашель',
  кашляет: 'кашель',
  кашлять: 'кашель',
  конъюнктивитом: 'конъюнктивит',
  горле: 'горло',
  головы: 'головная',
  голова: 'головная',
  животе: 'живот',
  живота: 'живот',
  болит: 'боль',
  боли: 'боль',
  болят: 'боль',
  болью: 'боль',
  ухе: 'ухо',
  уха: 'ухо',
  ушах: 'ухо',
  лихорадит: 'лихорадка',
  мочеиспускании: 'мочеиспускание',
  кровью: 'кровь',
  крови: 'кровь',
  стуле: 'стул',
  пузырьковая: 'пузырьки',
  стулом: 'стул',
  рвотой: 'рвота',
  тошнотой: 'тошнота',
  болями: 'боль',
  позывы: 'позыв',
  мочеиспусканию: 'мочеиспускание',
  увеличенные: '',
  высокая: '',
  сильная: '',
  сильный: '',
  частое: 'частые',
  и: '',
  в: '',
  с: '',
  при: '',
  на: '',
  во: '',
  у: '',
  после: '',
};
function stem(word: string) {
  const value = equivalents[word] ?? word;
  return value.length > 4
    ? value.replace(/(?:ами|ями|ой|ый|ий|ая|ое|ые|ом|ах|ях|ы|и|а|у|е|я)$/u, '')
    : value;
}
const conditions = Object.entries(infections).map(([id, d]) => ({
  id: id as Infection,
  names: normalize(`${d.title} ${d.code}`).split(' '),
  signs: new Set(normalize(d.symptoms).split(' ').map(stem)),
}));
const index = Object.entries(directory).map(([name, profile]) => {
  const latin = normalize(name);
  const aliases = [latin, normalize(profile.label)];
  if (/^[a-z]+ [a-z]/u.test(latin)) aliases.push(latin[0] + latin.slice(latin.indexOf(' ')));
  return { name, profile, aliases: aliases.map((alias) => alias.split(' ')) };
});
export interface Hit {
  name: string;
  profile: Profile;
  disease: Infection;
  bySymptoms: boolean;
  named: boolean;
}
export function lookup(query: string, exact = false): Hit[] {
  const text = normalize(query);
  if (!text) return [];
  const words = text.split(' ');
  if (
    exact &&
    words.length === 1 &&
    [
      'вирус',
      'вирусы',
      'инфекция',
      'бактерии',
      'группа',
      'группы',
      'острый',
      'острая',
      'острое',
      'болезнь',
      'синдром',
      'без',
      'осложнений',
      'другие',
      'при',
      'для',
      'путей',
      'детей',
      'нижних',
      'органов',
      'обычный',
      'язва',
      'боль',
      'типа',
      'инфекции',
      'после',
      'первичный',
      'хронический',
    ].includes(text)
  )
    return [];
  const signs = [...new Set(words.map(stem).filter(Boolean))];
  const match = new Map<Infection, boolean>();
  for (const d of conditions) {
    const byName = words.every((w) => d.names.some((t) => (exact ? t === w : t.startsWith(w))));
    if (byName) match.set(d.id, false);
    else if (signs.length >= (exact ? 2 : 1) && signs.every((s) => d.signs.has(s)))
      match.set(d.id, true);
  }
  const hits: Hit[] = [];
  for (const { name, profile, aliases } of index) {
    const named = aliases.some((alias) =>
      words.every((w) => alias.some((t) => (exact ? t === w : t.startsWith(w)))),
    );
    const disease = named ? profile.diseases[0] : profile.diseases.find((id) => match.has(id));
    if (disease)
      hits.push({
        name,
        profile,
        named,
        disease,
        bySymptoms: !named && match.get(disease) === true,
      });
  }
  return hits;
}

export function infectionResults(query: string) {
  const text = normalize(query);
  if (text.length < 3) return [];
  if (text === 'вирусы' || text === 'бактерии') {
    const viral = text === 'вирусы';
    return [
      {
        ...SPECTRUM_TOOL,
        id: SPECTRUM_TOOL.id + (viral ? '.viruses' : '.bacteria'),
        scope: 'app' as const,
        group: '',
        transient: true as const,
        title: viral ? 'Вирусы' : 'Бактерии',
        icon: viral ? ('virus' as const) : ('bacterium' as const),
        description: 'Инфекции · справочник возбудителей',
        href: SPECTRUM_TOOL.href + (viral ? '?by=virus' : '?by=organism'),
      },
    ];
  }
  const seen = new Set<Infection>();
  const hits = lookup(query, true);
  return hits
    .flatMap((hit) => {
      if (!hit.named && seen.has(hit.disease)) return [];
      seen.add(hit.disease);
      const multiple =
        !hit.named &&
        hits.some((other) => other.name !== hit.name && other.disease === hit.disease);
      const { title, code } = infections[hit.disease];
      const params = multiple
        ? new URLSearchParams({ q: code })
        : new URLSearchParams({ item: hit.name, disease: hit.disease });
      return [
        {
          id: `minimed.infection.${hit.named ? hit.name : hit.disease}`,
          transient: true as const,
          scope: 'app' as const,
          group: '',
          icon: hit.profile.form === 'virus' ? ('virus' as const) : ('bacterium' as const),
          title: hit.named ? hit.name : title,
          description: [
            hit.bySymptoms ? 'Совпадение по симптомам' : 'Инфекции',
            multiple ? 'Возбудители' : hit.named ? title : hit.name,
            code,
          ].join(' · '),
          aliases: [query],
          href: `${SPECTRUM_TOOL.href}?${params.toString()}`,
          ageScope: SPECTRUM_TOOL.ageScope,
        },
      ];
    })
    .slice(0, 5);
}
