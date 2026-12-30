import { anyAgeScope } from '@localmed/contracts';

export const SPECTRUM_TOOL = {
  id: 'minimed.app.antimicrobial-spectrum',
  title: 'Спектр антибиотиков',
  kindLabel: 'Антимикробная активность',
  description: 'Типичное воздействие на организмы',
  aliases: [
    'антимикробные препараты',
    'спектр действия антибиотиков',
    'антибиотики',
    'активность антибиотиков',
    'бактерии',
    'чувствительность бактерий',
  ],
  icon: 'pill',
  ageScope: anyAgeScope('В таблице нет разделения по возрасту.'),
  href: '#/notes/antimicrobial-spectrum',
} as const;
