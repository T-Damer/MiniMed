import { For, Show } from 'solid-js';
import { BriefLinkedText } from '@/features/medications/codebook/BriefLinkedText';
import { PediatricRegimenDetails } from '@/features/medications/codebook/PediatricRegimenDetails';
import { type GuideEntry, indicationsAtAge } from '@/features/medications/codebook/pediatric-guide';
import { pluralRu } from '@/i18n/labels';
import '@/features/medications/pediatric-guide.css';

export function PediatricDrugFacts(props: { entry: GuideEntry; age?: number | undefined }) {
  const indications = () => indicationsAtAge(props.entry, props.age);
  return (
    <div class="pediatric-guide" data-testid="pediatric-facts">
      <div class="pediatric-guide__caption">
        Stahl &amp; Grady · Детская психофармакология, т. 1 · США, 2018 · {props.entry.en}
      </div>
      <Show when={indications().length}>
        <div class="pediatric-guide__indication">
          <strong class="pediatric-guide__heading">Показания с возрастом в издании</strong>
          <For each={indications()}>
            {(i) => (
              <div class="pediatric-guide__row">
                <BriefLinkedText text={i.label} /> ·{' '}
                {i.max === undefined
                  ? 'от ' + i.min + (i.min === 1 ? ' года' : ' лет')
                  : i.min + '–' + i.max + ' ' + pluralRu(i.max, 'год', 'года', 'лет')}
              </div>
            )}
          </For>
        </div>
      </Show>
      <PediatricRegimenDetails entry={props.entry} age={props.age} />
      <Show when={props.age === undefined && props.entry.offLabelTopics}>
        {(text) => (
          <div class="pediatric-guide__indication">
            <strong class="pediatric-guide__heading">Вне инструкции · темы главы</strong>
            <BriefLinkedText text={text()} />
          </div>
        )}
      </Show>
      <div class="pediatric-guide__indication">
        <strong class="pediatric-guide__heading">Возможные нежелательные эффекты</strong>
        <BriefLinkedText text={props.entry.adverseEffects} />
      </div>
      <Show when={props.entry.monitoring}>
        {(text) => (
          <div class="pediatric-guide__indication">
            <strong class="pediatric-guide__heading">Примеры контроля из главы</strong>
            <BriefLinkedText text={text()} />
          </div>
        )}
      </Show>
    </div>
  );
}
