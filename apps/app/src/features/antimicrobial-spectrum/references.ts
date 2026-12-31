import type { HelpSource } from '@/components/HelpSources';
import { clinical } from '@/features/antimicrobial-spectrum/clinical';
import type { Profile } from '@/features/antimicrobial-spectrum/directory';
import { type Infection, infections } from '@/features/antimicrobial-spectrum/infections';
import { photographs } from '@/features/antimicrobial-spectrum/photographs';
import { sources } from '@/features/antimicrobial-spectrum/sources';
import { microbialTraits } from '@/features/antimicrobial-spectrum/traits';

const diagnosis: Partial<Record<Infection, string>> = {
  throat:
    'https://www.cochrane.org/evidence/CD010502_what-performance-rapid-tests-diagnosis-strep-throat-children',
  syphilis: 'https://www.cdc.gov/mmwr/volumes/73/rr/rr7301a1.htm',
  ebv: 'https://www.cdc.gov/epstein-barr/php/laboratories/',
  hbv: 'https://www.cdc.gov/hepatitis-b/hcp/diagnosis-testing/',
  chlamydia: 'https://www.cdc.gov/std/treatment-guidelines/chlamydia.htm',
  neonatal: 'https://www.cdc.gov/group-b-strep/testing/',
  pneumonia: 'https://pubmed.ncbi.nlm.nih.gov/23678060/',
  shigella: 'https://www.cdc.gov/shigella/hcp/clinical-overview/',
  difficile: 'https://www.cdc.gov/c-diff/hcp/diagnosis-testing/',
  rsv: 'https://www.cdc.gov/rsv/hcp/clinical-overview/diagnostic-testing.html',
  vzv: 'https://www.cdc.gov/chickenpox/php/laboratories/',
  covid: 'https://www.cdc.gov/covid/testing/',
  noro: 'https://www.cdc.gov/norovirus/php/laboratories/index.html',
  mycoplasma: 'https://www.cdc.gov/mycoplasma/php/laboratories/index.html',
  leptospirosis: 'https://www.cdc.gov/leptospirosis/hcp/clinical-overview/',
  vaginosis: 'https://www.cdc.gov/std/treatment-guidelines/BV.htm',
  tetanus: 'https://www.cdc.gov/tetanus/about/index.html',
  cystitis: 'https://www.aafp.org/afp/2022/0700/office-based-urinalysis',
  gastritis: 'https://pubmed.ncbi.nlm.nih.gov/29543326/',
  gonorrhea: 'https://www.cdc.gov/std/treatment-guidelines/gonorrhea-adults.htm',
  atypical: 'https://www.cdc.gov/cpneumoniae/php/laboratories/',
  external:
    'https://www.msdmanuals.com/professional/ear-nose-and-throat-disorders/external-ear-disorders/external-otitis-acute',
  device:
    'https://www.msdmanuals.com/professional/musculoskeletal-and-connective-tissue-disorders/infections-of-joints-and-bones/prosthetic-joint-infectious-arthritis',
  coli: 'https://www.cdc.gov/ecoli/hcp/guidance/index.html',
  flu: 'https://www.cdc.gov/flu/hcp/testing-methods/rapidclin.html',
  pertussis: 'https://www.cdc.gov/pertussis/php/laboratories/',
  hcv: 'https://www.cdc.gov/hepatitis-c/hcp/diagnosis-testing/',
  measles: 'https://www.cdc.gov/measles/php/laboratories/serology.html',
  lyme: 'https://wwwnc.cdc.gov/eid/article/22/7/15-1694_article',
  hav: 'https://www.cdc.gov/hepatitis-a/hcp/diagnosis-testing/index.html',
  legionella: 'https://www.cdc.gov/legionella/php/laboratories/index.html',
  tb: 'https://tbksp.who.int/en/node/2064',
  rota: 'https://www.cdc.gov/surv-manual/php/table-of-contents/chapter-13-rotavirus.html',
};
const additional: Partial<Record<Infection, [string, string]>> = {
  gonorrhea: ['Чувствительность анализа мазка и мочи', 'https://pubmed.ncbi.nlm.nih.gov/36973065/'],
  chlamydia: ['Чувствительность анализа мазка и мочи', 'https://pubmed.ncbi.nlm.nih.gov/36973065/'],
  rsv: ['Антигенные тесты у детей и взрослых', 'https://pubmed.ncbi.nlm.nih.gov/26354816/'],
  pneumonia: ['Капсула и пневмолизин', 'https://pubmed.ncbi.nlm.nih.gov/24664110/'],
  gastritis: ['Цитотоксин VacA', 'https://pubmed.ncbi.nlm.nih.gov/32536287/'],
  vaginosis: ['Вагинолизин', 'https://pubmed.ncbi.nlm.nih.gov/18390664/'],
  abscess: ['Эксфолиативные токсины', 'https://pubmed.ncbi.nlm.nih.gov/22069631/'],
  flu: ['Сроки передачи вируса гриппа', sources.fluTransmission],
};
function reference(title: string, url: string): HelpSource {
  const publisher = new URL(url).hostname.includes('msdmanuals') ? 'MSD Manuals' : undefined;
  return { title, publisher, url };
}
export function briefSources(name: string, profile: Profile): HelpSource[] {
  const references: HelpSource[] = [];
  for (const id of profile.diseases) {
    const title = infections[id].title;
    references.push(reference(title, sources[clinical[id].source]));
    const url = diagnosis[id];
    if (url) references.push(reference(`Диагностика · ${title}`, url));
    const extra = additional[id];
    if (extra) references.push(reference(...extra));
    if (id === 'rsv')
      references.push(
        reference(
          'Вакцинация против РСВ',
          'https://www.who.int/teams/immunization-vaccines-and-biologicals/diseases/respiratory-syncytial-virus-%28rsv%29',
        ),
      );
  }
  const ref = microbialTraits(name, profile)?.reference;
  if (ref) references.push(reference(profile.label, sources[ref]));
  if (profile.form !== 'virus')
    references.push(
      reference(
        'Факторы патогенности бактерий',
        'https://www.msdmanuals.com/professional/infectious-diseases/biology-of-infectious-disease/factors-facilitating-microbial-invasion',
      ),
    );
  references.push(
    reference('Меры предосторожности в стационаре', sources.isolation),
    {
      title: 'Календари профилактических прививок',
      publisher: 'Минздрав России · № 1122н',
      url: 'https://base.garant.ru/403258640/',
    },
    {
      title: 'Бесплатная иммунопрофилактика',
      publisher: 'Федеральный закон № 157-ФЗ · ст. 5',
      url: 'https://base.garant.ru/12113020/5633a92d35b966c2ba2f1e859e7bdd69/',
    },
  );
  const image = photographs[profile.photo];
  references.push(image);
  if ('license' in image) {
    references.push({
      title: 'Лицензия на снимок',
      publisher: 'Creative Commons · копия в WebP, размер уменьшен',
      url: image.license,
    });
  }
  return references.filter((ref, i) => references.findIndex((item) => item.url === ref.url) === i);
}
