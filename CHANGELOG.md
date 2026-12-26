# Changelog

All notable changes are documented here. The project follows Semantic Versioning.

## [Unreleased]

## [0.6.190] - 2026-12-26

- Обновили заставку MiniMed на Android. Рисованный саквояж слегка поворачивается и открывается, а по граням рубинового креста проходит блик. Книга остаётся закрытой.
- На Android 12 и новее анимация проигрывается один раз за 0,85 секунды. На более ранних версиях Android виден первый кадр.

## [0.6.189] - 2026-12-25

- На Android 12 и новее при запуске MiniMed открывается саквояж с иконки приложения.
  Ручка слегка поворачивается, по коже и рубину скользит блик, а книга под саквояжем
  приоткрывается и закрывается. На более ранних версиях Android виден первый кадр.

## [0.6.188] - 2026-12-24

- На Android при уходе приложения с экрана приостанавливается отслеживание заряда батареи и
  режима энергосбережения. При возврате состояние обновляется.
- В «Моих опросниках» можно сразу сбросить поиск, показать все возрасты или создать первый
  опросник, если список пуст.
- В Signum виден ход поиска инструкции, получения и проверки кода назначений. Пока запрос
  выполняется, повторное нажатие недоступно.
- На экране входа в Signum появилась короткая анимация пульса. Обновлены приветствие и
  подпись действия «Добавить пациента».

## [0.6.187] - 2026-12-24

- Поиск быстрее открывает препараты по торговым названиям. Добавлены разговорные названия и
  отдельные карточки для «литички», литической смеси и смеси Попова.
- У мишени препарата можно посмотреть эффекты с учётом направления действия. Для мишеней
  без подтверждённой связи выделена отдельная группа.
- В модуле «Психология» появились четыре опросника и шкалы с заполнением по пунктам
  (HAM-A, PCL-5, BPRS-18 и SSS-8) и 11 инструментов для работы с готовыми оценками,
  включая MADRS, YMRS, BAI, MDQ и BARS. Обновите модуль в библиотеке.
- В кратких описаниях отфильтрованы незаконченные фразы. Сохранены переходы к оригиналу.
- При сворачивании и блокировке Android приостанавливает фоновую работу интерфейса.
  При нехватке памяти приложение освобождает восстанавливаемые данные.

## [0.6.186] - 2026-12-23

- Обновили иконки MiniMed и Сигнума на мрамор с золотыми жилками: саквояж на светлом Calacatta Oro (оптически по центру, без тени и обрезки в круге) и перо со змеёй на тёмном Verde Alpi. Для вкладок браузера добавили чистые векторные SVG без фона с авто-адаптацией под светлую и тёмную тему.
- В стандартных шапках приложения теперь спокойная фактура тёмного изумрудного мрамора с тонкими золотыми жилками; оформление самих страниц и карточек осталось прежним.
- На Android 12+ добавили плавную анимацию запуска — врачебный саквояж раскрывается как книга и бесшовно переходит в приложение без двойного переключения логотипа.
- Доработали интерфейс Сигнума: рубиновый акцент на кнопке «+» и срочных отметках, скелетоны и спиннеры вместо текстовых загрузок, исправленный порядок вложенных модальных окон, сохранение панели вкладок на «Трендах», кнопка диктовки вместо отправки в пустом поле чата, аккуратные кнопки действий в сообщениях, исправленная иконка прав куратора и «Добавить пациента» вместо «Создать пациента».

## [0.6.185] - 2026-12-14

- У MiniMed новая иконка — зелёный саквояж с книжными страницами и рубиновым крестом на светлой бумаге. Для тематических значков Android добавили одноцветный силуэт.
- У Сигнума теперь перо со змеёй на зелёной коже. Обновили значки приложения, ярлыки и экраны запуска.

## [0.6.184] - 2026-12-14

- В Сигнуме снова доступно демо без регистрации. Для создания аккаунта врача по-прежнему нужен код приглашения.
- На экране входа в Сигнум стали светлее фон и страницы. Убрали зерно под текстом, скруглили иконку и поправили ветки по краям.
- В веб-версиях MiniMed и Сигнума можно применить обновление с плашки. После обновления приложение один раз подтверждает установку.
- При первой загрузке словаря выбранная статья остаётся открытой, даже если поисковая выдача обновилась.

## [0.6.183] - 2026-12-14

- В словаре появились 32 новые статьи по психиатрии и определения для 20 уже известных терминов. Все 52 записи доступны через общий поиск.
- Добавлены 118 инструкций с сайтов производителей и 65 из реестров ЕАЭС. Обновлены поиск и связи с карточками препаратов.

## [0.6.182] - 2026-12-14

- У MiniMed и Сигнума новые иконки. На главной и при входе в Сигнум теперь виден дневник с печатью.
- В карточках препаратов «Комбинации» открываются отдельной кнопкой. Для противоэпилептических средств добавлены схемы мишеней и 40 сочетаний с антипсихотиками.
- В опросниках появилась форма для записи пяти оценок после интервью SCID-D. Перейти к ней можно из брифа по ПТСР.
- На iPhone исправлены тень истории поиска, фон под строкой состояния и отступ над формой входа. Кнопка добавления пациента теперь справа внизу.
- В Сигнуме доступны чат со сводками по пациентам, обучение для врача, инструменты и иллюстрированные материалы для пациентов. Регистрация врачей в пилоте по коду.

## [0.6.181] - 2026-12-12

- В «Препаратах» группы АТХ и поиск по полному коду открываются по локальному индексу. Больше не нужно ждать чтения всех карточек.
- При переходе с каталога на другой экран или сворачивании приложения чтение каталога приостанавливается. При возврате оно продолжается с того же места.
- Справа в нижней панели теперь Signum. Его можно открыть поверх текущего экрана и вернуться к нему.
- При переходе в поиск по лупе фон шапки сразу подстраивается под оформление поиска.

## [0.6.180] - 2026-12-12

- При открытии документа и брифа видны тонкая полоса загрузки в шапке и индикаторы на месте будущего текста. Крупная надпись больше не сдвигает содержимое.
- В карточке препарата детские дозировки, взаимодействия и другие сведения по психофармакологии теперь собраны в разделе «Дети». Справочник с фильтром по возрасту по-прежнему доступен с главной.

## [0.6.179] - 2026-12-12

- В разделе «Препараты» → «Наркология» теперь 61 график в 43 темах. Время указано в минутах, часах или сутках. Заливка показывает диапазон значений.
- Отдельно показаны фазы выведения и различия между группами. Для смесей подписан конкретный компонент. В карточках есть ссылки на источники.
- Для этанола показано снижение концентрации в крови, для тропикамида — результаты измерений после закапывания в глаза.

## [0.6.178] - 2026-12-12

- На экране обновления больше нет дублирующего уведомления и индикатора в навигации.
- В разделе «Препараты» появилась «Наркология» — 47 тем в 10 группах, поиск по названиям и кличкам, структуры, этапы помощи, учебные графики и карточки для повторения.
- В карточках препаратов и при сравнении можно посмотреть механизмы опасных сочетаний, симптомы и действия при совместном приёме.

## [0.6.177] - 2026-12-12

- Детская психофармакология в карточках 33 препаратов. Добавлены фильтр по возрасту, источники и отдельные взаимодействия. Для 32 препаратов приведены примеры дозирования. Для флуфеназина детская схема в справочнике отсутствует.
- На широких экранах поиск и выдача занимают две колонки. Автоматический «Разбор» выключается при упрощении запроса. Обновление предлагается только при появлении новых результатов.
- В Signum появились четыре педиатрических шаблона и выбор вариантов ОРВИ.
- Обновлены первый запуск, установка веб-приложения, нижняя панель и индикация загрузки документов и схем.

## [0.6.175] - 2026-12-11

- Карточки для заучивания препаратов: 42 в психиатрии, 20 в неврологии, 24 в кардиологии; переход к справочнику по точному МНН.
- Шкалы КР: PANSS, CDSS, Simpson–Angus, HAM-A, CGI-S и CGI-I, ссылки на инструменты и первоисточники.
- Справочник: сохранены исходные уточнения клинических эффектов, убраны неподтверждённые связи «рецептор — эффект».
- Android: сокращено удержание отложенных поисковых модулей и крупных справочных данных в памяти; геометрия поиска не меняется при подключении модулей.
- Мои файлы: голосовые записи WebM и MP4 с MIME `audio/*` относятся к «Аудио», а не к «Видео»; исправлено и для ранее сохранённых записей. В просмотрщике аудио — звуковая волна, перемотка и скорость воспроизведения.
- Главная: прямые переходы к таблице и карточкам препаратов; устойчивый индикатор догрузки текста в читалке.

## [0.6.174] - 2026-12-10

- Исправление опечаток: принятый исправленный запрос выполняет полноценный поиск, включая МНН, торговые наименования и группы АТХ; результаты больше не ограничиваются предварительной выдачей.
- Читалка: видимый прогресс загрузки текста, скелетон оставшихся разделов, приоритет текста перед ссылками и иллюстрациями, устранение зависания при нехватке свободного времени главного потока.
- Веб-приложение, PWA дневника и сайт: отключено масштабирование всей страницы двумя пальцами; масштабирование изображений внутри просмотрщика сохранено.

## [0.6.173] - 2026-12-10

- Нижняя панель: на странице настроек вместо мультитаскинга отображаются активные «Настройки»; отключение «Вкладок документов» скрывает кнопку мультитаскинга. Настройки доступны через «?» на главной поиска.
- Онбординг: запрос разрешения на уведомления и инструкции по его включению.
- Поиск по клиническим рекомендациям: блок лечения открывает схему нужного этапа напрямую, без перехода к чужому разделу документа.
- Справочник препаратов: скачанные модули повторно подключаются к каталогу, устраняя противоречащие друг другу состояния загрузки.
- Карточки для изучения препаратов доступны в «Все инструменты» и поиске.

## [0.6.172] - 2026-12-10

- Производительность (по логу `0.6.171` на Xiaomi 14): устранено массовое переоткрытие SQLite-воркеров (`6 512` `worker-open` и зависания поиска до 56–493 с) — добавлена фильтрация холодных модулей `DeferredModuleStore` по `documentIds`/`specialties`/`profileId` без запуска воркера, параллельная пакетная выборка до 4 крупных OPFS-модулей (`LEXICAL_LARGE_BATCH_PACKS = 4`, тёплые воркеры первыми), повышен лимит одновременных воркеров на устройствах ≥6–8 ГБ ОЗУ, запись кэша поиска перенесена в `requestIdleCallback`, а кэш инструкций препарата держит горячую копию в памяти.
- Препараты и брифы (`drug-codebook` пересобран): системное восстановление обрезанных фраз (`repairClippedCodebookText` по исходным `.md`-инструкциям) для эффектов, контроля, красных флагов, несовместимостей, форм и зон («Мельдоний», «Кломипрамин», «Амисульприд», «Тиопроперазин» и др.); исправлен детский возраст «Бромокриптина» (отрицательные диапазоны «не следует применять у детей от 0 до 7 лет» в дозировании теперь дают «С 7 л», а не «С 0 л»); исправлен рецепторный профиль «Бромокриптина» (D2 агонист), переведены на русский и раскрашены роли рецепторов (агонист — синий, антагонист/ингибитор/блокатор — красный); числовая сортировка и дедупликация доз (`50, 100, 200, 400, 500, 600 мг`, `100 мг == 0,1 г`); кнопка «Открыть инструкцию этого ТН» оставлена только для комбинированных препаратов; устранён горизонтальный overflow в модалках брифов на длинных названиях; перелинковка медицинских терминов, синдромов и сокращений (`BriefLinkedText`) внутри брифов и КР-схем.
- Навигация, история и модалки: кнопка мультитаскинга перенесена в нижнюю панель вместо «Настроек» и подсвечивается в ридерах; «Настройки» вынесены в правый верхний угол «Поиска» и находятся в поиске по запросу «Настройки»; плавный scroll-zoom элементов в истории поиска (CSS view-timeline); плавный возврат шторки `OverlayDialog` от точки отпускания без прыжка и повтора анимации открытия.
- Ридер, выделение, таблицы и словарь: новое модальное окно заметки к выделению (цитата с крупной кавычкой в цвете выделения, выбор цвета и удаление); исправлен перескок «заднего» курсора выделения в конец документа; исправлен парсинг/выделение в таблицах (включая «Рокону») и убрана ложная ссылка на обычное слово «Ваш» (сокращение «ВАШ» требует верхнего регистра); переработан словарь ридера (таймаут 6 с + `quick: true` против бесконечного поиска, локальный глоссарий сокращений вкл. английские `CMV`/`PEEP`/`QTc`, опечатки/окончания вроде «рицепрокных», контекстное слово для прилагательных, разбор словосочетаний по словам, прямое открытие полной карточки препарата из словаря).
- Поиск, АТХ, МКБ-10, КР-схемы и «Разбор»: схлопывание дублей препарата по МНН («Мельдоний»); показ и переход в группу АТХ по поиску класса («Бензодиазепин(ы)»); восстановление родительского контекста у зависимых рубрик МКБ-10 (`T42.4 Отравление: бензодиазепинами`); в КР-схемах — ссылки на английские/русские сокращения (`CMV`), сортировка нумерованных списков (`1, 2, 3`) и исправленная кнопка «К разделу рекомендации»; на цветке рецепторов клик по центру переключает лепестки на 1–2-словные клинические эффекты; в «Разборе» добавлена карточка `DrugClassSafetyCard` для запросов «класс препаратов + ограничение» с опечатками («Антибиотики беременность», можно/нельзя); в разделе «Препараты» добавлен постоянный кэш индекса (без перезагрузки при возврате из препарата) и видимые индикаторы загрузки в шапке и у счётчика.

## [0.6.171] - 2026-12-08

- Исправление зависания поиска при быстрых переключениях и из истории (по логу производительности `0.6.170` на Xiaomi 14): устранён deadlock пула крупных модулей в `deferred-module-store.ts` при параллельном чтении каталогов/поиске (`opening` + `pendingListings` дедупликация, `wakeAllBudgetWaiters`, защита `evict`), ускорен быстрый проход `quick: true` в `ScopedMedicalCore`/`create-medical-core`, разбита сортировка словаря `buildNameVocabularySliced` (убрана 591 мс блокировка), закрыт спан `search.core` в `finally`, а повтор из истории сбрасывает авто-«Разбор» и принудительно применяет запрос (`apply: true`).
- Очистка запроса в режиме «Разбор»: вынесена чистая логика `resolveScopeSwitchQuery`, чтобы переключение «Разбора» (включая автовыключение при пустом поле) никогда не возвращало удалённый запрос из `sectionState`.
- Поиск «Препарат + клиническая ситуация» (например, «Диазепам судорожный припадок»): добавлена карточка `DrugSituationCard` с прямым чтением связанных инструкций по ID (приоритет парентеральных форм при острых состояниях), дословными выдержками из раздела «Способ применения и дозы» с переходом к разделу и fallback-подмешиванием самого препарата в выдачу.
- Умный поиск по разделам КР (бриф/схемы): для аспектных запросов на верхних карточках КР отображается кликабельный блок вида «Шизофрения · Лечение» с ключевыми тезисами, препаратами и прямым переходом к соответствующему разделу (`kr-section:`) в ридере.
- История поиска и список загрузок: добавлены внешние и внутренние отступы вокруг левого скроллбара истории поиска (`scrollbar-gutter: stable`); в «Загрузках» убраны дублирующие кнопки удаления в пользу единой sticky-панели с количеством разделов, освобождаемым объёмом и кнопкой «Снять выбор».

## [0.6.170] - 2026-12-08

- Иконка приложения с внутренним светом (пакет v2, 43 ассета для Android adaptive/legacy, iOS и Web/PWA): добавлены направленный свет на зерне кожи, валике кармана, застёжке и глянцевом файле спереди без внешней окантовки и внешней тени.
- Плавные переходы и свайпы вкладок без моргания и прыжка UI: тёмная шапка и лист вкладки остаются непрозрачными с 0-го кадра, перетягивание двигает только внутренний контент (без щели сбоку), единое `animation-name` через CSS-переменные убрало повторный прыжок через 280 мс после завершения навигации, а «Лента» больше не мигает пустой сеткой при возврате.
- Клинический разбор, ранжинг и производительность: выровнена шапка «Детали разбора», компактный блок прогресса автоматически скрывается после завершения поиска (чипы аспекта, аудитории и профилей перенесены в «Детали разбора»), исправлен ранжинг по профилям (точные совпадения заголовков КР, включая взрослые и детские «Шизофрения», больше не вытесняются упоминаниями из других специальностей; добавлен автоподбор профилей по запросу), включён быстрый прогрессивный вывод результатов (`quick: true` + ранние заголовки/КР) в режиме «Разбор», а также устранены 548 мс блокировки главного потока в `QueryDocumentIndex.warmUpSliced` и `createTimeSlicer`.

## [0.6.169] - 2026-12-08

- Поиск по содержимому со смыслом и авто-«Разбор»: детерминированный разбор клинических аспектных запросов (`<аспект> + <тема> [+ <возраст>]` — симптомы, критерии диагноза, лечение, помощь, антибиотики, классификация, патогенез, расчёт), нормализация падежей и расшифровка аббревиатур (`БАР`, `СКФ`, `ОРВИ`, `ХОБЛ`, `ИБС`, `ГБ`, `СД` и др.), автоматическое включение «Разбора», приоритет детских КР при «у ребёнка» и прямое открытие калькулятора при «Расчёт СКФ».
- Исправление зависания поиска по КР и в «Разборе»: `analyzeQuery` и быстрый проход больше не блокируются за подключением установленных паков, добавлены 30-секундный watchdog воркера, гарантированное снятие индикаторов загрузки (`try/finally`), автоповтор при смене ядра и быстрый лексический откат по разделам.
- UI клинического разбора и история поиска: обновлён блок деталей разбора (без заглушки «ДЕТАЛИ / РАСПОЗНАНО 0 ПОЛЕЙ»), добавлен живой прогресс поиска (число источников, этап, время) и чипы аспекта/возраста/профиля специальностей; в истории теперь сохраняются запросы с 0 результатами, а скроллбар шторки перенесён влево.
- Скругление элементов через иерархию CSS-переменных: базовая переменная `--radius-control-base` (`999px`) и набор переменных для кнопок, шапок страниц и поиска (`--radius-button`, `--radius-header-back`, `--radius-header-more`, `--radius-header-search`, `--radius-search-pill`, `--radius-search-field` и др.).

## [0.6.168] - 2026-12-08

- Главная и стиль «Чистый (Apple)»: плавное затухание и замедление WebGL-шейдера при возврате на статичное изображение (без резкой подмены); в стиле «Чистый (Apple)» шейдер и тёмный ink-фон отключены на главной и в истории поиска.
- Жесты навигации и нижняя панель (iOS/Android): осторожный горизонтальный свайп между главными вкладками на iOS (44 px защитная зона от системного SwipeBack), GPU-растягивание индикатора нижней панели «восьмёркой» соразмерно свайпу, плавный вход корневых вкладок («Мои файлы», «Лента», «Настройки» и др.) без мигания, увеличенная зона нажатия (hit-slop) у нижней панели в iOS PWA и отключение нежелательного выделения текста на кнопках/UI-хроме.
- История поиска, настройки и загрузки: убран артефакт вертикальной тени при закрытии истории поиска; увеличены отступы правого шеврона в списке настроек; добавлена закрываемая карточка «Установите как приложение» вверху Настроек (с точкой-индикатором на вкладке Настроек) для iOS Safari вне PWA; восстановлена кнопка «Скачать всё» (с повтором неудавшихся) и разделены списки «Доступно для загрузки» и «Скачано на устройство» в «Загрузках».
- Поиск, КР и документы: кликабельный контрастный чип «Сначала: …» в разделах для смены профиля специальностей; раздельный вывод взрослых и детских КР в поиске с тегом «Дети»; в «Схемах» КР диагностические критерии («Критерии установления диагноза») и ссылки вида «в разделе 1.6» подставляются прямо в карточку, а переход к разделу надёжно скроллит после закрытия модалки; при SwipeBack между несколькими открытыми документами позади отображается предыдущий документ; единый тёмный скелетон загрузки DICOM/МРТ-вьюера и корректный переход свайпом на «Мои файлы» после открытия DICOM с главной.

## [0.6.167] - 2026-12-07

- Адаптивный WebGL-шейдер главного экрана: на производительных устройствах при нормальном заряде запускается 3-секундная вступительная анимация на главной «Поиск» с плавным переходом на статичное изображение (0 нагрузки в простое); в режиме энергосбережения, при заряде ≤20% или на слабых устройствах (≤3 ГБ ОЗУ / ≤2 ядра / Save-Data) и главная, и боковая история остаются на статичной картинке.
- Полноэкранный горизонтальный свайп между главными вкладками: слева — история поиска (открывается свайпом вправо по всему экрану «Поиск», а не только от кромки), далее — переключение между «Поиск» ↔ «Мои файлы» ↔ «Лента» ↔ «Настройки» со строгой блокировкой оси (без конфликта с вертикальным скроллом, каруселями и системным жестом «Назад»).

## [0.6.166] - 2026-12-07

- Шумоподавление **Fast-DPDFNet** (~2,8 МБ, INT8) для личной одноголосовой диктовки в заметках, дневнике и выделениях: опциональный переключатель **«Шумоподавление при диктовке»** в **Настройки → Функции ИИ → Расшифровка голосовых заметок** с однократной докачкой и удалением файла. На Android работает нативно через `sherpa-onnx` (`OfflineSpeechDenoiser`), в Web/PWA — через `onnxruntime-web`; запись и диаризация приёма с пациентом не изменяются.

## [0.6.165] - 2026-12-07

- Экспериментальный стиль интерфейса **«Чистый (Apple)»** в **Настройки → Внешний вид → Стиль интерфейса** (`Бумажный` | `Чистый (Apple)`): нейтральный светлый (`#F2F2F7` / `#FFFFFF`) и OLED-чёрный (`#000000` / `#1C1C1E`) дизайн без бумажной текстуры и тетрадных линий, с фирменным Apple-синим акцентом (`#0066D6` / `#0A84FF`), стеклянной нижней панелью и яркими системными цветами только для иконок разделов, специальностей и бейджей.
- Редизайн кнопок мультизадачности и плавающего окна: кнопки «Маленькое окно», «Вкладки» и диктофон объединены в единую сателлитную капсулу слева от нижней панели в одном материале с BottomNav, обновлены кнопки заголовка плавающего окна и карточки переключения вкладок.

## [0.6.164] - 2026-12-07

- WebGL-шейдер истории поиска: плавный двусторонний cross-fade между статичной картинкой и шейдером, отложенный запуск после начальных кадров свайпа без лагов, сниженная нагрузка на GPU (3 октавы FBM, DPR ≤ 0.5) и удаление неиспользуемого `search-ink.mp4`.
- Нижняя панель навигации: левые вспомогательные кнопки (маленькое окно, вкладки, диктофон) больше не сдвигают нижнюю панель от центра экрана.
- Профиль специальностей перенесён в меню «Разделы поиска», а над кнопкой выбора раздела отображаются мини-иконки активных специальностей — они не пропадают во время поиска и в открытых разделах.
- Открытый раздел каталога: оформленная шапка со счётчиком документов и индикатором активного профиля («Сначала: …»), а стрелочная пагинация заменена на плавный виртуализированный список (`LayoutVirtualizedGrid`).
- Главная страница: карточка «Калькуляторы» открывает модальное окно с ранжированными по профилю разделами и быстрым переходом во все калькуляторы; разделы главной и их модалок получили цветные иконки-плитки в стиле iOS/Apple.
- Модальные окна и «Схемы» КР: ускоренные и более плавные анимации открытия/закрытия на 120 Гц (без тяжёлого `mix-blend-mode` на Android), стильные аккордеоны в «Схемах» без повтора уже показанного текста и круглые галочки выбора по всему приложению.

## [0.6.163] - 2026-12-07

- WebGL-шейдер истории поиска: перевод на `highp` (где поддерживается) и `fp16`-безопасный хэш (исправлено отображение на мобильных GPU Adreno), вынос `<canvas>` в отдельный SolidJS-компонент `InkShaderCanvas` с корректным жизненным циклом и более выразительным движением.
- Нижняя панель: убран нативный браузерный бордер у кнопки «Маленькое окно», кнопка приведена к единому стилю с тёмной капсулой нижней навигации.
- Открытие разделов каталога: ошибка фонового доподключения локальных модулей больше не перекрывает доступный основной каталог и не «залипает» между разделами; реальные ошибки загрузки каталога выводятся по центру через `EmptyState` с иконкой и кнопкой «Повторить».

## [0.6.162] - 2026-12-07

- Профиль специальностей врача (мультивыбор) в онбординге (включая быстрый выбор при попытке пропустить обучение), в «Настройки → Врач и организация» и в быстрой строке на главной.
- Ранжирование результатов поиска, главной страницы, разделов калькуляторов и опросников с учётом выбранных специальностей (без скрытия остальных разделов).
- Упрощение главной: «Пациенты» и «Формы» объединены в один раздел «Пациенты и формы», у «Диктофона» и «ЭКГ по фото» один вход в «Запись и фото», убраны кликабельные суб-чипы на строках хаба, а внутри каждой модалки хаба добавлены звёздочки для закрепления нужных инструментов в быстрой строке.

## [0.6.161] - 2026-12-06

- Главная поиска: фон главного экрана теперь статичное изображение без нагрузки на GPU/видеодекодер в покое; плавный бесконечный WebGL-шейдер включается только при открытии истории поиска. Убрана серая полоса у верхнего края, исправлено пропадание шапки при открытии истории, поле ввода по умолчанию в две строки, кнопка «Разбор» справа у отправки, убран блок «Полезные функции».
- Поиск и разделы: обновлённая компактная строка ввода, стабильное переключение разделов и собственный виртуализатор списков, «Мои калькуляторы» сверху, «Заметки» первыми в «Моих файлах», поиск по препаратам в модалке лекарств, реальные превью КТ/МРТ, горизонтальные боковые кнопки у нижней панели.
- Читалка и производительность на телефоне: скрытие неактивной подложки читалки и отказ от фонового видеодекодирования (устранено проседание до 60 Гц на HyperOS и таймауты `DequeueBuffer`), ленивый мини-предпросмотр по тапу для всех встроенных ссылок в тексте КР и документов, встроенный Android Custom Tabs браузер для внешних ссылок, перенос «Схем» в сетку брифинга КР, GPU-зум изображений с закрытием в один тап, исправлено открытие установленных указателей препаратов и сохранение логов производительности.

## [0.6.160] - 2026-12-05

- Галочка выбора раздела совмещена с иконкой. Удаление доступно одной плавающей кнопкой после выделения скачанных разделов, с подтверждением. Общие препараты, нужные оставшимся разделам, сохраняются.
- Кнопка «Наверх» на всех экранах закреплена справа снизу над нижней панелью.

## [0.6.159] - 2026-12-05

- Прогресс загрузки виден над шестерёнкой и в строке «Загрузки и разделы». Кнопки «Наверх», вкладок и маленького окна располагаются слева от панели.
- Поиск сохраняет одну карточку при переходе от быстрого ответа к полному. Открытый поиск продолжает работу при подключении скачанных модулей.
- Выбранный раздел каталога готовится первым. Открытие препарата продолжается, пока в фоне скачиваются другие разделы.

## [0.6.157] - 2026-12-05

- В «Схемах» клинических рекомендаций условия из источника показаны отдельными ветками. Нажатие раскрывает цитату под выбранным действием.
- Подписи к узлам готовятся при сборке всего каталога КР. На телефоне соединители идут в отдельной колонке и сохраняют своё положение при раскрытии цитаты.

## [0.6.156] - 2026-12-05

- У каждой КР своя интерактивная схема оценки, выбора тактики и наблюдения. Нажатие на узел открывает условия и подробности. Оригинальные рисунки вынесены в отдельное раскрываемое приложение.
- Переключатели и номер рисунка помещаются в одну строку на телефоне. Заголовок активной вкладки показан один раз.

## [0.6.155] - 2026-12-05

- В «Схемах» каждой из 763 КР доступны краткие тезисы по клиническим этапам. Для каждого тезиса можно раскрыть цитату и перейти к соответствующему разделу рекомендации. Дозы и сроки приводятся по источнику.
- В разделе лечения открываются оригинальные алгоритмы из приложения Б для 753 КР. Изображения можно листать и увеличивать. Для всех КР доступна карта тактики по тезисам лечения.
- Карточка «Классификация» и одноимённая вкладка показывают одни и те же формы и группы с переходом к исходному разделу. Для талассемии выделены отдельные классификации.

## [0.6.154] - 2026-12-05

- Главная показывает разделы компактным списком. Во второй строке доступны инструменты, рядом с названием виден счётчик. Заметки остаются сверху.
- В 763 клинических рекомендациях кнопка «Схемы» открывает доступные этапы, выдержки и ссылки на источники. Для одной рекомендации загружается отдельный файл. Для двух рекомендаций добавлены краткие тезисы с цитатами.
- Словарь находит точные сокращения, в карточках препаратов доступны полные показания. Обновлены заголовок каталога, кнопки удаления и расположение вспомогательных кнопок нижней панели.
- Одно подтверждение загрузки действует на весь выбранный набор разделов.

## [0.6.153] - 2026-12-04

- **Search speed:** ship a checksum-bound, compressed name index compiled from the released discovery core (20,002 documents, 30,230 exact names and aliases, 37,876 weighted words). The first typo-corrected card reads the verified document directly, before attaching companion packs or running full-text/semantic ranking. Results cover terms, syndromes, diagnoses and medications; unavailable or mismatched indexes fall back to the normal offline search. Keep confirmed early cards, reject unconfirmed candidates, and restore correction when resubmitting a query.
- **Search home and history:** share one video surface with the history drawer, honor battery saver/low battery and hidden routes, freeze the underlying scroll, and keep the page, drawer, shadow and bottom dock aligned during interrupted or slow swipes. Scope gesture progress to the moving layers and keep the viewport clip stable; remove the false overflow cue on short result lists and fix rapid keyboard dismissal.
- **Interactive performance:** move comparison-index parsing into a worker, avoid building examples when recent comparisons exist, preserve file/settings content during entry, load the initial file list atomically, and centralize status-bar contrast across the search, reader and active routes. Remove the stray onboarding core progress line.
- **Settings and personal data:** separate notification settings, swipe to dismiss toast, correct personal note search, and improve the local backup save/restore path.
- **Android application ID:** Great Gesture uses gg.minimed.app. This is a separate installation from ru.minimed.app and org.med.web. Existing users should export their local notes/data backup and restore it in the new app before uninstalling an old package; data does not transfer automatically.


## [0.6.152] - 2026-12-03

- Search home: silent, compact ink video with a static fallback; history opens by reducing the live page into rounded corners over one continuous wallpaper with a moving shadow. The drawer shows recent queries and the version only, with an overflow fade and themed scrollbar; clear history remains available in Settings.
- Settings: app variant and repository links are compact pill tags, usable in both themes.
- Signum: opt-in intraday aggregate vitals, the clinician timeline and exports, and privacy-filtered widget snapshots and iOS Live Activities. HealthKit, Health Connect and the existing encrypted diary sync remain the data paths.
- Includes the search/reader responsiveness improvements prepared for local candidate 0.6.151.

## [0.6.151] - 2026-12-03

- **Search UI LoAF & forced-layout elimination (from 0.6.150 Xiaomi 14 trace):** Lower default lexical time-slice budget to 5 ms and time-slice title indexing/lookup, source-catalog construction, tool matching, and download-block preparation; coalesce `minimed:content-changed` refreshes in `SearchHome` behind the existing search debounce so background module installs no longer block typing; adopt CSS `field-sizing` on supported WebViews with coalesced fallback measurements, batch `SearchHomeHub` state updates, and reuse `ResizeObserver` measurements in `AppBottomTray`.
- **Reader open, scrollbars, image manifest & ICD-10/11 worker offloading (from 0.6.150 Xiaomi 14 trace):** Use native horizontal scrolling on touch devices and thin themed native outline scrollbars on Android instead of heavy `OverlayScrollbars` DOM wrapping during document open; defer link enrichment, `ReaderSectionPath` measurements, and secondary medication catalog hydration (`mfg-countries`, `substance-fallback`, `instruction-fallback`, `comparison-index`) past initial paint with time-sliced validation/indexing; offload 4.2 MB `reference-image-manifest` parsing (with transferable buffer & checksum enforcement) and `icd10-icd11-map` parsing/lookups to dedicated Web Workers.

## [0.6.150] - 2026-12-03

- **HyperOS 120 Hz compatibility (`MainActivity.java`):** Remove explicit `WindowManager.LayoutParams.preferredDisplayModeId` and `preferredRefreshRate` overrides in `MainActivity.applyPreferredRefreshRate()` (retaining Android 15+ `setFrameRatePowerSavingsBalanced(false)` and `REQUESTED_FRAME_RATE_CATEGORY_HIGH`) so Xiaomi HyperOS no longer locks `ru.minimed.app` to «Based on app settings» / 60 Hz; update `RefreshRateTest.java`.
- **Ack-paced Drug Codebook worker streaming:** Stream parsed `drug-codebook.json.gz` from `drug-codebook.worker.ts` to `drug-codebook-load.ts` in small metadata, dictionary (200-entry), and drug (50-record) batches with browser paint yields between acknowledgements, eliminating the 246 ms `Worker.onmessage` Long Animation Frame from Xiaomi 14 trace `0.6.149`.
- **Single note voice button, unified waveform bubbles & in-modal speech model install:** Keep a single microphone button in `NoteMarkdownEditor` (`VoiceRecordingButton` with `microphone` glyph when `onRecordAudio` is available; `DictationButton` only as fallback), render persisted audio attachments consistently as compact `AudioWaveformPlayer` bubbles with transcribe/view controls, and embed `<AsrModelCard>` directly inside the «Нужна модель расшифровки» dialog (and remove the Settings redirect from `NoteTranscriptPanel`) so users download the model in place and auto-transcribe on completion.

## [0.6.149] - 2026-12-03

- **Direct auto-saving note editor, inline title rename & MiniMed A4 note print:** Open editable Markdown and plain-text notes in `UserDocumentReader` directly in the editor (skipping the separate read-only text screen), replace manual «Сохранить черновик» / discard dialogs with silent 450 ms debounced auto-save (flushed on exit, print, and share), support inline title editing persisted across note-mirror refreshes, and restyle `buildNotePrintHtml` in MiniMed's editorial A4 typography with restrained heading sizes (`21px` document title, `17px / 15px / 13.5px / 13px` content headings), clean tables/blockquotes/code blocks, and page-break rules (keeping `templatePrint` chrome-free with 10 mm margins).
- **Note editor status bar contrast & clean bottom-tray download circle:** Give the fullscreen note editor surface (`html.note-editor-fullscreen` / `.note-editor--fullscreen`) precedence over `.page--hero` in `web-theme-color.ts` so light paper renders dark status bar icons in light theme (restoring hero contrast on close); restore the centered `2.2rem` circular bottom-tray download progress button and `1.25rem` ring without text labels, lifting the right wing cleanly above the nav bar when a crowded six-tab bar leaves too little side room.

## [0.6.148] - 2026-12-03

- **Non-debuggable Android Release APK & `ru.minimed.app` package ID:** Switch Android prereleases from `assembleDebug` (`android:debuggable="true"`) to signed R8-optimized `assembleRelease` (`MiniMed-0.6.148-android.apk`, hard-asserting `application-debuggable` is absent via `aapt`), and change the default Android `applicationId` from `org.med.web` to `ru.minimed.app` to avoid Xiaomi HyperOS 60 Hz throttling on debuggable / `org`/`web` packages.

## [0.6.147] - 2026-12-03

- **Search page anti-flicker rendering & sequential staggered reveal:** Exclude the search input (`.query-sheet`), sticky top tools, and pinned strip (`.search-tool-strip`) from `animatePageEnter` / `animatePageLeave` via `data-no-page-enter="true"`, remove the delayed rAF re-animation flash, stabilize `catalogView` / `intro` / `SearchHomeHub` ownership across reactive status updates, and reveal Quick Notes, Hub cards, Intro, and newly mounted search results sequentially on the compositor (`220 ms`, `32 ms` stagger, respecting reduced-motion / animation-off settings).
- **120 FPS main-thread freeze fixes from 0.6.146 Xiaomi 14 trace:** Add a 5 ms burst budget with timer-based paint yielding in `yield-task.ts`, shared per-generation `storage.catalog` caching in `worker-opfs-medical-store.ts`, and 4 ms time-sliced module processing in `browser-module-runtime.ts`; add 4 ms adaptive per-row time-budgeting to `packages/storage-sqlite`; offload `drug-codebook.json.gz` fetch, gunzip, and `JSON.parse` into a dedicated `drug-codebook.worker.ts` (with main-thread fallback); eliminate LoAF stalls in `ReaderSectionPath`, `PageHero` (hidden-view skip + shared rAF measurement), `reference-image-assets`, and `web-theme-color`.

## [0.6.146] - 2026-12-03

- **Header filter popover & clean Note Editor:** Open `Page.headerFilter` (`funnel`) as an anchored popover tooltip right below the button on every viewport (via `SheetPopover` `alwaysPopover`) instead of a bottom-sheet modal on phones; remove the visible «Сохранено» autosave status line above tags in the Note Editor.

## [0.6.145] - 2026-12-03

- **120 FPS performance, Systems/Managers architecture & batch downloads (ADR 0029):** Introduce layered `UI → Systems → Managers → Registry` runtime architecture; eliminate the `use-module-installer` timer storm (atomic batch queue admission, 4 Hz visible-only progress broadcasts, route-scoped subscriptions stopping timers on hidden keep-alive panes, stable keyed download rows/groups preventing per-tick DOM remounts); add bounded in-memory deduplicated cache for `module-facts-read`, coalesced `core-reload` at batch end / 120s quiet window, lazy version-cached `navigation.catalog`, lightweight Settings image status checks, cached theme colors, and cached reader heading geometry; disable per-frame offscreen GPU `backdrop-filter` blurs on `.platform-android` (bottom nav, sheet backdrop, masked top haze, floating controls), disconnect the `.app-main` `MutationObserver` outside route arrival, skip hidden keep-alive views in `sticky-surface.ts`, stop spurious bottom-nav reflows on reader chrome hide, and add `contain: layout style` to list rows and indication cards; prompt once per multi-module download batch with module count + total MB and automatically promote explicitly opened documents to the front of the download queue.
- **Unified sticky header search & funnel filters across section pages:** Replace body search inputs with a sticky `Page.headerSearch` field aligned 1:1 with header buttons (exact height, border, radius, raised shadow, muted placeholder, transparent non-hero header) and move section filters across Calculators, Assessments, Herbal, Medications, and Conditions into a unified `Page.headerFilter` funnel popover right beside search; add form search in `FormsHome`.
- **Direct Note Editor, Revision History, Conversations & My Notes hub:** Open existing notes and single-note collections directly in the fullscreen editor; add dedicated «Ваши заметки» (`#/notes/my`) and «Записи бесед» (`#/notes/conversations`) hub sections with patient subtitles and vault-deferred reassignment; replace dual Draft/Normal modes with continuous 450 ms autosave and 50-snapshot undoable Revision History; collapse editor actions (History, Bookmarks, Delete) into a single raised round `⋯` menu beside Search (`[🔍] [⋯]`) and redesign Tags into sleek inline pill chips.
- **Drug modals, Valdoxan ТН resolution, КР circular grid & Home UX:** Fix infinite loading on trade-name drugs like «Вальдоксан®» via direct codebook/comparison-index resolution to `esklp.mnn.агомелатин` and 12s retryable fallback; eliminate Показания/Противопоказания modal flicker, truncate long КР titles cleanly without horizontal overflow, and expand indication cards to full width without the low-contrast left checkmark column; add a circular quick-access icon grid to КР documents (`Диагнозы МКБ`, `Больничный`, `Лечение`, `Препараты`, etc.); polish Home concave hero corners, Quick Note 1:1:3 row linking «Ваши заметки», «Ваши источники» search section, fixed-height connecting search bar, and collision-aware bottom bar wings.

## [0.6.144] - 2026-12-03

- **Reader stability, Domperidone ТН & drug card UX:** Eliminate reader body blink/double-skeleton on document open (non-suspending codebook/briefing signals, local `<Suspense>` for ATC chips, canonical keying across pointer handovers, and synchronous first-slice mount); fix infinite loading on trade-name (ТН) medication cards like «Домперидон» by verifying МНН pack availability before redirecting and recovering cleanly on missing/failed instruction loads; collapse «Формы выпуска» strictly to ≤2 visual rows (`ResizeObserver` chip-row clamp) with `Ещё N` toggle; rebuild «Несовместимые комбинации» without `…` truncations into clickable ATC class chips (with full member lists) and clickable drug pills; open an in-place definition + ICD-10/11 tooltip popover (`ConditionTermPopover`) when tapping conditions like «Брадикардия неуточнённая» (`R00.1`) instead of jumping to an infinite Search spinner.
- **Shared Recent Drugs, Interactions preview & Comparison quick-start:** Persist shared recent drugs across all 4 drug tools (`Назначение`, `Сравнение`, `Взаимодействие`, `Дозы`), combining explicit picks with opened ЕСКЛП tabs and medication search queries; add a dashed placeholder preview card (`Варфарин + Ибупрофен`) to empty «Взаимодействие препаратов» that disappears on the first typed character; move «Быстрый старт» and recent drugs up into the central empty card of «Сравнение препаратов» directly under «Выбрать препарат».
- **Modals, News, Calculators, Recorder, Skin & MRI/CT Home entry:** Allow pull-down-to-dismiss from anywhere on modal sheets, including smooth scroll-to-top handoff through scrollable lists/buttons; replace the large yellow News connection-error banner above cached items with a compact `⚠️` icon popover on affected cards; fix full-row hover highlight on Calculators (`Хирургия и травма`); stop «Запись беседы» from prompting for biometric/PIN vault authorization on open or mid-recording (keeping silent non-auth vaults seamless); gate «Кожа по фото» on an explicit Step 1 model download card when the offline model is missing; add 1-tap built-in CT/MRI examples, «Открыть новый файл», and clickable «Моих файлах» links to the Home «Просмотр МРТ и КТ» sheet; restrict `PageSkeleton` reader auto-detection strictly to `.app-view--document-read`.

## [0.6.143] - 2026-12-03

- **Home hub modals, Calculators & Assessments polish:** Open list modal sheets for all grouped Home cards (`Календари и нормы`, `Препараты`, `Аналоговое`, `Пациенты`) with flicker-free exit; remove misplaced clock icon and «Фото ЭКГ» card from the Calculators list (keeping direct `#/calculators/ecg` routing); display live in-block download progress bars/badges during calculator module downloads; move «Мои опросники» / «+ Свой опросник» to the top of Assessments.
- **Note editor header, toolbar, insertable reminders & dark contrast:** Edit note title inline right in the note header (removing duplicate title in body); switch canvas/drawing button to `paint-brush`, differentiate audio-note (`waveform`) from voice dictation (`microphone`), and fix squished print circle (`32×32`); remove always-visible bottom reminder footer in favor of an insertable reminder chip & custom `[reminder: YYYY-MM-DD HH:MM | text]` Markdown syntax; fix empty «Напоминание» modal when creating new records; fix dark-burgundy note breadcrumbs on dark hero header (`--theme-kicker`).
- **Bottom bar error icon & dismissible stale download failures:** Replace truncated `[● Ошиб...]` pill in the bottom dock with a compact circular `!` icon (with numeric badge if >1); auto-prune stale/previous-version app-update failures on startup and add per-task «Скрыть» + 1-tap «Очистить ошибки» in the download queue modal.
- **Unified headers, skeletons & empty-state contrast:** Harmonize `NavBack` across all routes (`.ui-nav-back`), redesign `PageSkeleton` (`variant="page"`) to match `Page` header alignment and warm parchment surfaces without stark white blocks, add a proper `<Page>` loading header to Patient Diaries (`DiaryDashboard`), and raise `EmptyState` icon contrast (`8.3–13:1` light, `5.85:1` dark).

## [0.6.142] - 2026-12-03

- **КР briefings & Drug Codebook refresh (zero truncations, 763/763 КР, bidirectional therapy lines):** Eliminate all `5 815` ellipsis/soft-hyphen truncations across `kr-briefings.json` and `627` records in `kr.jsonl`, complete `763 / 763` active Minzdrav КР with structured treatment lines (`5 665` lines, `3 316` with УУР/УДД), render КР briefings as compact toggleable tabs above full text, and cross-link `1 228` drugs (`+45%`) to `7 653` КР references (`3 151` with explicit therapy lines).
- **Reader, TOC, sticky headings, skeletons & term popovers:** Add desktop TOC sidebar to reader `PageSkeleton` and replace non-reader floating mini-reader skeletons with clean page skeletons; extend left TOC to full viewport height; guarantee blur cleanup on TOC resize (`blur`/`pointercancel`/`mouseup`/`visibilitychange`/`Escape`); show sticky headings only after scrolling past the first heading; toggle outline vs filled pin icons on «Закрепить панель»; hide skeleton while onboarding is open; remove redundant `«…: выберите значение»` header, auto-expand single definitions, and fix the 4-line clamp/haze bug on multi-definition expansion.
- **Drug card, receptors, custom icons & pregnancy/lactation:** Fix solid-black receptor wheel & dark-mode ГЭБ contrast by importing `drug-pinned-facts.css` and replacing undefined `--theme-success`; fix glued receptor labels, add `Ki` `?` hint, clickable clinical terms (`ЭПС`, `ГЭБ`, `РАС`, etc.), expandable receptor rows, and a dedicated «По дозам» button on the first drug screen; add custom `receptor`, `ear`, `baby-bottle`, and `push-pin-fill` glyphs; place full-instruction download offer cleanly in the formula slot; enrich pregnancy/lactation modals with clinical essence and fix «Перейти к разделу» scroll race after dialog close.
- **Bottom bar, downloads modal, onboarding, settings, notes, home & CT/MRI stability:** Center bottom nav strictly on CSS Grid so wings never shift it left; remove the duplicate right-wing «Скачать базу» button; shorten active download pill to pie + `%`, redesign the overflowing «В очереди» icon, and open a live Download Queue modal on tap; make onboarding «Скачать выбранное» sticky; tone down scale bounce on text/tag inputs; animate only the right pane (staggered) in Settings; fix fullscreen new-record layout (`/notes/.../records/new?fullscreen=1`); add «Лист клинического разбора» empty paper card; eliminate Home modal close flicker and add direct Home feature cards (`Калькуляторы`, `Опросники`, `Препараты`, `Аналоговое`, `Формы`, `Календари и нормы`, `Просмотр МРТ/КТ`); fix CT/MRI first-open dev reload, synchronous slice hangs, and WebGL2 memory leaks.

## [0.6.141] - 2026-12-01

- **Hotfix Search screen crash (`ReferenceError` TDZ in `SearchHome`):** Move `sourceSections` memo declaration above `totalKnowledgeDocuments` in `SearchHome.tsx` so opening `#/search` never throws `Cannot access '<var>' before initialization` during initial reactive setup on iOS/web.

## [0.6.140] - 2026-12-01

- **Migration `012` compact `zstd` packs & transparent JS reader:** Add `localmed_ingest.compact_pack` (`medbase compact-pack` CLI) and `CompactTextReader` (`fzstd`) in `@localmed/storage-sqlite` with batch-safe multi-document hydration, deduplicated WebP/AVIF `media_assets`, non-clinical FTS5 filtering, dropped legacy `feature-hash` vectors, and embedded `document_briefings` keyed by `source_sha256` (measured `4.17×` size reduction on 50 real КР packs with `4.6 ms` p50 cold document open).
- **Streamlined Home hub & single base-download bar:** Replace the duplicate download buttons and Home tool wall with a single inline base-download bar inside the search box (leaving the query placeholder usable while downloading and hiding the duplicate bottom-tray button on Search), a wide 50/50 «+ Заметка | Надиктовать» split tile (also added to «Мои файлы»), a 2×2 hub (`База знаний` with total document count, `Пациенты и формы` sheet, `Инструментарий`, and `Лента и новости` with unread star badge), enriched «Что умеет MiniMed» cards, and a brighter, jitter-free «Все источники» dropdown.
- **Download sync fix, inline semantic model offer & Parakeet ASR:** Sync `DocumentPageHost` pointer/instruction downloads with the shared `ContentModuleRuntime` so opening a document during an active Search download shows live progress; surface `SemanticModelOffer` directly under Search when clinical analysis is enabled without the E5 model; add pinned NVIDIA Parakeet TDT 0.6B v3 INT8 (`sherpa-onnx`, `670.6 MB`) artifacts to the ASR catalog.

## [0.6.139] - 2026-12-01

- **iOS 26/27 standalone PWA top-haze clearance:** Add `1.5rem` (`--ios-pwa-top-haze`) extra `--safe-top` clearance strictly in iOS standalone PWAs so reader section breadcrumbs, headers, and hero controls sit cleanly below iOS 26/27's top progressive blur, and match `html`/`body` + `.app-shell__status-cap` to `--document-paper-fill` on document reader routes.
- **Compact pack storage schema (`012_compact_text_and_media.sql`) & КР briefings SHA-256 versioning:** Add backward-compatible migration `012` (`pack_compression_dictionaries`, `chunk_text_blocks`, `chunk_text_spans`, deduplicated WebP/AVIF `media_assets`, `document_media_refs`, and `document_briefings` keyed by `source_sha256`); record per-document `sourceSha256` on all 763 КР briefings, fix Cyrillic CamelCase false positives and empty `1.1` fallbacks in `compile-kr-briefings.ts` (`0` flagged flaws across 763 КР), and document measured WebP/AVIF savings (`955.7 MB` base64 → `111.7 MB` AVIF / `190.6 MB` WebP q85).

## [0.6.138] - 2026-12-01

- **Process-wide adaptive RAM budget across all devices (`<= 512 MiB` default):** Introduce a unified `MemoryBudget` (`apps/app/src/state/memory-budget.ts`) keeping total in-process RAM bounded on every platform (`512 MiB` standard, `288 MiB` iOS Home-Screen PWA / `<= 3 GB` devices, `192 MiB` minimal) while preserving unlimited disk storage in OPFS/IndexedDB.
- **Automatic Jetsam / OOM tier step-down & background reclamation:** Detect unclean foreground process kills (missing `pagehide` / `visibilitychange`) and automatically step down one memory tier per device; reclaim idle caches and workers on backgrounding, `minimed:memory-pressure`, and before loading the ~119 MiB e5 ONNX query model.
- **Idle worker hibernation & unified cache eviction:** Add transparent idle hibernation for `ModuleShelf` shard workers (`60 s / 20 s / 10 s`), apply bounded LRU caps (`4 / 2 / 1` concurrent workers) to large OPFS modules (`DeferredModuleStore`) on all devices, and register `kr-briefings`, `search-result-cache`, `ModuleShelf`, `DeferredModuleStore`, and `e5-query-embedder` as evictable memory consumers.

## [0.6.137] - 2026-12-01

- **iOS Home-Screen PWA Jetsam crash fix (SQLite-WASM worker memory):** Lower SQLite-WASM `INITIAL_MEMORY` from 64 MiB to 16 MiB (preserving `ALLOW_MEMORY_GROWTH=1`), skip background `warmModuleFiles()` on iOS standalone PWAs so shelf shards and large OPFS module workers open strictly on demand, and bound large OPFS module workers (`DeferredModuleStore`) to at most 2 simultaneously active workers with LRU eviction and 20 s idle shutdown.
- **iOS 26/27 standalone PWA top haze fix:** Match `html`/`body` `background-color` to `--page-hero-band` (`#47453f`) on hero/search routes in standalone mode and set light initial `theme-color` to `#47453f` so iOS 26/27 `SafariViewService`'s native top scroll-edge pocket blends seamlessly into the dark hero header with light status-bar icons instead of painting a beige `--folder-light` haze over it.

## [0.6.136] - 2026-12-01

- **iOS Home-Screen PWA stability, status bar, performance & icon:** Cap SQLite-WASM module shelf page cache to 48 MiB (64 KiB floor) and skip eager startup codebook preloading inside iOS standalone PWAs (`com.apple.webapp`) to avoid Jetsam crashes on 4 GB iPhones; eliminate iOS 26/27 status-bar scroll-edge gradient via opaque initial light/dark `theme-color` tags and full-height standalone `.app-shell__status-cap`; disable full-screen/fixed `backdrop-filter` blur passes on iOS and remove animated `backdrop-filter` from overlay transitions; regenerate all PWA and favicon assets from the detailed leather medical wallet native app icon.
- **Unified Drug First Screen & clinical readers:** Consolidate clinical drug overview, dosing, forms, analogues, and quick links into `DrugUnifiedScreen` with trade-name→INN pre-paint redirect, synchronous codebook/KR briefing peek to prevent reader flicker, and removal of forced synchronous layout loops in `ReaderSectionPath` and overlay modal-close double-back guards.
- **Navigation, Dynamic Island & Settings UX:** Redesign bottom navigation into a horizontal flanking `AppBottomTray` that preserves controls on search-header taps; save Dynamic Island recording stops silently to the selected patient via broadcast without foregrounding `MainActivity`; give destructive Settings actions explicit danger button styling and polish toast/card surfaces.
- **Medications UX, receptor flower, pediatric safety & voice dictation:** Add interactive receptor-flower center hub, expandable clinical management & dose-dependent effect tiers, medication table view with pediatric/off-label filters, clinical flashcards, voice dictation in notes, and full-bleed safe-area backgrounds.

## [0.6.134] - 2026-11-30

- **Signum Health Connect background read & closed-app E2EE delivery:** Declare and request `READ_HEALTH_DATA_IN_BACKGROUND` alongside the Android 14+ `VIEW_PERMISSION_USAGE` rationale alias, record honest background worker diagnostics instead of silently swallowing `SecurityException`, and aggregate + seal (`AES-256-GCM` with AAD + `ECDSA P-256` IEEE P1363) changed `PassiveDailySummary` days directly from Android `WorkManager` every 6 hours even when Signum is closed.
- **Resume sync & local wearable detection:** Pull cached and fresh Health Connect telemetry on app resume (`visibilitychange`, throttled to 15 min), surface missing background permission in «Браслет и шагомер», and detect locally installed wearable companion apps via `<queries>` (zero extra permissions) to offer a dismissible «Кажется, у вас есть носимый девайс» connection card.
- **Store-aware APK updates, PWA auto-refresh & compliance hardening:** Automatically keep in-app APK self-updates active for direct APKs while deferring store-installed builds (Google Play / RuStore) to their store, recheck Signum PWA updates on resume/online, add direct HTTPS Android APK download links (never `market://`) in Signum PWA settings, enable Android R8 release minification with explicit ProGuard keep rules, add iOS `PrivacyInfo.xcprivacy` + `ITSAppUsesNonExemptEncryption=false`, and publish a standalone `diary/privacy.html` policy linked inside Signum.
- **Drug-properties batch encoder fixes:** Normalize subcutaneous routes (`sc` → `subcutaneous`, fixing `sublingual` misclassifications), widen JSON schema string caps to eliminate mid-word truncation, expand the Pass 2 overdose/antidote budget, and add a deterministic post-cleaner with unit-conversion-aware verification.

## [0.6.133] - 2026-11-29

- **Signum wearables & passive telemetry (E2EE, Unix time):** Add opt-in encrypted daily summaries (`PassiveDailySummary`, `pd-<dayStartMs>`) for sleep duration/onset, daily and night steps (`00:00–05:00`), and nocturnal resting heart rate with explicit `wearableConnected` and `completeness` tracking (missing channels stay absent, never `0`; zero-knowledge server sees only ciphertext).
- **Personal baseline & anti-alert-fatigue analytics:** Add deterministic 10–28 day personal baseline calibration with midnight-safe circular sleep-onset math, 7-day sleep regularity score, neutral sustained-shift detection (`≥4` consecutive days) and engagement-gap tracking (`≥5` silent days), plus gentle non-diagnostic Signum companion note prompts.
- **Clinician dashboard & research export:** Add sleep, steps, and nocturnal heart-rate charts on the shared timeline with medications and scales, a daily sensor summary in the day view, «Сдвиг режима» list sorting, and de-identified cohort `.xlsx` telemetry and data-quality sheets (completeness, weekday missingness, shifts per patient-month, and shift-to-event lead times).
- **Android Health Connect, iOS HealthKit & Signum PWA cloudless import:** Add the `LocalMedHealthTelemetry` Capacitor plugin (Android Health Connect + 6-hour `WorkManager` background sync, iOS HealthKit bridge, graceful PWA fallback) and offline local file import for Gadgetbridge CSV/JSON and Signum JSON inside patient settings with a 7-day «Что именно видит врач» preview.

## [0.6.132] - 2026-11-27

- Show a thin progress line while the reader prepares tables, links, and illustrations. The text remains available while they load.
- Rotate the Android signing key. Export local data before uninstalling an earlier APK and installing this version.

## [0.6.131] - 2026-11-27

- **Signum:** Start with the patient's basic profile, then open the clinician chat. Dictate or type prescriptions, review the local draft on its own page, and send the plan after confirmation.
- **Patient diary:** Open in chat with today's checklist, calendar, recorded marks, and settings one tap away. Show clinician plan changes as chat messages.
- **Connected diaries:** Add encrypted clinician–patient text messages and clinician-requested photo and video transfers over a temporary WebRTC channel.
- **Clinician workspace:** Keep the chat in view by default, with separate routes for prescriptions and monitoring.

## [0.6.130] - 2026-11-24

- **Bottom bar & satellite controls:** Dock Clinical Tabs and the active conversation recording indicator into a shared `#app-bottom-left-controls` flex stack so they never overlap each other, lift together above crowded 5–6 tab bars (accounting for left/right camera cutouts), and drop to the screen edge when the bottom bar is hidden.
- **Landscape double-column layouts & camera cutout:** Remove outer shell side padding so paper backgrounds and dark hero bands extend edge-to-edge under the camera cutout while keeping content safely inset; polish landscape two-column layouts for Search, My Files, News, and Reader (status-bar clearance on both columns, wrapped News actions, unclipped folder menus, and fine-pointer-only chip scroll arrows).
- **Reader scroll FPS & main-screen motion:** Pause hidden kept-alive `WindowVirtualizer` grids (preserving height caches) and hidden `ScrollIndicator` instances while reading, throttle PDF reading-position measurement to 100 ms post-paint, coalesce root reader chrome scroll handling into `rAF`, and animate scroll transitions when switching main-screen sections or returning to top.
- **«Сравнение препаратов»:** Allow drug name and ATC search directly from the bundled comparison index even while modules are loading or uninstalled, show explicit loading status instead of premature «Ничего не найдено», and add a centered starter state with immediate «Выбрать препарат» browsing and 1-tap quick-start pairs.
- **Psychopharmacology schema, BBB, clickable receptor encyclopedia & menu tools:** Add blood–brain barrier (`ГЭБ` / `P-gp`) penetration data across all 42 psychotropic profiles (in the Receptor Flower petal, «Кинетика» tab, and comparison matrix), add a clickable receptor encyclopedia explaining CNS zones and blockade/activation mechanisms on any receptor tap, add «Взаимодействия…» alongside «Сравнить с…» in every drug card's «⋯» menu and pharmacology modal, and evaluate pharmacodynamic & CYP interactions directly from the drug JSON schema inside «Взаимодействие препаратов» and «Сравнение препаратов». Includes the «Схема» regimen flowchart tab (patient-group filters + live КР links), bipolar `Седация ↔ Активация` bar, 36+ receptor flower profiles, inline definition loading, deduplicated Allmed recipe sheets, medication search deduplication, and visual 2-column tab snapshots.
- **Android downloads & on-device model upgrades:** Fix Android `DownloadManager` identity encoding, retryable transient errors, streaming >64 MiB zstd/gzip OPFS staging, and batched bulk queue/cancel; upgrade native Android ASR to GigaAM v3 RNN-T with punctuation, add Whisper Large v3 Turbo (`q4`) in browser ASR, add Qwen 3.5 / Qwen 3 / Gemma 4 local LLM options, and upgrade OCR packs to `4.0.0_best`.

## [0.6.129] - 2026-11-23

- Eliminate duplicate full-table SQLite catalog scans across OPFS workers, slice 87k-document index/warm-up loops, pace worker alias replies, and remove forced synchronous layouts in `PageHero`, `soft-keyboard`, reader chrome/section path, search input, and perf-log collection.
- Accelerate RapidFuzz OSA/Levenshtein and batch `extractTop` with a 12 KB standalone C99→WASM kernel (137× faster on 30k medication names across Web, iPhone Safari, iOS, and Android, with automatic pure-TS fallback).
- Add multi-database native SQLite support (`core.db` + installed module databases) to `@localmed/storage-capacitor`, Android `LocalMedDatabasePlugin.java`, and iOS `LocalMedDatabasePlugin.swift`.
- Redesign opt-in Clinical Tabs as a bottom-left water-drop satellite button tracking all app tools/screens, unify the Patients header with the bottom-right floating `+` FAB, and deduplicate «Ваши данные» search matches with body-only accordion disclosure.
- Upgrade «Спросить ИИ» with 1-click free OpenRouter OAuth PKCE (`openrouter/free` + DeepSeek R1 / Qwen 3 / DeepSeek V3 / GPT-4o presets), zero-setup ChatGPT / Perplexity / DeepSeek / Yandex Alice handoff, guided OpenAI/Yandex setup, and structured active document/section context.

## [0.6.128] - 2026-11-23

- Give the landscape reader a full-height contents pane below the status bar and a right-side toolbar. Use side-by-side controls and content for Search, Files, and News.
- Slice first-search medication alias preparation and large worker responses. Keep the active query when changing sections, merge duplicate drug results, and avoid reloading a document when its menu closes.
- Add optional document tabs, notes on documents and highlights, and an explicit Ask AI action for selected text. Show source-linked pharmacology for supported medicines.
- Add an Android home-screen widget with shortcuts to Search, Medications, Calculators, and Notes.

## [0.6.127] - 2026-11-23

- Rank lexical matches in SQLite and fetch excerpts only for the combined top hits across installed packs.
- Share repeated medication catalog data, trim catalog records in storage workers, and reuse normalized keys for repeated package positions.
- Page ICD-11 browsing, cache early search answers in IndexedDB, open «Травник» directly from its pack, and refine inline term previews, image zoom controls, and A4 standalone table printing.
- Parse the bundled module catalog shell from compact raw JSON without runtime Zod evaluation on cold startup.
- Coalesce `ScrollIndicator` layout measurements off slice-mounting frames and avoid read-after-write layout thrashing during scrolling.
- Overlap companion SQLite initialization with projected ЕСКЛП substance reads and materialize registration lookups in the direct installed substance reader.
- Avoid forced layout probes in `PageHero` on unrelated root style changes, arm the ECG trace rest timer on fast (<500 ms) boots, defer cold WebView `AudioContext` creation off the first tap while warming up common UI cues, and track early user taps before silent web auto-updates.

## [0.6.126] - 2026-11-21

- Read medication registry metadata in small batches and release the catalog rows when leaving the page.
- Search the medication catalog in cancellable slices without keeping a second copy of product and package text in memory.

## [0.6.125] - 2026-11-21

- Read only the immediate ICD parent title in navigation catalogs. The reader still loads complete classifications.
- Qualify search with 774 clinical packs against a 350 MiB retained JavaScript heap budget. Report heap usage before and after collection.

## [0.6.124] - 2026-11-21

- List documents in pages of 40, show totals, and let readers jump to a page or return to it after opening a document.
- Open the database overview without scanning every pack. Use compact listings for the archive and conditions, bound worker catalog replies, and release full metadata once its consumer finishes.
- Keep the selected search section and submit button in one row on narrow screens.
- Add the in-app notification switch and icons in General settings. Show the total in My Files.

## [0.6.123] - 2026-11-20

- Show section progress in the section loader. Slice catalog preparation, reduce work during navigation, and time catalog reads and first frames in the performance log.
- Keep the News header visible behind sheets, show its scroll-to-top control sooner, and close zoomed image previews from the backdrop.
- Place the round recording control beside the navigation. Add system Stop actions and open the saved recording when a notification relaunches the app.
- Keep the search session available in floating windows, center their titles, correct the docking controls, and animate transitions to full screen with matching status-bar contrast.

## [0.6.122] - 2026-11-20

- Wrap clinical and reference prose at word boundaries. Keep punctuation with linked terms and percentage signs with their numbers.
- Restore missing spaces around inline formatting in reference articles and remove discretionary hyphens from displayed text and in-document find.

## [0.6.121] - 2026-11-20

- Temporarily hide suggested searches, clarification chips, and automatic calculator suggestions. Direct searches and explicitly selected tools remain available.
- Keep punctuation and opening brackets attached to the adjacent words in the reader, including when imported text put them on separate lines.
- Build the shared document-link index on demand and exclude background suspension from dropped-frame reports.

## [0.6.120] - 2026-11-20

- Return to the parent Settings screen when the back arrow is used from a restored subsection.
- Ask for Android notification permission when starting a recording on compatible devices. Manage notifications and the system recording indicator in Settings.
- Keep a compact in-app recording timer and reopen the active recording from the home button or Android notification.
- Open mini-windows in a wide layout with a vertical control rail, dock them at the screen edge, and move calculator details behind «?».
- Restore the dark band below the Android status bar, add space below the ECG header, and keep ICD-10 records out of the clinical recommendation catalog.
- Make catalog navigation faster, and write periodic performance logs when the interface is idle.

## [0.6.119] - 2026-11-19

- Read and write cached module facts in small pages to reduce stalls while mounting installed packs.
- Log the duration and page count of large module cache reads.
- Move the recording indicator to Android Live Updates or iPhone Dynamic Island when the system accepts it. Tapping the indicator reopens the recorder, and the in-app controls remain available when system presentation is unavailable.

## [0.6.118] - 2026-11-19

- Open only the SQLite discovery index at startup. Attach the installed library when the user needs a full offline search.
- Show verified installed clinical titles early and allow the reader to open their packs directly.
- Look up exact aliases through the SQLite index and keep full results in the versioned search cache.

## [0.6.117] - 2026-11-19

- Read installed-module cache records by file and defer Search catalog refreshes while the tab is hidden.
- Prepare section counts and validate installed packs in short tasks so input and rendering can continue during startup.
- Page Android SQLite alias replies to reduce peak bridge payloads.

## [0.6.116] - 2026-11-18

- Print clinical recommendations in an A4 layout based on the official PDFs, with the Герб, serif text, plain table rules, and numbered body pages.
- Preserve source list numbering, keep short table headings together, and omit empty sections from the printout.

## [0.6.115] - 2026-11-18

- Open Android search from the discovery base while installed packs attach in batches with visible progress.
- Open exact installed medication instructions directly and keep a bounded copy for repeat reads.
- Restore the last page and reading position after Android unloads the app, with settings for restoration and its notice.
- Fix template Back navigation and open selected device files directly in the reader.
- Keep certificate progress below the header, start a recording from «Беседа», and open incomplete questionnaires in their editor.
- Update «Нормы и расчёты» and show pack sizes, document counts, and download actions in its detail sheet.
- Print clinical recommendations with the Герб and source title-page fields. Fit tables across A4 pages and repeat their headings.

## [0.6.114] - 2026-11-18

- Keep the reader background continuous through the status bar and match Android icons to the visible surface.
- Preserve OCR table row boundaries and source coordinates.
- Show table-derived prescription rules as source quotes and exclude them from dose calculations.

## [0.6.113] - 2026-11-18

- Restore Android search and read large catalog projections in bounded pages.
- Route reader requests to the owning module once the document is found.
- Keep loading placeholders below the status bar. News covers the full screen while loading and scrolls inside the website frame.
- Link to the official Ministry registry from guideline search and to exact editions when an offline pack is unavailable.
- Flag missing numeric values in OCR and inventory table blocks that need review.

## [0.6.112] - 2026-11-18

- Read installed-module metadata in smaller steps to reduce pauses during startup.
- Keep early name matches visible as search finishes. Text matches show titles first, with excerpts and sources available on demand.
- Use cached module listings to avoid opening unrelated databases when looking up a document.

## [0.6.111] - 2026-11-16

- A search typed right after a start answers at once: the typed words are found as text first, with exact names
  and a trade name's substance card, and the full search follows.
- Later answers never reorder what is on screen. New results are added below under «Ещё найдено»; cards already
  shown, an unrolled fragment included, stay as they are.
- One round button in the middle of the bottom edge, above the bottom bar and the recording button: a spinner
  while more is being found, a down arrow when results lie below. The arrow leaves once you scroll.
- Scanned instructions are shown without chunks that hold no words, without a sentence printed twice in a row and
  without scrap headings («ИЛИ», «LLC»). The stored text is unchanged.
- A word selected just after a document opens keeps its selection and its lookup menu.
- Fewer freezes right after a start: document lists are prepared in short steps, and the installed sets are
  opened in the background from the moment search is ready.

## [0.6.110] - 2026-11-16

- Patient card: the name leads the dark header; six actions stand on top («Запись, осмотр», «Данные для справок»,
  «Назначить дневник», «Мониторинг», «Динамика», «Заполнить форму») and each opens its panel; «События» below is
  one log of everything, newest first.
- A conversation recording and its text are one block in «События»: tap it to listen. The notice «Автоматическая
  расшифровка аудиозаписи…» and the repeated title line are gone.
- The patient card no longer freezes for seconds with the drug sets installed.
- Start is faster with the drug sets installed: the large sets are opened when first needed, or in the background
  after the start, not before search is ready.
- A drug card never shows a sheet of amendments («Изменение № …») as the substance's instruction while a whole
  instruction is installed; a text of its own is preferred to a scan.
- Reading: tables in a document no longer re-measure themselves while the page changes, and the reader tracks the
  current section ten times a second instead of every frame.
- The performance log records how far the page scrolled, the slow frames and the page size of each sample.

## [0.6.109] - 2026-11-16

- Search keeps the names it finds at once as the answer: the send button no longer spins while the text of the
  sources is still being searched, and «Найдено в тексте» shows its own placeholder under the names.
- In «Найдено в тексте» the names appear first; the found fragments join them afterwards, one card at a time.
- A search by meaning shows its own placeholder («По смыслу») under the results instead of the spinner in the field.
- The first search after a start no longer loads the drug directory (2.4 MB): it is prepared while the screen is idle.
- New questionnaires in «Тесты» → «Психиатрия» → «Сексуальная функция»: the Arizona Sexual Experience Scale (ASEX),
  «Сексуальная формула мужская» (СФМ) and «Сексуальная формула женская» (СФЖ) by G. S. Vasilchenko. The Russian text
  of ASEX is MiniMed's translation of the original form; СФМ and СФЖ keep their half-point answers.

## [0.6.108] - 2026-11-16

- A drug card opens faster with the drug sets installed: it no longer loads every set's full product data, and its
  text shows before the links between documents are ready.
- Search answers from text first. The search by meaning runs afterwards, in the background, only for a query of two
  or more words that no result's name carries; a drug typed by its name never waits for it.
- The first search after a start no longer pauses to prepare the list of drug-name misspellings.
- The performance log records the kind and size of an opened document and the length of a query (no names, no words).

## [0.6.107] - 2026-11-16

- Search shows something at once: documents whose names carry the query appear the moment a search starts, and the
  full results replace them when the search over every source answers.
- Results come in two parts: what the query names first, then «Найдено в тексте» (six shown, the rest behind
  «Показать ещё»).
- A dialog opened from a menu (for example «Что умеет MiniMed» from «Справка») closes on the first Escape or «Назад».
- Fewer freezes with the drug sets installed: the lists of names the search prepares are sorted in short steps and
  not again when nothing changed.

## [0.6.106] - 2026-11-15

- Search: one card per condition. Sources with the same name (a clinical recommendation, a reference article, an
  МКБ-10 card) are one result led by the recommendation; the other sources are listed under its title and each opens
  its own document.
- Recommendations of one name for different ages stay separate and say whom they are for («Мигрень»: «взрослые» and
  «дети»).
- When the definition above the results names the same thing as the first result, that result lists its sources
  without repeating the text.

## [0.6.105] - 2026-11-15

- Faster start with many document sets installed: the sets are no longer opened at start (a phone log showed 18–20 s
  there after a cold start); they open when first used or in the background afterwards, and their health and document
  lists are kept between starts.
- After a set is installed, the search index is rebuilt without re-reading every installed set and the main database's
  lists; reading a document asks only the set that holds it.
- Search: a clinical recommendation comes first among documents named exactly as the query («Мигрень», «Острый
  панкреатит»).
- «Найти в словаре» first answers from the document being read: its own «Список сокращений» and «Термины и
  определения», shown as «В этом документе».

## [0.6.104] - 2026-11-15

- Faster start with many document sets installed: the sets are opened several at a time and alongside the main
  database instead of one after another afterwards (a phone log showed 19 of 25 start-up seconds spent there).
- Search with many document sets installed freezes less: a search started right after the app opens no longer rebuilds
  its indexes in one piece, the dose and drug-name tables it pulls in are prepared once and without a full re-check,
  and the title index is built in short steps.
- Dictation on Android: the speech model is loaded when a recording starts instead of during the first words, a
  recorded file no longer loads a second copy of the model, and the model leaves memory after five minutes without
  speech.
- The ECG, skin and search models leave memory when unused; search by meaning and browser dictation load their runtime
  from the app's own files (offline).
- Performance log: each search records how long the core, the meaning model and the text search took (never the words).

## [0.6.103] - 2026-11-15

- Fewer freezes right after the app opens: the search index is prepared in short steps that let taps and scrolling
  through, and the search screen no longer builds a second copy of the document-name matcher. In a local run on a
  slowed-down CPU the longest freeze after the search box appears went from about 1.0 s to about 0.45 s.

## [0.6.102] - 2026-11-15

- A lighter start: the module catalog is read about twice as fast at its first use, the search screen builds its name
  matcher and its «what is left to download» list when the phone is idle instead of all at once, and it no longer loads
  the official form schemas (about 1 MB) just to list form numbers. The longest freeze after the search box appears is
  about 40 % shorter in a local run on a slowed-down CPU.

## [0.6.101] - 2026-11-15

- Installing document sets is lighter on the screen: the integrity check of each downloaded set runs in the background
  instead of on the interface thread. In a local run of 150 queued sets on a slowed-down CPU the queue finished in 14 s
  instead of 26 s.

## [0.6.100] - 2026-11-15

- The app no longer stutters while document sets install in the background (found in a performance log from a phone:
  a resumed download queue rebuilt the whole search index after every finished set, 29 times in 8 minutes). The index is
  now rebuilt once when the queue ends, and at most once per two minutes while it runs; a set opened by hand still
  connects at once. The questionnaire check of each installed guideline waits for the queue and works in small steps,
  and repeated work in every index rebuild is kept instead of redone.

## [0.6.99] - 2026-11-14

- Performance log: Settings → «Основные» → «Журнал производительности» (off by default; also turned on by an adb flag
  on a phone or `?perf=1` in a browser). While on, it records slow frames and interactions, screen timings, recorder,
  transcription, search, reader and diary marks, memory and, on Android, CPU, temperature and thermal state — no text,
  queries, transcripts or patient and document ids. «Поделиться журналом» shares it as one file with a short summary;
  it turns itself off after 48 hours. How to send it and what it holds: `docs/PERF_LOG.md`.

## [0.6.98] - 2026-11-14

- Session recording on Android: speech is recognised by the GigaAM v3 model on the phone (with punctuation) instead
  of the browser's Whisper Base, for live text and «Расшифровать», once its models (about 256 MB) are installed; the
  recorder window and the recording sheet offer the download. Until then, and on other platforms, Whisper stays. On
  the owner's phone a synthetic dialogue read about 11× faster than real time with one wrong word in 81. Native
  models could not be installed or inspected before (a number type mismatch in the bridge); fixed.
- The recording sheet no longer closes right after «Стоп» (two history steps raced), so the saved recording stays in
  front of you.

## [0.6.97] - 2026-11-13

- Session recording: while recording, a floating button with a live waveform stays over every screen, so the whole
  app can be used; a tap opens the recorder window (time, waveform, pause, stop, the patient it goes to, the live
  text). Recording no longer decodes the whole file every few seconds (the cause of the lag); speech is cut into
  stretches at pauses and transcribed while the phone keeps up, otherwise after the recording or on «Расшифровать».
  Subtitle phantoms («Продолжение следует…») and loops are dropped; the microphone no longer applies headset echo and
  noise filters that garbled the patient across the table. Measurements: `docs/research/recorder-perf-2026-11.md`.
- Recordings are in «Файлы» → «По виду» → «Записи бесед» and on the patient's card. They play in the app's own
  player: waveform, tap or drag to seek, speed, and the transcript follows playback (a tap on a line plays from it).
- Search: the «По названию» strip above the results is gone (for a drug it only repeated them); title matches the
  results miss follow them as «Ещё по названию».
- «Рецепт» on a drug card no longer answers «нет карточки» (nervous-system ЖНВЛП: 47 cards → 0). Without an
  instruction the Rp. line comes from the registry and the doctor writes «Способ применения»; doses still come only
  from quoted instruction text. Method: `docs/research/prescription-coverage-2026-11.md`.
- Drug comparison: «Выбрать препарат» opens a list with search and each drug's ATC group, starting from the chosen
  drug's group.
- Note templates («Ваши шаблоны») sit on a paper sheet; editing opens the full-page editor with the title on its own
  line and the toolbar flush under the header. «Выдать дневник» is laid out as numbered steps with a sticky «Создать
  QR-код». The patient avatar is readable on dark and light backgrounds.

## [0.6.96] - 2026-11-12

- Diary, new patient: the card is built from scratch, top to bottom, in six numbered steps («Профиль», «Прошлое
  лечение», «Лечение сейчас», «Что отмечает пациент», «Приёмы, анализы, задания», «Связь и помощь»); nothing is
  filled in in advance. On a wide screen the doctor's form is on the left and the patient's screen, blue and
  read-only, on the right; on a phone «Как увидит пациент» opens it as a sheet, and a tap on a row there goes back to
  its step.
- Diary, research: a plan item keeps the catalog medicine, its ATC codes and the doctor's target («на что
  назначено»); the doctor rates a visit on a scale; the patient may join a study (voluntary, revocable).
  «Выгрузка для исследования» puts the diaries of consenting participants into one workbook under study codes, with
  observation days instead of dates and no free text.
- Diary, service overview: the service owner sees doctors, patients, prescriptions and adherence. Doctors' apps send
  only anonymous per-doctor totals (medicine intakes taken out of those due); diary contents stay end-to-end
  encrypted.
- Diary, privacy: a doctor accepts the service's privacy policy at sign-up (an unticked box); accounts made earlier
  are asked once («Принимаю» or «Выйти»). The policy names who delivers push notifications (Google, Apple, Mozilla).
- Diary fixes: «Отмена» in the browser's install dialog counts as an answer (no install guide after it); a care row's
  time, icon and title sit on one line; in a browser tab the bar above the page has the page's colour instead of a grey
  band; on a wide screen the patient's column no longer slides under the header at the end of a long form.
- «Файлы»: «Места» with «Мой компьютер» and «По виду», one row per document kind, above the folders; a file opened
  from the computer keeps a copy in «С компьютера». In the list view the icon no longer touches the name.
- One list style for «Формы», the calculator and test sections and the ECG tool's first screen; the ECG tool closes
  with ‹.
- Less heat when idle: the diary garden settles, the ECG line in page headers rests 6 s after the last touch, the
  search carousel runs only while on screen, and reopening a document no longer rebuilds the search core.
- Drug comparison is built from the published ЕСКЛП modules again (agreed ATC pairs, codes and repaired strengths).
  News: rows a fast scroll carries past the screen are marked read. Reader: holding its controls no longer cuts a
  running action short.
- Clinical recommendations: a «=» the source wraps in a subscript tag stays «=» (narcology КР check,
  `docs/research/narcology-kr-check-2026-11-10.md`); takes effect with the next КР republish.

- Reader: documents look as their sources meant them. A clinical recommendation's «Уровень убедительности…» line,
  «Комментарии» and the text after a list are no longer glued onto the last list item; dash lists split into items;
  table rows that had lost their header (РЛС packaging, glossaries) are drawn as tables instead of «| a | b |» text; a
  heading repeated as the section's first line, the same heading twice and page stamps or sentence tails shown as
  headings are gone; codes typed with Cyrillic look-alikes (К21.0, С09АА01, СYP2D6) read in Latin, so search, copy and
  code links work; leftover HTML and Markdown marks, Symbol-font squares, «^(2)» and a hyphen's stray space
  («сердечно- сосудистой») are mended. Display only: the stored texts and modules are unchanged. The longest
  recommendation (814_1) finishes rendering in the background about 0.7 s later on a slow phone, because it now has
  twice as many paragraphs; first text is as quick as before.

## [0.6.95] - 2026-11-09

- Diary: «Лекарства раньше» — medicines taken before, entered by the patient, a carer or the doctor: the medicine (from
  the catalog or in own words), dose, when (a year, a month or a date, «примерно», or a duration in words), why it was
  stopped, the reaction and its severity, allergy yes / no / not known, the patient's own rating and a note, each with
  who entered it and when. The doctor sees allergies and intolerance on the patient's page; a medicine taken off the
  plan is offered for the history; the plan editor warns when the history has a reaction to the same medicine or its
  ATC group (it never blocks); the history prints after the plan and goes into the FHIR export.
- Diary: CBT diaries and homework — 29 sheets in the library («Дневники и задания»: self-monitoring, cognitive work,
  behavioural experiment and activation, exposure, skills, psychoeducation), each with an explanation for the doctor
  and one for the patient, checked against sources (a claim with no source was removed; where sources disagree both are
  quoted). The doctor saves own versions, assigns a sheet with how often and until when, and sees the patient's rows
  with charts; the patient fills it on «Сегодня», dictates text (recognised on the phone; the recording stays on the
  phone, only the text is sent); sheets and diary questionnaires print blank and filled.

- Faster start and search: the first screen comes about twice as fast (the 10 MB module catalog, pdf.js and the OCR
  engine no longer load before it), and the first search after a start no longer builds its indexes inside the query
  (first search on a slow phone 2.0 → 1.3 s); the indexes are built while the start page is idle.
- Faster reader on long documents: the longest clinical recommendation (814_1, 170 sections) finishes rendering
  about 15 % sooner with a third fewer page layouts (tables far off screen are measured when they come near, the
  reader's header is measured after the page is laid out). Measurements and the rerunnable script:
  `docs/research/perf-2026-11.md`.
- «?» of a tool: its sources are folded under «Источники» at the end, as named rows (title, publisher, year — «КР
  Синдром отмены алкоголя · Минздрав России · 2024», «… · PubMed») instead of long links; a КР the app has (CIWA-Ar's)
  opens in the reader. Calculators, questionnaires, forms and the vaccination calendar list them alike, and a
  calculator page no longer ends in a «Источники: …» line. A «?» taller than the screen scrolls inside itself with the
  thin themed bar, above the bottom dock, and the page behind stays put.
- A button visibly owns the panel or menu it opened: the «?», «⋯» and share buttons stay pressed with an accent ring
  while it is open, and the panel's border repeats the ring; a term in the reader stays marked while its card is open.
- Reader term cards: each source has its own small open button beside its name, instead of one «Открыть» in the header
  or a row of them. «Показать полностью» / «Показать ещё» appear only when at least three lines (or items) are hidden;
  a text that would hide one or two lines shows whole — in term cards, search fragments, interaction quotes, drug
  comparison, attached results, a questionnaire's instruction and drug name lists.
- Presses spring: a released control bounces just past full size and settles, never further than the room around it,
  so nothing pokes out of a card or the screen.
- Hover effects everywhere a mouse can hover (range sliders, the theme picker and other segmented controls, text
  fields, cards, diary buttons and rows), only on devices with hover; better contrast for questionnaire section
  descriptions in the dark theme and for the bottom bar's hovered icon.
- News feeds: every failure has its own message and action (offline, the site blocks the browser, slow site, HTTP
  error with its code, not a feed, too large, empty…) instead of a generic one.
- Tablet: a page header's dark band is as wide as the page under it again; on screens that slide in («Новый пациент») it stood wider than the page.
- A calculator can be sent as a link: «Поделиться» on a result adds a link that opens the same calculator with the same
  values, and the share icon in the calculator's header sends it empty. The link opens on the public page
  (t-damer.gitverse.site) as the calculator alone, with no bottom bar and no first-run setup, and a profile remembered on
  the device («Дневники») no longer takes it over. A calculator whose section is not downloaded now opens at once: the
  app reads only that calculator (9–15 KB) instead of the section pack, and keeps it for offline use.
- CIWA-Ar follows the Russian clinical guidelines «Синдром отмены алкоголя» (2024): 0–8 points mild, 9–15 moderate (an
  indication for hospitalization, benzodiazepines above 8 points, hourly review), 16 and more severe with a high risk of
  delirium (review every 10–15 minutes, intravenous benzodiazepines). The bands were ASAM's (below 10, 10–18, 19 and
  more).

## [0.6.94] - 2026-11-07

- Травник: the book opens on a skeleton of its search, chips and cards at once and fades in; the pinned search keeps a
  blurred backdrop; the corner icon of a plant picture opens it full screen.
- Reader: smoother scrolling on phones (the page number and the section tracking no longer re-measure the whole page on
  every frame); the top bar hides only on a real scroll down and comes back on a short scroll up, and «⋯» → «Закрепить
  панель» keeps it; the contents scrollbar runs beside the cards and is hidden when little scrolls; «Другие» under the
  title lists the other documents of the same name; Markdown links read as links; drug instructions keep the
  manufacturer and the organisation receiving claims in «⋯» → «Информация».
- Drug instructions (ГРЛС modules republished): stamps, registration numbers and running page headers that the OCR read
  as headings are gone from the text and the contents; CYP and ATC codes read with Cyrillic look-alikes are spelled in
  Latin (CYP3A4, A10BB09); tables read from a scan show as cells («Таблица из скана»), tables the PDF holds cell by cell
  as a marked list of cells. Interaction, safety, comparison and dose indexes rebuilt from them.
- Search: the documents whose names match show at once («По названию») while the full search over every database
  runs; the keyboard goes away when the search starts; with a section chosen the scrolled field names it.
- Questionnaires: a point-in-quadrants result (temperament) is drawn centred, as it prints; «Печать» opens the printed
  page with «Книжная / Альбомная» and what to print (result, chart, questions, answers).
- СМИЛ (Собчик's Russian MMPI, its own downloadable module, with sources and validity alerts) and the IPIP-50 Big-Five
  markers (public domain, Russian and English) in the psychology tools; long questionnaires page and resume where they
  were left.
- A finished recording fills the form the doctor picks («Заполнить форму»: psychiatric status, CHA₂DS₂-VASc, PHQ-9,
  070/у), each value with its quote; better cues from real interviews (answers on the same line, suicide-related
  statements, memory complaints).
- Printing: on a phone a long document fits the width and runs over pages (a drug instruction printed as a blank sheet);
  paper previews mark where a new page starts; the Android status bar icons follow the colour under them.

## [0.6.93] - 2026-11-06

- «Психический статус» (Инструменты, `#/notes/psy-status`): a constructor of the mental and somatic status and the
  pharmacological history — phrases by section, each section's status, the doctor's own wording, contradiction checks,
  the text at three levels of detail, «Сохранить» into the patient's card. Filled from a conversation: a recording
  («Психический статус» in the recording window) or pasted text proposes phrases, each with the quoted words of the
  conversation; a tap on a quote shows it in the text; nothing is added until the doctor accepts it. Catalog from a
  friend's offline constructor 1.0.0, credited in «?».
- Background: the page grounds (the desk, every route page, the patient diary's paper) carry a fine, still paper
  grain instead of a flat colour, in light and dark; cards, sheets and buttons stay flat on it. With «less
  transparency» or «more contrast» asked for on the device, the grounds are plain again.
- «Заполнить по беседе» on form 070/у and the CHA₂DS₂-VASc calculator: a recording or pasted text proposes field
  values, each with the quoted words it rests on and who said them; the doctor accepts or turns down each one, and only
  accepted values reach the form. Works without a model (word cues); a value whose quote is not about its field is
  dropped.

## [0.6.92] - 2026-11-05

- Security: access codes and pairing secrets no longer reach the server (it gets only proofs); an invite code is
  stored hashed and works once; only the owner makes a code for the patient's own phone, and removing a curator voids
  their unused codes; the server checks who may write a plan, a profile or consent; push addresses, sign-in attempts
  and request sizes are limited; links in DOCX and EPUB documents keep only safe addresses.
- Doctor's list: «Создать пациента» sits at the top of the list, also when it has patients. A patient begun and not
  yet added stays as a «Черновик» card under it — the card opens the form where it was left, also after a reload; adding
  the patient or the card's trash button removes it. Drafts stay on this device only, sealed, and go with sign-out.

- Demo showcase: the demo doctor's four patients are made again once a day when the demo opens (history ends today,
  the fox's visit stays «завтра»), and the demo doctor has a phone (+7 777 777-77-77), so the visit card offers a call.

- Demo: the fox (and every visitor's own patient diary) has a visit tomorrow at 14:30 and a fasting glucose test; the
  owl has a valproate level and ALT to take.
- Lab result sheet: the result and the day sit side by side at one height, the unit inside the box, the number written
  with a comma («5,4 ммоль/л»); the day's calendar opens above the sheet in the patient's diary (it opened beneath it).
- Notifications: the second line reads in the dark theme (it kept sonner's light-theme grey).
- A held press shows: a calendar day, an icon button, a chip or a row is shaded in its own text colour while the finger
  is down (the ≈0.96 shrink alone was a pixel or two hidden under the fingertip); keys on a ledge still sink.
- Diary deck: 19 slides — «Сигнум», «Отметки о влечениях» (substance use, craving, RUS-AUDIT/OCDS), visits and lab
  tests, new screenshots.

## [0.6.91] - 2026-11-04

- The diaries app is «Сигнум»: the doctors' site, the patient's diary and the joining documents carry the name.
- Visits: the doctor books a visit in the patient's plan; the patient sees «Завтра у вас приём в 14:30» above the day,
  where and what to bring, and a button that calls the doctor's phone.
- Lab tests: the doctor asks for a test (prolactin on risperidone, lithium level, glucose and cholesterol on
  olanzapine…) with a date and a reason; the editor offers the tests the plan's medicines call for. The patient types
  the result in from the lab's printout; the doctor sees it in the day.
- New measurements: glucose, activity (steps and active minutes) and meals with appetite, each with its own icon and
  chart. Every row of the day shows what it is at a glance; a medicine shows its first letter on its form — a tablet,
  a capsule, a bottle, an ampoule or a tube.
- A questionnaire result opens every question with the patient's answer and its points; the result dialog shows one
  date.
- The medicine sheet is short: the name first, the rest slides in once a medicine is chosen; «Копия» copies the
  schedule for the next medicine and says so.
- Curators: the access (read or edit) is a small key beside the e-mail; «Девайсы пациента» with a phone icon.
- «Никого не нашли» is a proper empty state; «Добавить пациента» spans the screen; «Описание состояния» is
  «Своими словами»; the chosen questionnaire opens as the patient sees it.
- Buttons with a ledge sink onto it when pressed; ticks are clean rounded squares; the install card invites instead of
  warning; an update says it applies itself when the app is put away.

## [0.6.90] - 2026-11-04

- Patient diaries: before the diary starts, the patient reads and accepts three documents, each on its own — the
  informed consent to remote follow-up, the consent to processing personal data and the remote-care contract (a short
  summary and the full text; the clinic and doctor come from the doctor's «Врач и организация»). Nothing reaches the
  doctor before that. The doctor's patient page shows when each was accepted; the patient re-reads them in
  «Настройки». The texts are templates until the clinic's lawyer replaces them.
- Carers (опекуны): the doctor adds a carer with the patient's consent; the carer's phone reads and marks the whole
  diary, and every mark says who made it. The patient sees and removes carers in «Настройки» → «Доступ к дневнику».
- Doctors' «Статистика»: «Настроить» chooses the lines, questionnaires, intake share and a track per medicine; the
  period is a menu in the header that stays on screen, with any dates; the legend only names the lines.

## [0.6.89] - 2026-11-04

- Alcohol questionnaires: RUS-AUDIT and its 3-question RUS-AUDIT-S, the WHO tests validated in Russia (2021), with the
  risk levels for women and men; and the Russian OCDS on thoughts about alcohol and craving, scored by its two factors.
  The wording avoids blame. All three can be given to a patient in the doctors' diaries.

## [0.6.88] - 2026-11-04

- The doctors' diaries site opens on the sign-in alone: the first visit downloads 2.3 MB instead of over 40 MB. Once the
  doctor is in, the whole app is fetched in the background, and every tab, patient page and chart opens without loading
  anything; updates then arrive whole.
- The diaries site carries only the questionnaire modules it uses, not the 10 MB catalog of all modules.

## [0.6.87] - 2026-11-04

- Diary charts: a tap shows that day first — its values in a card under the chart and a band over the day;
  «Подробнее» opens the day.
- A dose the patient marked as missed is a red cross on the medicine's chart and on «Статистика»; its card says what
  was missed, why and the patient's own words.
- Pressure and pulse/saturation no longer paint a red zone over the other line: a value past its own alarm level is a
  larger red dot instead, and the upper pressure is drawn blue.
- «Статистика»: medicines taken when needed no longer push the intake share past 100 %.
- «Точно удалить?» stays readable under the mouse.

## [0.6.86] - 2026-11-04

- Patient diaries ask why a dose was missed: «Что помешало?» with one tap (forgot, didn't have it, ran out, side
  effects, felt better, doubts, other), and doses that passed unmarked are asked about on the today screen. The doctor
  sees the reasons in the day, under each medicine's count and in the week's summary; exports carry them (FHIR
  status reason).
- The «Точно удалить?» button is readable again.

## [0.6.85] - 2026-11-03

- The doctor's patient page fits one screen: «Статистика» is folded to one line and opens in place or full screen.
- Charts: the red zone past every alarm level is always painted, every day or every other day is labelled, a tap opens
  that day; the combined chart is called «Статистика».
- Editing a patient's day looks like a mode of its own: «Редактирование» and the day under the name, cooler colours,
  and the date opens the calendar.
- The installed diaries open full screen again, without the page jumping when the system bars are pulled down.
- New versions arrive by themselves: opening the app is enough. Vibration is off unless you turn it on.
- A new diary icon, shown from the first frame; the install guide no longer names a browser.
- Every questionnaire in the doctors' diaries opens at once and without a network.
- Smoother everywhere: sheets and menus animate out, every button answers the press, pages no longer flash on arrival,
  and a tap starts the transition at once.
- The patient list has search, a greeting, counters for urgent, today and long-silent patients, and the curators of
  each patient; a colleague's plan change is marked.

## [0.6.84] - 2026-11-03

- Doctor's patient page: a pencil on top («Редактировать») is the one way to change the patient's screen, plan and
  tips; a big «Статистика» button heads the week in brief; the calendar opens a day with what the patient did, what
  was missed and the day's records, and «Заполнить или изменить за пациента» opens that day's screen.
- Plan versions: the calendar marks with a yellow dot the days a doctor changed the plan; the day says what changed
  and who changed it. Two doctors editing one patient at once no longer overwrite each other: the second save is
  merged onto the first, and where both changed the same thing the saving doctor is told.
- Charts: «Статистика» starts with every measurement on one chart (each on its own scale, real values on tap), then
  each chart in detail. Days past a red line are painted red behind the lines; the prescribed dose is a dotted line
  that follows the plan in force on each day.
- Editing in the dark theme uses calm accent-tinted frames instead of bright yellow.
- «Опросники» in the doctors' diaries lists every questionnaire a diary can carry, then the doctor's own.
- Faster diaries: the patient list comes back at once after a tab or page switch and refreshes quietly; the installed
  diaries keep less on the phone (27 MB instead of 76 MB) and open from it; the patient's diary opens at once on a slow
  network.
- Sheets grow and shrink smoothly with their content; the QR sheet keeps its size while the code is made.
- A «Наверх» button on long pages; a place the app scrolls to pulses once it is on screen.
- The GitVerse copy carries only the diaries: it always opens as the doctors' «Дневники» (or the patient diary),
  never the MiniMed reference app. The slides' QR codes open GitVerse directly; the slides still print `med.1damer.com`.

## [0.6.83] - 2026-11-03

- Patient diaries open from GitVerse Pages (`t-damer.gitverse.site/minimed`), which loads reliably in Russia;
  `med.1damer.com`, its QR codes and the slides' links now lead there. Doctors sign in once on the new address;
  diaries already kept on github.io keep working.

## [0.6.82] - 2026-11-03

- Patient diaries: the doctor can ask a patient to mark substance use — alcohol, nicotine, cannabis, opioids,
  stimulants, sleeping pills or sedatives and other medicines taken without a prescription, with craving 0–10. The
  patient answers in one evening row, «Ничего не было» in one tap; the doctor sees craving and amounts as charts.
- More questionnaires for diaries: ШАС, EPDS, the Whooley questions and the psychological profiles (temperament,
  egogram, Braverman, PAEI, team roles) join PHQ-9, GAD-7 and the Zung scales.
- The doctor's patient page leads with the week: missed medicines, values over the red lines, questionnaire bands
  and changes, days without records, an unpaired phone — the worrying first, each opening its chart. The charts
  have a page of their own («Все графики»).
- Calendar: the first day of tracking has a dashed ring, today a plain one.
- Installed diaries keep the phone's status and navigation bars (no more jumping when the bar is pulled down), and
  the status bar takes the header's colour. The doctor's diaries offer to install themselves as an app.

## [0.6.81] - 2026-11-03

- Drug cards: a row of seven icons — pregnancy, breastfeeding, children, elderly, liver, kidneys, driving — red,
  amber, green or grey from what the open instruction says; a tap shows the sentences behind the colour, each one
  jumping to its place in the text. It replaces the «Беременность, ГВ, дети» fold; the «Разделы» button is gone
  (the contents button already does that).
- The active substance's structural formula sits beside the drug's name; a tap shows the structure, the formula,
  how it acts and its molecular targets. «Состав» lists each component with its role (действующее, наполнитель,
  разрыхлитель…), each opening the same card.
- Instruction text reads as written: printed-line wraps no longer turn into «- 14,0 мг» bullets or break words,
  and page stamps («ИНСТРУКЦИЯ», «МЗ РФ», «ЛП-№…») no longer appear as section headings.
- The reader's header buttons share one style; dotted paper on more cards.

## [0.6.80] - 2026-11-02

- Patient screen editor: each sheet shows what it edits with an icon next to its title. A medicine sheet can copy its
  schedule for the next medicine — same form, times and meals, a new drug — in a sheet of its own.
- New patient on a phone: «Создать и показать код» stays at the bottom of the screen while you scroll.
- Doctor sign-in: «Демо — без регистрации» is a highlighted button instead of a separate tab; «Войти» and «Создать
  аккаунт» switch on once the form is filled.

## [0.6.79] - 2026-11-02

- Demo: everybody who opens the demo now works in one shared demo account, so a whole room can scan the QR code at
  once and watch each other's changes. The patient demo adds a guest diary to it, which leaves after a day.

## [0.6.78] - 2026-11-02

- Demo links for slides: `med.1damer.com/demo` opens the doctor's sign-in already on «Демо» — one tap and the demo
  patients are there; `med.1damer.com/demo/patient` makes a demo diary with two weeks of entries on the visitor's
  phone. Opened on the same device, the doctor's demo shows that diary too, with whatever the visitor marks.
- Patient diaries without a connection: the doctor's list opens from the last copy kept on this device (encrypted
  with the device key, only on a computer marked «Мой компьютер») and updates by itself when the connection is back.
- The doctor can export a patient's records as HL7 FHIR (JSON) next to Excel and CSV.
- The fine dotted paper of the diary calendar now covers the main cards of the app and the patient diary.

## [0.6.77] - 2026-11-02

- Patient diaries: «Демо — без регистрации» on the sign-in card opens a demo of the doctor's diaries on this device
  without an e-mail or password: four demo patients are already there and cannot be archived; adding patients, changing
  prescriptions, the day sheet and the patient's QR code work as usual. The same device returns to the same demo.
- Medicine intake charts: from «Приём лекарств», «Графики приёма по дням» shows every medicine on the same days —
  the dose taken each day (a skipped dose counts as 0) with dots for the prescribed dose; days before the diary began
  stay empty.

## [0.6.76] - 2026-11-02

- New patient and the patient's screen on a wide window: the details and the button stay in view on the left while the
  preview scrolls.
- Diary calendar: today has a dashed double frame, the diary's first day a solid one, so the two no longer look alike.
- Page headers: the faint large icon no longer sticks out past the dark band in a centred column, and it fades as the
  header shrinks instead of moving next to the title.
- Patient diary: while it opens, an icon and «Открываем дневник…» in the middle of the screen instead of a bare line.

## [0.6.75] - 2026-11-01

- One date field everywhere instead of the phone's or browser's own picker: type «ДД.ММ.ГГГГ» (the dots come by
  themselves) or pick the day in a calendar, with quick month and year choice for birth dates. Times use the app's own
  time field too.
- An empty list of patients shows its icon, text and buttons in the middle of the screen.
- New patient and the patient's screen on a tablet or a wide window: details on the left, the live preview on the
  right.
- Fields no longer flicker when focused.
- Phones that force a dark mode (Xiaomi and others) no longer repaint the app; it keeps its own dark theme.
- Patient diary: the header no longer shows the pulse line beside it while scrolling; thin scrollbars in the app's
  colours; the diary's first day has a double frame in the calendar; a voice recording the phone cannot make words of
  is kept as a voice note for the doctor instead of a red error.

## [0.6.74] - 2026-11-01

- Connected diary: the service moved off the rented server to Yandex Cloud's serverless services (inside the free
  tier). The doctor's screen and the patient's diary look for news every 20 seconds while open instead of keeping a
  live connection; push reminders for doses are off for now, the diary shows what is due when it is opened.
- The diary pages open from the published app; `med.1damer.com` links and pairing codes keep working and lead there.
  The Android and iOS apps reach the connected diary too.
- Self-hosting: the diary server also runs as a container stack on any Linux or macOS machine with Docker.

## [0.6.73] - 2026-11-01

- Android: the patient vault opens with your fingerprint, face or the phone's PIN (once, then it stays open for five
  minutes). On the first unlock the app shows a recovery code to write down: if you later change or remove the screen
  lock, «Восстановить по коду» opens the vault again. Phones without a screen lock keep working as before.
- Android: «Кожа по фото» and the ECG photo use the phone's own camera app; a photo taken while Android closed the app
  is still delivered when it reopens.
- Patients open behind skeleton rows instead of «Открываем пациентов…».
- The home pulse no longer turns yellow for ten seconds after every start.

## [0.6.71] - 2026-10-31

- Smoother right after start-up: the large document lists reach the screens in small pieces instead of one block, each
  screen handles them in turn, sorting and settings reads are cheaper, and tap sounds prepare one at a time. Scrolling
  right after the app opens no longer stalls; the home pulse should stay green more often (one shorter stall remains
  while the home catalog first appears).

## [0.6.70] - 2026-10-31

- Search: when the chosen section finds nothing, the other sections are searched and their results shown under
  «Результаты раздела «…»» after one line saying what the chosen section did not find; a tap on a section heading
  opens it with the same query. Misspellings are forgiven more: up to two slips in long words, anywhere in the word,
  sound-alike spellings (ц/тс, щ/сч, unstressed vowels, doubled letters).
- «Клинический разбор» shows its stage while it works, with a thin moving bar; the «Детали» line fits one row.
- Result cards: the type tag and a round download button on top, the title across the full width.
- Image viewer: a translucent blurred backdrop and a capsule toolbar.
- Home: tapping anywhere on a feature card opens it; the hide control has a background. Pages appear in 0.2 s.
- The search history drawer keeps the status bar readable; one scrollbar instead of two; notes-tab pages (Избранное)
  reach the bottom of the screen.
- ECG photo and the skin model: the on-device model now always loads (an Android phone failed with «no available backend
  found»).
- «Кожа по фото» has its own icon; the camera TV has no antennas.
- Readers keep their controls on screen while text is still loading.

## [0.6.69] - 2026-10-30

- Patient diary: «Сказать голосом» in «Описать состояние» — up to three minutes of speech, transcribed on the phone
  (the 81 MB speech model is offered after the first recording, never downloaded without consent) into the text the
  patient corrects and saves; the recording itself stays on the phone and is not kept. Transcription also works
  again with the current speech model (word timestamps failed).
- «Кожа по фото»: a new skin model (phone photos: 86 % top-3, was 80 %; cancer check 96 % sensitivity at 96 %
  specificity) ships as a downloadable pack, «Скачать модель · 17 МБ», offered right on the screen; the pack also
  puts 99 real reference photos into the atlas (drawings remain where a condition has none), each with its source.
- Model packs (ECG and skin) now download on med.1damer.com too.
- The header's faint emblem no longer catches taps meant for controls under it.

## [0.6.68] - 2026-10-30

- Patient diaries: an own logo (a notebook with a checklist) before «Дневники пациентов»; the diaries and the
  patient diary install and start as their own apps — matching favicon, splash icon and loader, full screen with
  paper-coloured system bars.
- Patient page: a calendar day opens as a sheet over the page instead of leaving it; days before the diary began
  are drawn dashed («до начала дневника») and can still be filled in; «QR-код и ссылка для пациента» in the «⋯»
  menus shows the pairing code and link again for a lost page or another device; compact cards under the header;
  presence and birth date readable on the dark band.
- Patient list: no repeated warning banners (rows keep «!»), a skeleton while loading, and an expired session
  returns to the sign-in. Questionnaires are listed newest edit first.
- Scrolling shows a thin, always-visible scroll thumb on pages, the patient diary and every sheet.
- «Новый опросник» and other assessment pages: the header band reaches the screen edges; «Все изменения
  сохранены» is readable on the dark band.

## [0.6.67] - 2026-10-30

- Doctor diary sign-in: signed out, the screen is only the sign-in card (no header, no bottom bar). A doctor can
  sign in with an access code alone (e.g. a demo code) and lands in the diaries with the patient list, where
  patients can be added and demo patients loaded. Switching «Вход» / «Регистрация» / «Забыли пароль?» no longer
  blinks: the card changes height smoothly and the headline cross-fades.
- Settings on wide screens: no tall dark header band, compact header rows, and the list and the page scroll as
  one; the footer links stay above the bottom bar.
- «Кожа по фото» (experimental): place, elements and colour are dropdown fields that open a checkable list; each
  result ends with a field-styled «Искать в базе» and a round button that opens the condition in the atlas; the
  atlas and history moved into the «⋯» menu next to «?».
- Diary: the activity calendar fills its card, the «↑» button no longer covers the bottom buttons of the new-patient
  form, and patient rows stay on one line.
- Headers: in a phone browser the pinned bar no longer sticks flush to the screen edge (its buttons were cut), and
  page icons on the dark band (settings, tests, calculators) are drawn light instead of dark green.
- News and other pages whose title has its own icon no longer show a second flying icon beside it.

## [0.6.66] - 2026-10-29

- New header on every page: a dark band from the screen top, the page as a sheet over it, and a header that
  shrinks into a pinned bar with its back button, title and tools; the route's icon flies into a small icon beside
  the title. Diary screens use it too.
- Search: the field slides under the top row's buttons, which get rounded dark backings as you scroll, then the
  «Поиск» pill pops into the row; «MiniMed» fades with the scroll. The pulse line turns yellow or red when the app
  drops frames.
- Pages open with a quick grow-in of their blocks; tab switches are instant, without the blink on «Лента» and
  «Файлы».
- «Файлы»: search and «+» in the header row, folder path and sorting on one compact line.
- Android: the app draws under the status and navigation bars on every WebView version (older ones showed cream
  strips above and below), with light status-bar icons on dark headers. iPhone Safari: the status-bar strip takes
  the header's colour, and page bottoms stay yellow.
- Smoother: the pulse animation no longer repaints every frame and stops off screen, the tab-bar bubble no longer
  re-lays out the bar, and start-up skips a second check of the bundled module catalog.
- «Скачать» for the main database sits as a pill under the bottom bar; links to the other app versions (Android,
  iPhone, desktop, patient diary) show all but the one in use.

## [0.6.65] - 2026-10-26

- Search results: the download button of a source card sits in the card header, right of the type, instead of a
  footer line of its own.

## [0.6.64] - 2026-10-25

- Discovery core 0.6.64 (downloaded once after the update, 77 MB): clinical recommendations name the drugs
  they recommend far more often (1 206 → 4 356 links), their definitions keep the source superscripts («мм²»,
  «10⁹/л»), and drug cards no longer show «(НЕ УКАЗАНО)» for an unstated dosage.
- Clinical recommendations (published 2026-10-25, reach installed apps through the catalog; an installed КР
  downloads once again): footnote and power superscripts stay apart from the numbers («500¹-1000² мг», «30°C»),
  lines inside a table cell stay separate, text after a picture is kept, lists keep their bullets and
  numbers, and an off-label row «# Рифампицин» is a table row, not a heading. KR highlights and reading
  positions fall back to the document top; bookmarks are kept.
- Cleaner hover states (no shadows, no see-through cards), «Скачать всё» in the «База знаний» header, a small
  «Раздел ›» link above inner pages (news sources, PubMed, the article viewer, settings pages); search no longer
  filters tools by «Дети / Взрослые».
- Search history: the clear button sits at the bottom and asks «Очистить историю? ✕ ✓» inline; the drawer shows
  the app version and a GitHub link.
- Справочник: «Сенсомоторный психосинтез (СМПС)» from psihosintez.ru; «⋯» → «Информация» names the source and
  fetch date of every non-drug document.

## [0.6.63] - 2026-10-21

- Android application id is now `org.med.web` (owner phone QA 2026-10-20): HyperOS kept the old package at 60 Hz,
  the new one runs at 120 Hz. It installs as a separate app — the old app's patients, notes and downloads do not
  move over (export a notes backup first), and a debug `org.med.web` from earlier tests must be uninstalled first.
- Drug cards lead with clinical text: a substance opens on its forms, class, analogues and the official
  instruction of the best-fitting trade name; the ЕСКЛП registry listings are never the body. Registrations,
  editions, sources and dates are in «⋯» → «Информация» on every official reader. «Рецепт» and «Сохранить в
  коллекцию» are in «⋯»; no bookmark beside titles; the recipe sheet has no «Ребёнок / Взрослый» switch.
- Downloading a drug group brings its official instructions in the same step; a trade name picked while they
  are still downloading opens its text when they land.
- Search shows one fragment per result and opens the document there; «Ибупрофен: официальная инструкция» finds
  the ibuprofen instruction first.
- Reader: the first section appears about twice as fast, the strip under the status bar is solid again, the
  bottom gradient is gone, loading screens are skeletons with a working back button; «Документ не найден» is a
  centred state.
- Onboarding: one line while setting up in the background, no download speed, a back arrow, five tools pinned
  under search on first run. Toasts sit at the top on paper. The empty feed shows its sources as a grid. The
  bottom bar hides while the keyboard is open. No disclaimers anywhere.
- Content (published 2026-10-20, reaches installed apps through the catalog): ГРЛС and manufacturer-site
  instructions without «» boxes (list bullets and symbols restored in 2 295 documents) and without words cut
  in half; PDF headings re-extracted; ЕСКЛП dates as dd.mm.yyyy; 358 clinical recommendations with heading
  levels that follow their numbering.

- Questionnaires PHQ-9 (depression) and GAD-7 (anxiety) in «Психиатрия» → «Депрессия и тревога», in the
  official Russian translation with the original scoring and bands. PHQ-9 shows how much the symptoms get in
  the way of daily life on its own track and always raises a prominent notice when item 9 (thoughts of death
  or self-harm) is above zero. GAD-7 links the КР «Генерализованное тревожное расстройство» (2024).
- «Травник» is released (owner 2026-10-20): every Russian line of the 71 plant chapters and the safety
  block was read against its English source sentence and corrected where it said more or less than the
  source (populations, interactions, cut qualifiers, evidence levels, WHO source headings); lines that
  carried no information (no driving studies, no fertility data, ethanol labelling) are gone. The
  «черновик» badges are removed, and the module is no longer Experimental. The thyme chapter notes
  that EMA's data are for other Thymus species.
- «Травник» clinical pass: a «ГРЛС и EMA расходятся» block shows, with both sentences, where the
  official instruction and the monograph disagree (age, course length, daily amount, indications,
  pregnancy and breastfeeding, interactions) — 98 items in 39 plants. About 110 missing safety facts
  added; dose cells show the monograph's daily total; regional Red Books (27 plants, from Plantarium)
  open as a list of regions with the edition year («изд. 2019»).

## [0.6.62] - 2026-10-19

- «Травник» (owner 2026-10-18): a downloadable herbal book of 30 medicinal plants in «База знаний» → «Травник».
  Each plant has its botanical plate, how to brew and take it (cells read from the ГРЛС instruction, every
  value opens its source sentence), who must not take it, EMA/HMPC doses by age, indications and active
  components with their evidence level (Russian lines, the English EMA quote and page on tap, marked
  «черновик» until a clinician reviews them), and the full ГРЛС instruction text; a guide to infusions and
  decoctions from ГФ XV. Text 1 MB (`minimed.reference.herbal`); the 30 public-domain plates are a separate
  7 MB image pack that «Скачать всё» leaves out. Celandine shows EMA's position against oral use first.
- Reader: a portrait picture at the top of an article now fits its frame instead of running under the title.

## [0.6.61] - 2026-10-15

- The Android app carries the meaning-search model (KD1 query encoder, about 125 MB; the APK grows from
  81 MB to about 205 MB): meaning search works right after install with no download. Settings → «Поиск по
  смыслу» shows it as built in; onboarding, «Скачать всё» and the search offer no longer list it on
  Android. The browser and iOS keep the optional download. `bun run native:sync:android` fetches the model
  and checks its SHA-256; it is never committed.
- Search home (owner 2026-10-15): «Все инструменты» is an icon-only capsule as tall as the tool chips; sections that
  read the medical core cannot be opened while it downloads — a tap shows «Загружаем ядро знаний, подождите», the rows
  are dimmed with the download progress, and a section reached by address shows one loading card instead of the bare
  «Открываем каталог…»; the feature carousel closes with an eye icon, a notice says it comes back in Settings →
  Оформление («Полезные функции на главной», lightbulb icon), and the old «Показать полезные функции» link is gone.

## [0.6.60] - 2026-10-15

- First launch asks what to download instead of starting on its own; «Скачать всё» (recommended) takes every
  section except the packaging photos. Downloads can be paused and resumed, also across a restart; a full
  «Скачать всё» of ~840 sections now finishes without failed items, and the МКБ-11 section downloads again.
- Search with every section installed no longer fails after a restart (small sections now live in the
  device storage with a shared cache instead of the 2 GB in-memory limit). Errors read as one calm line
  with a retry, never as raw database text.
- Drug search: brand names find their drug («Аспирин»), a class word lists the class first, then its
  drugs («макролиды», also inside a longer query: «статины при беременности»), an ATC code finds its group
  («J05AX»); the code shows its meaning level by level, and ATC codes in documents are links. The registry
  and the agreed ATC code are shown together where they differ.
- Drug page: the instruction text starts on the first screen; plain text links instead of chips;
  compare and share in the header menu; combination drugs name their extra classes («также:
  психостимулятор (через кофеин)»). Dosages of combination drugs no longer show a stray «1,0»
  («325 мг+10 мг+20 мг»), and «НЕ УКАЗАНО» is gone from cards and search results.
- Interaction check: reviewed class rules with completed ATC codes; combination drugs warn through their
  components (antihistamine + diazepam, decongestant + lisinopril, codeine + benzodiazepines); each drug
  says whether its instruction is installed, and a partial check says so.
- Every calculator and questionnaire ends with a verdict citing its source, says what it still needs (QTc),
  or shows only the number where no published bands exist (doses, volumes). Inputs accept every normal
  value; «8 баллов», «2 балла»; the EPDS item-10 answer is an alert; GCS wording corrected.
- Typed text is never lost: notes, visit diagnoses, patient forms, official forms, «Назначение» and the
  user calculator editor keep the last keystrokes through a reload or a crash.
- Back returns where you came from with its state; sheets and previews close with back; tabs share one
  history.
- Documents open on their text: compact meta line, the reader jumps to the found fragment, a printed table
  of contents of an old guideline is folded away. Higher contrast, larger tap targets, no words broken
  mid-line, horizontal strips with arrows.
- Laws and orders: the app keeps the main law 323-ФЗ («Об основах охраны здоровья граждан») in full text
  and a card for every other act (number, title, edition, headings), so each act is still found offline.
  The full texts of the other 29 acts are the downloadable section «Нормативные документы РФ: педиатрия»
  (3.1 MB, was part of the app); an act's card offers the download in place and opens in full once it is
  installed. The app starts with 24.5 MB less to read into memory and 24.5 MB less to keep for offline use.

## [0.6.59] - 2026-10-13

- Search forgives typos at the start of a word: «Помоач» finds «помрачение», «Оменция» finds
  «Аменция», «обакавир» finds абакавир. The search box shows the fix — the wrong letter struck out in
  red, the right one added in green; a tap puts the corrected word in the field. A neighbouring key or
  a letter that sounds alike (о/а, е/и) counts as a small slip. Test set of one-slip names: right
  result in the top five 33 % → 98 %; correctly typed queries return the same results as before.
- Calculators: 86 → 245. Seven new sections (intensive care, surgery and trauma, neurology and
  rehabilitation, metabolic and lab, pulmonology, drug dosing, rheumatology/GI/oncology/urology) and
  more cardiology (Wells, Geneva, PERC, TIMI, HEART, RCRI, CRUSADE, PESI, Padua…), obstetrics,
  paediatrics, psychology and gastroenterology scores, each from its original publication or the
  current КР. Formulas may use ln(), also in your own formulas. Calculator sections download again.
- New reference sections: «Лечебное питание» (the official diet variants with food sets and norms,
  orders №330, №395н, №1008н; «стол 5» finds its variant) and «Номенклатура медицинских услуг»
  (№804н; a service code such as A16.20.005 finds its section).
- МКБ-10 cards and guidelines show the usual sick-leave period («Больничный: N–M дней») in a folded
  line under the title.
- Settings → «Загрузки и разделы» → «Модули из файла»: install a section from a
  `.minimed-module.zip` file.

## [0.6.58] - 2026-10-12

- Search by meaning: a new pair of models. Guideline fragments and drug indications are turned into
  vectors in advance by a large model (Giga-Embeddings); on the phone a small model (130 MB, based on
  multilingual-e5-small) trained to imitate it reads the query. Complaints and diagnoses in your own
  words find the right guideline in the top five far more often (test set 50 % → 72 %; complaints
  43 % → 63 %); a query the model is unsure about falls back to word search. Download the model again
  in Settings → «Поиск по смыслу»; the old one is removed. All guidelines and drug instruction packs
  download again (new vectors, same text).
- «Препараты» with every drug pack installed: the first search after start takes seconds instead of
  minutes, later searches are about twice as fast; the results are unchanged.
- Downloads: a large pack is ready seconds after the download instead of minutes (the 96 MB reference
  pack ~5 s, the drug group ~3 s), and the document you tapped opens about a second later, not after
  the whole pack is listed.
- Clinical guidelines: recurring template labels («Целевая аудитория…», «Порядок обновления…») are
  headings in 737 guidelines, so the contents and the section line show them (all guidelines download
  again).
- Search: a source name in the query searches inside it («Красота и медицина пневмония», «Аллмед»,
  «КиМ»), «Искать везде» widens again; a drug name opens with its pharmacological action line; home
  counters are stable and name what they count («763 рекомендации», «3 324 действующих вещества»).
- Calculators: the tab always opens the list, with recent calculators on top; the due-date calculators
  and the feeding plan take the patient again and fill in from the card; the computed due date is
  saved to the card and fills «Срок по ПДР» and the maternity-leave calculator; switching tools no
  longer leaves the previous result on screen.
- Definitions: the doctor profile also learns from opened guidelines and downloaded sections; Settings
  → «Основные» shows it with «Сбросить».
- Fixes: the model download no longer stays on «Проверяем файлы…»; «Распознано 1 поле» instead of
  «1 полей».

## [0.6.57] - 2026-10-08

- Screens are lighter: the title sits next to the back button, explanations open from a round «?»,
  orders and editions are small text at the bottom, buttons with an obvious meaning are icons.
- Search: cards say what a document is («Клинические рекомендации», «Определение», «Препарат», «Форма»…);
  a fragment opens in place and «Найдено ещё в N фрагментах» shows the rest; results stay on screen
  while a pack installs; a typed МКБ code shows its own card first; «070/у» finds the form; complaint
  lists («болит живот рвота») start with symptom-level documents; tools stay under the field after a
  search. Downloads show «Скачиваем…», the percentage, «Устанавливаем…» and «Готово», once per pack.
- Definitions: the likeliest meaning comes first («Депрессия» — the mood disorder), other meanings are
  one tap away by field; terms from every clinical guideline and from «Красота и медицина»; the term
  card shows the source's own words and a link to the exact place, without warnings or technical data.
- Reader: page number in a bubble in the corner — tap it to type a page; pages in the contents; one
  loading state when a document opens; a picture at the top of illustrated articles; wide tables
  scroll sideways with the first column and header kept in view; one quiet line shows the current
  section. 78 guidelines get their appendix titles as headings (only those download again).
- Children's vaccination calendar: one chart of ages and vaccines; pick a child (or just a birth date)
  to see what is done, due now or overdue; tap a cell to mark it, with undo; a one-page plan for the
  mother, previewed in the header.
- Forms: a live miniature of the form in the header, larger fields, a «?» only where a field has a fill
  rule, drafts save themselves and «Сохранить» approves; the patient is one compact row everywhere.
- Conversation recording: starts on the record button; offers the speech model in place; the text is
  saved encrypted with the audio and comes back after a crash; patient storage is encrypted in the
  browser too.
- «Лента»: a feed with source avatars and short titles, suggested sources with a preview, articles
  readable inside the app, one page for sources.
- Drug interactions: one field at a time, suggestions as you type, the missing download offered in place.
- Settings: light / dark / system theme; «О приложении» is part of «Основные»; backup buttons on
  «Пациенты и данные»; patients open without a privacy sheet.

## [0.6.56] - 2026-10-07

- Reader: a long guideline shows every section — chapters («3. Лечение») are back, nothing is missing
  below the first screen; a jump from the contents lands in one tap and the contents mark where you
  are; «12 / 48» shows your place and jumps to a section; Back returns to where you were reading and
  never to «Открываем…»; the breadcrumbs name the document while it opens and show it once; «⋯» closes
  on a second tap; the contents panel stays above the bottom bar; long documents open faster.
- Search in a document: every match it counts is reachable and highlighted; the counter sits on the
  right inside the field and a small spinner turns while it searches.
- Clinical guidelines: numbered sub-headings («1.2.2.1 …») are headings in the text and the contents;
  122 guidelines are updated with them (only those download again). Text can be highlighted in
  guidelines, and the colour bar sits clear of the phone's selection menu. Selection is a green-yellow
  highlighter colour.
- Pictures zoom where you point or pinch; previews show the whole picture; guideline pictures open
  in the zoomable preview.
- A drug name in a text opens a short card — group, ATC code, trade names and one line of what it
  does from an installed instruction — with «Открыть»; term cards stay short with «Показать полностью».
- Search remembers results: a repeated query or a history entry shows its results at once, with
  «Повторить поиск» to search again.
- «Обновление» is a small pill above «Настройки» instead of a banner in the search header.
- «Лента»: suggested sources first, with their own tiles; «+» to add your own; pictures in articles;
  PubMed search, which you can subscribe to.
- Children's vaccination calendar: tidier page; a child's plan attaches to the patient card or is
  calculated without saving anything; «Личный дневник прививок» for the mother on one landscape page;
  children's influenza is shown for everyone from 6 months.
- EPUB: a highlight's popup stays with its text while the book loads.

## [0.6.55] - 2026-10-07

- «В МКБ-11» on every card with МКБ-10 codes: the ICD-11 rubrics WHO's mapping tables give (Russian
  WHO titles, chapter, «разделено на N рубрик», «объединено с другими кодами», «другая глава»), opening
  the ICD-11 card when that module is installed. Nothing is translated by the app; МКБ-10 stays in force.
- Faster search: frequent words no longer slow lookups down (e.g. «ангина у ребенка», «ОРВИ»), with the
  same results.
- A smaller app (about 40 MB less): text recognition (OCR) language data downloads the first time you
  use it, after you agree; unused fonts and duplicate files are gone.
- Search: the source panel names the kind of document and hides catalogue wording; short abbreviations
  («АГ», «ХСН») no longer pull in unrelated scales; app links moved to the «?» sheet.
- Reader and files: no repeated title in the header, Escape closes the contents, books are named by
  their own title and follow the dark theme, files are read one at a time and a stuck file can be
  retried instead of «Читаем файл…» forever.
- Tools: one download notice instead of two, a clear message for an unknown tool link, drug tools fit
  a phone screen.

## [0.6.54] - 2026-10-07

- Search: one definition line instead of a card per dictionary entry — «**Эпилепсия** — …» with
  «Подробнее», «ещё N источника» and other matching names; without the dictionary installed, the
  definition is quoted from a found document of that name.
- Search never blocks: results stay usable while a background re-run checks newly installed
  documents, and new results wait behind «Обновить». While the base opens, the field takes a query
  (it runs once the base is ready), the send button shows a spinner, and the status is one small line
  inside the search block instead of a separate card.
- Result cards without duplicate icons or catalogue wording («Карточка источника», «Объявленные
  алиасы», identifiers); a card's own text comes before its technical details.
- Reader: technical sections («Сведения МКБ-10», «Классификационный контекст», «Сведения о
  документе») at the end in small print; the download block is one row with the size and progress in
  its button; readable, left-aligned links; «⋯» instead of the settings icon.
- «Сравнение препаратов» in «Полезные функции»; quicker, iOS-like transitions.
- Library: cards keep their place and keyboard focus while files are added or read.

## [0.6.53] - 2026-10-06

- «Ваши документы»: cards no longer flicker or jump while added files are read — reading progress no
  longer changes a file's «изменён» time or its place in the list, and a card, its «⋯» button and an
  open menu stay the same element through reading, thumbnails, metadata updates and new files
  pushing it into another row, so keyboard focus on «⋯» is kept.

## [0.6.52] - 2026-10-06

- «Сравнение препаратов»: 2–4 drugs side by side — МНН, ATC group, forms and strengths, dispensing
  conditions, ЖНВЛП, registrations and manufacturers, age and weight limits, pregnancy and breastfeeding,
  and the instruction sections (indications, contraindications, dosing, side effects, special
  instructions, overdose) quoted with «Открыть в инструкции». Statements are marked «у обоих»,
  «формулировки различаются» (differing words highlighted) or «у других совпадения нет»;
  «Показать только различия». Search: «X или Y», «сравнить X и Y», «чем отличается X от Y».
- Pregnancy, breastfeeding and child age in search: «X при ГВ», «X при беременности», «X ребёнку 3 лет»
  show the instruction's sentences and age limits as quotes, with a labelled calculated comparison
  when an age is typed; the app never words «можно» itself. A «Беременность, ГВ, дети» block on the
  official instruction.
- «Взаимодействие препаратов»: optional DDInter 2.0 severity labels («Серьёзное / Умеренное / Слабое
  по DDInter») on pairs that already have an instruction sentence; sentences from other sections fold
  under «ещё из других разделов».
- Patient diary: a home with three visible actions («Записать показания», «Мои записи», «Отправить
  врачу» with what is not sent yet), a page per step, larger text and buttons.
- The module catalog is cached in IndexedDB: an unchanged catalog costs a 304 instead of a 2 MB
  download on every start, nothing is downloaded on mobile data without a cached copy, and the newest
  of the built-in, cached and online catalogs is always used.

## [0.6.51] - 2026-10-06

- Android microphone: recording no longer reports «доступ запрещён» when the permission is granted
  (the WebView also needs MODIFY_AUDIO_SETTINGS); «Открыть настройки приложения» appears only when
  Android really refused.
- «Лента» — a fourth tab with news: subscribe to RSS/Atom/JSON feeds or sites (14 checked medical
  sources suggested, nothing connects by itself), cached items readable offline, unread count, a site
  viewer with «Открыть в браузере» for sites that refuse embedding, OPML import/export.
- «Взаимодействие препаратов»: add 2–10 drugs (and alcohol) and see, for every pair, the sentences of
  the official instructions that name the other drug or its class (ATC), with a link into the
  instruction; «в инструкциях упоминаний не найдено» when nothing is found, never «безопасно».
  Search: «X взаимодействие с Y, Z», «совместимость X и Y», «X и алкоголь».
- Settings in an iOS-style list: rows with status («Есть обновление», «Заполнено 2 из 5», sizes) and
  sub-pages; the reference-images page shows examples.
- Tools: every calculator and questionnaire declares its age scope; a «Дети / Взрослые / Все» filter and
  an age badge on every tool list. «Мои калькуляторы» — build your own calculator with units, a safe
  formula and result ranges; the own-questionnaire editor gained sections, scored ranges, copy, import
  and export. The tool modules need this version.
- «Календарь прививок»: the national calendar and the calendar by epidemic indications of order 1122н
  (ред. 677н), transcribed from the official scans with a link to every source page; summary by age,
  a child's plan from a birth date, and a print of the whole order on A4 landscape. Not yet checked by
  a clinician.
- Forms: 057/у, 058/у (с 01.03.2027), 088/у, prescription blanks 107-1/у, 148-1/у-88, 148-1/у-04(л),
  003-В/у and 071/у; all forms are now checked against the official scan and fitted to it.
- Drugs: a product without its own instruction shows another manufacturer's instruction of the same
  substance and form, clearly labelled, with a warning when the strength or form differs (an official
  text reachable for 97% of registry positions instead of 44%); a new module of instructions from
  holders' sites (240 registrations).
- Search: «ьуеащкьшт», «nurofen» and other wrong-layout or Latin spellings of names find the drug or
  disease; diagnosis phrases bring up the recommendations of the matching МКБ code; questionnaires no
  longer appear among clinical recommendations; the field no longer jumps when the search button
  appears.
- PDF: one viewer for your files and note attachments with find, page strip, go-to-page, zoom, print and
  resume where you stopped.
- Patient diary: a diary is kept as soon as its link opens, a new link merges into the same diary,
  «Передать врачу» shows what was sent, «add to home screen» help, offline after the first visit; on
  iPhone and iPad the home-screen icon opens the patient's own diary and an empty list accepts the
  doctor's link pasted in; the doctor sees patient corrections, re-shows or updates an issued diary and
  imports files.
- iPad and iPhone: the iOS app builds and runs (full-width iPad portrait layout, inputs no longer zoom,
  files are saved through the share sheet, camera and microphone permission texts, cream launch screen)
  and is called MiniMed on the home screen.
- Home and search: smoother suggestions carousel, an open section is its own page with back navigation,
  «Скрыть» for «Полезные функции», an explanation of «Клинический разбор», no spinner while nothing
  loads, random record and relation map in the «?» menu, a compact download button on source cards.
- Optional МКБ-11 (ВОЗ) module, reference only — МКБ-10 stays the coding system; WHO's Russian titles,
  definitions, inclusions, exclusions and index terms (48 MB download).

## [0.6.50] - 2026-10-05

- Official forms: 070/у, 072/у, 076/у, 079/у and 025-1/у from Минздрав order 274н (official text from
  publication.pravo.gov.ru). Fill them from a patient card with prefilled patient, diagnosis, clinician and
  organization data, see the filling rule behind every field, and print or save a PDF laid out like the
  official blank. New patient fields «Данные для справок и форм» and Settings → «Врач и организация».
- Tools are the app's own features: conversation recording, ECG by photo, forms, notes, image viewer and
  calculators. Calculators and questionnaires can be starred into the quick-access row. The image
  viewer opens empty with «Открыть из моих файлов» / «Открыть новый файл» and accepts dropped files.
- Recording a conversation shows an app-wide «Идёт запись беседы» bar that opens a window with the live
  text and a stop button.
- Onboarding: the intro waits for «Далее» and the core download starts after it; a new core-loading
  animation, clearer arrow, spacing and shadows; notices no longer cover the tour buttons; the files step
  is compact. «Что умеет MiniMed» slides open the real pages.
- Search page: «Назад к разделам» when a section is open, a loading skeleton that matches the results
  and stays in place, primary-style tool and help buttons.
- Buttons rise on hover and press in on click without the hover flicker at the edges; one slider style
  everywhere; a «⋯» button reveals the context menu on file cards; dialogs that failed to open inside
  some screens (e.g. «Новый шаблон») open again.

## [0.6.49] - 2026-10-05

- Drugs by what they treat: with «Поиск по смыслу» downloaded, «Препараты» finds medicines from
  queries such as «таблетки от головы», «от изжоги» or «жаропонижающее для ребенка» using the
  «Показания» sections of the official ГРЛС instructions and Allmed (right drug in the top 5 for 91%
  of 45 test queries instead of 47%); exact drug names still come first. The drug modules were
  re-published with these vectors (+4 MB).
- Exact search is stricter: a word no longer matches inside another word («головной» no longer finds
  «Болиголов»), words like «таблетки» or «у ребёнка» no longer count as the subject, and documents
  naming every searched word rank above partial matches (doctor lookup top 5: 70% → 90%).
- Download by specialty: onboarding and Settings → Загрузки offer whole sections such as
  «Психиатрия» — its clinical recommendations plus the drug groups those recommendations name — with
  counts and size before downloading.
- «Что умеет MiniMed» and the onboarding show real sagittal MRI frames from the built-in viewer and
  offer the MRI example; the tour dialog has its styling back.
- Search documentation: a one-page overview and a measured roadmap in the repository.

## [0.6.48] - 2026-10-05

- Search by meaning for clinical recommendations: an optional on-device model (multilingual-e5-small,
  129 MB, Settings → «Поиск по смыслу») finds recommendations from complaints, symptoms or a
  diagnosis in your own words. «Клинический разбор» and «Рекомендации» combine it with word search;
  on held-out real queries the right recommendation reaches the top 5 in 50% of cases instead of
  12%. Without the model search works exactly as before. The 774 recommendation modules were
  re-published with the matching vectors (+31 MB in total) and show as updates.
- Official drug instructions: ГРЛС instruction texts as 15 downloadable modules by ATC group
  (8 944 documents, 231 MB) and the Allmed reference as its own module (49 MB). The drug screen
  shows the Allmed summary on top and the official instruction below with its kind, revision, ГРЛС
  link and an OCR warning; without an official text a note offers the group download.
- Drugs: country of manufacture next to trade names («Ибупрофен (Россия)»), a trade-name accordion
  with an explicit chevron and compact chips, and a browse-by-ATC-group tree; names keep the drug
  screen's letter case.
- An installed recommendation opens in 0.9 s instead of 5.9 s; one edition per recommendation in
  result lists; long download titles are clipped at a word boundary.
- New modules need this version (minimum app version 0.6.48).

## [0.6.47] - 2026-10-02

- Clinical recommendations refreshed to the Минздрав rubricator of 2026-10-02: 30 new editions
  (19 new recommendations, 11 new editions of existing ones) as compressed modules; the discovery
  core 0.6.47 points to them and leads replaced editions to their successors. The pilot corpus is
  gone from the core.
- Editions: the reader says whether a recommendation is the new or the old edition and links the
  other one («Открыть старую редакцию от …»), downloading it on demand; lists hide replaced
  editions unless installed (then badged «прежняя редакция»).
- Drug screen: ATC codes are explained at every level from the НСИ Минздрава АТХ dictionary
  (version 3.8, 2025-07-15), loaded only when the explanation opens.
- Fixed: eight recommendations with very long titles could not be downloaded; a document opened
  right after its module installed could fail with «DB has been closed».
- Search quality on the full databases: lookup Recall@1 0.705 → 0.803, Recall@5 0.918 → 0.934.
- Core download prompts show the real transfer size (≈76 MB) instead of the old «~490 МБ».
- Known: without an installed medication module the «Препараты» catalog is empty (the pilot drug
  cards left the core); download a drug section from the knowledge base or the onboarding.

## [0.6.46] - 2026-10-02

- Start-up: the Android splash shows the whole MiniMed wallet and hands over to an identical web
  surface, which leaves in one fade once the first screen has rendered — no spinner or blank
  frames. On a first launch the wallet flies into the new onboarding. The start-up bundle shrank
  from 12.2 MB to 2.5 MB (the full module catalog loads only when needed).
- Onboarding: a guided 9-step tour over the real app instead of the first-run sheet — the core
  download as a thin progress line with speed, hand-drawn arrows to real controls, a spotlight on
  the navigation, real head MRI slices (OpenNeuro ds000001, CC0), optional drug base and speech
  model downloads, privacy notes. Settings → «Обучение» replays it.
- Smaller downloads: drug registry (ЕСКЛП) modules 2.0 GB → 69 MB and clinical recommendations
  2.1 GB → 653 MB as zstd, decoded straight into one on-device store (the second IndexedDB copy is
  gone, existing installs migrate without downloading again); Android downloads the core as gzip
  (441 MB → 76 MB). Search results are unchanged.
- Drug screen: header with the packaging photo, quick links to analogues, the active substance,
  the pharmacological group and ATC codes with a level-by-level explanation.
- Motion: Settings → «Анимации» slider (off, slow, normal, fast) applies to every animation; sheets
  slide away smoothly instead of disappearing. «Режим расшифровки» is a slider too.
- Fixed: debug-signed builds no longer echo every database call (including query text) to logcat.

## [0.6.44] - 2026-09-29

- Reference modules: the 6,068 krasotaimedicina.ru disease articles and the RLS MKB-10 reference
  (9,835 codes with synonyms, hierarchy and code→medicine links) are downloadable experimental
  modules, so ICD cards and articles such as «Пневмония» open full text instead of «Полный документ
  пока недоступен». A pointer now opens any released module whose verified index lists its exact
  target.
- Search: ICD codes keep the typed chapter («F23.3» no longer finds I23.3; Cyrillic look-alikes
  such as «Е11.9» work); on the core alone correct top-5 for dotted codes rose from 46% to 96.5%.
- Fixed: the speech-model download failed with «Unsupported speech asset URL» since the
  transformers.js 4 update; broad searches could run the Android WebView out of memory (the
  navigation catalog is now read in pages).
- Collections: bookmark any document, medication or note into «Избранные» or named collections
  from the reader; the last target is remembered. Reader header gets an actions menu (print, save);
  the bookmark sits before the title.
- Home: tools and a «Полезные функции» carousel above the field, one spacing step, a single core
  status; «Мои файлы» gains a «База знаний» entry and pins on folders that cannot be removed.
- Start-up keeps the splash colour until the first view, which fades in once; patients open
  without a flashing dialog; sticky headers no longer cover the «+» button; the background no
  longer jumps with page height.
- Toasts offer «Открыть» for things just added and for downloads the user started.
- Fixed: text typed while a knowledge-base section opened was erased; readers now retry the
  scroll to a source anchor until it is on screen.

The discovery corpus (`core.db`) is unchanged. Debug-signed engineering prerelease signed with the
persistent key (installs over 0.6.43); physical-device and clinical qualification remain outstanding.

## [0.6.43] - 2026-09-28

- Android: prerelease APKs are signed with one persistent key, so later releases install over this
  one and keep local data. Releases up to 0.6.42 used a new key each time; installing the next release
  over any of them still requires removing the old app once (export a notes backup first).
- Search home: with an empty query, «Все источники» shows a «Разделы» list instead of the endless
  catalog — each section with a worded count («15 903 записи», «771 рекомендация», «3 332
  действующих вещества»); a row opens that section.

The discovery corpus and packs are unchanged from 0.6.42. Debug-signed engineering prerelease;
physical-device and clinical qualification remain outstanding.

## [0.6.42] - 2026-09-28

- Search home: the field comes first; the row shows «Все инструменты» and favourites only, with the
  full grouped tool sheet behind it; query history behind a clock button; a «?» menu; a «Клинический
  разбор» switch; a «Поиск» pill in the sticky row brings a scrolled-away field back; «Случайная
  запись» opens a random document; «Возможность дня» rotates feature cards instead of the permanent
  ECG card.
- Startup: the first run shows only the setup screen with honest core download progress and a CT/MRI
  example in the tour (the EPUB example is gone). Later the search page stays on screen while the core
  opens, verifies or downloads, with the field locked and a small progress note; the knowledge base
  shows the same status, and actions that need the core say so instead of failing.
- Search quality: duplicate catalog targets collapse into one result; clinical-context queries prefer
  clinical recommendations; age-only matches rank after subject matches; a fuzzy alias no longer adds
  unrelated terms where an exact alias already covers the word; ambiguous diagnosis aliases expand the
  query with less weight; medication names get a RapidFuzz-compatible typo fallback. On the 10-query
  doctor-lookup set over the released corpus, recall@5 rose from 0.20 to 0.70 (MRR@5 0.60).
- Medications: the product card opens on the short summary with a «Кратко ⇄ Инструкция» switch;
  release forms are collapsed; registration details come last in small type.
- «Словарь» separates abbreviation expansions and dictionary glosses from definitions. The knowledge
  graph is laid out in a worker within a bounded area without overlapping nodes.
- Experimental mode shows definition reference edition `2026.9.30` (31,488 entries: 8,585 clinical
  definitions, 8,369 abbreviation expansions, 6,939 Wiktionary glosses, 7,595 names awaiting a
  definition), from the `definition-reference-2026.9.30` data prerelease. Unreviewed.

The discovery corpus (`core.db`) and companion packs are unchanged from 0.6.41. Terminology packs remain
`terminology-ru-2026.9.16`. This is a debug-signed engineering prerelease; physical-device and
clinical qualification remain outstanding.

## [0.6.41] - 2026-09-27

- Search home: the welcome block now carries the ECG photo entry and collapses once typing starts;
  a «Мои инструменты» row keeps favourites, user collections (drawn as «Мои файлы» folders) and
  built-in tools. Calculators and questionnaires can be starred or collected; the data stays on the
  device and full personal-notes backups include it.
- Section menu no longer closes itself on open (focus scrolled the page into its close-on-scroll
  rule); ambiguous phrases list candidate documents as buttons; free search keeps medications whose
  name is typed; pointer results offer the exact containing module; empty results offer downloads.
- Downloads page groups «Требуют внимания / Скачиваются / В очереди» with a history tab; progress
  marks separate queued from transferring.
- Experimental mode (on by default) now also shows the draft definition reference: edition
  `2026.9.27`, 16,069 entries, «Черновая редакция, не проверено», from the
  `definition-reference-2026.9.27` data prerelease. Definition drafts stay development-only.
- Fix: optional terminology packs were not downloadable on the web since 0.6.39 (the resolver pointed
  at a missing path and release hosts send no CORS). Terminology and definition-reference assets are
  now served from the Pages mirror.
- ECG photo editor: guided five-step flow with camera capture, automatic sheet-corner detection and
  perspective correction, stale-model update, the 30 numeric-model features drafted from confirmed
  points, per-lead ST at the J point with Fourth UDMI/ESC 2023 review findings, and Rijnbeek 2001
  age/sex norms for children (no paediatric model). Findings are worded as items to review.
- Startup: calculators and assessments open before the medical core; the boot screen explains when
  another tab holds the local database, and that wait no longer counts toward the open timeout.

The application reuses the verified discovery corpus. Terminology packs remain
`terminology-ru-2026.9.16`; the definition reference edition requires this app version. This is a
debug-signed engineering prerelease; physical-device and clinical qualification remain outstanding.

## [0.6.40] - 2026-09-26

- Consolidated release of the browser integration line (diaries, canvas links, browser ASR, reading
  scale, notes backup), search quality and index compaction (PR #180/#174), the native Android visit
  dictaphone (sherpa-onnx diarization, GigaAM recognition) and the Android high-refresh display mode.
- First run starts the core download automatically except on cellular or save-data connections and
  shows a feature tour; shared `Disclosure`, `SelectField` and dialog components.
- Body weight is no longer treated as a clinical finding in ranking.

## [0.6.39] - 2026-09-17

- Optional Russian Wiktionary/Kaikki medical dictionary downloads: 6,939 lexical senses and 6,940
  original Russian glosses in seven gzip packages (complete index plus medicine, anatomy, physiology,
  pharmacology, psychology and psychiatry owner packs). This is a community lexical reference, not
  a clinically approved dictionary or a Russian translation of MeSH.
- Search can look up terms, source definitions and literal occurrences without merging MeSH
  identities. Homonyms keep separate `ruwikt.*` ids; an older remote catalog cannot drop the bundled
  verified entries.
- Reconstruction adds missing cascade lookup indexes. Compiled aliases and compact projections cache
  per core revision. The reader requests the selected document before the full navigation catalog.

The application reuses the verified discovery corpus. SQL/content-pack schema remains 2; installed
packs, source identifiers, bookmarks and anchors are unchanged. Dictionary packs are optional gzip
modules from `terminology-ru-2026.9.16` and require this app version. This is a debug-signed
engineering prerelease; physical-device and clinical qualification remain outstanding.

## [0.6.38] - 2026-09-11

- Patient selectors in calculators and assessments unlock the vault inline and support name-only
  patient creation. Unlocking keeps unbound inputs; locking clears patient-bound fields. Calculators
  record schema-declared measurements without inventing a birth date from age.
- Patient avatars store an emoji or a locally re-encoded photo with the vault snapshot. Lists show
  initials when unset; existing profiles need no migration.
- Search dropdown rows align selection, download, count and expansion. All Sources uses a books icon,
  and opening the menu does not steal focus. Medication groups use ATC membership and declared
  specialties rather than inferred indications.
- Downloadable module indexes accept gzip transport with separate archive and decoded checksums.
  Existing uncompressed catalogs remain valid; this release does not republish module URLs.
- Touch file/folder drags show an icon/title preview. Reader backdrop dismissal no longer activates
  outline swipe or the content behind it.
- Android requests the highest supported refresh rate at the current resolution; the OS still applies
  battery, thermal and vendor limits.
- Preparation recovers scanned pages in mixed native-text PDFs and treats GRLS group names that
  differ only by case as the same identity.

The application reuses the verified discovery corpus. SQL/content-pack schema remains 2; installed
packs, source identifiers, bookmarks and anchors are unchanged. Gzip is optional for newly published
module indexes and requires this app version. This is a debug-signed engineering prerelease;
physical-device and clinical qualification remain outstanding.

## [0.6.37] - 2026-09-08

- Search, personal files and settings remain independently available while the medical core loads.
  Compact navigation restores personal routes and provides consistent returns to the file catalog.
- Unified search includes source and tool catalogs, content-kind filters, specialty tags, history,
  relationship maps and section downloads through the shared queue.
- Corrected four immutable tool-pack versions and regenerated their downloadable artifacts.
  Superseded failed downloads no longer leave an attention badge after a successful update.
  A local/GitHub source switch is available only on the development server.
- Source readers render Markdown tables and use more precise document links. Reader navigation,
  sticky headings, loading layouts and search-history controls have been refined.
- The ECG photo editor supports reviewing regions and measurement points with an A4 report.
- Browser search uses compact projections and a repacked discovery database with 64 KiB SQLite
  pages to reduce OPFS reads. Android retains its existing verified corpus download.

SQL/content-pack schema remains 2. SQLite layout migration 008 changes physical page layout only;
source identifiers, bookmarks and anchors are preserved. The four tool packs upgrade through new
versions, retaining prior installed versions. This is a debug-signed engineering prerelease;
physical-device and clinical qualification remain outstanding.

## [0.6.36] - 2026-09-07

- First-launch core download is a full-screen setup step without bottom navigation, including
  download progress and retry. Loading an installed core still exposes calculators and assessments.
- Restored viewport-sized startup layout and reserved navigation space only where navigation is
  visible. Early tool navigation survives core initialization.

The application reuses the verified discovery corpus. SQL/content-pack schema remains 2;
installed packs, source identifiers, bookmarks and anchors are unchanged. This is a debug-signed
engineering prerelease; physical-device and clinical qualification remain outstanding.

## [0.6.35] - 2026-09-07

- Android startup no longer stalls on a Capacitor plugin proxy or exhausts the Java heap while
  loading the full document catalog. Composition validates identities; search uses compact metadata;
  full catalog reads are paged and inline links load after search results appear.
- Browser OPFS uses the same compact identity/search projections through its existing worker owner,
  avoiding full-catalog transfers on startup and the search path.
- Android uses bundled FTS5 and system downloads. A shared persistent queue tracks core, modules,
  images, ECG, speech, models and APKs; Settings shows transfer, verification, installation and retry.
- Navigation, built-in calculators and the download queue remain accessible while the core opens.
  Verified installation, exact package membership, source aliases and document anchors are preserved.
- Fixed TypeScript and Android test compilation, native plugin registration and completed ECG
  progress callbacks. Real-core Android launch/search and browser lifecycle regressions now pass.

The application reuses the existing verified discovery corpus; SQL/content-pack schema remains 2.
This is a debug-signed engineering prerelease. Emulator qualification passed; physical-device,
process-eviction, production-signing and clinical qualification remain outstanding.

## [0.6.34] - 2026-09-06

- Android downloads the verified core at first launch with visible progress; the APK excludes
  the core, full medication companion and reference illustrations to stay below 150 MiB.
- Illustration downloads support cancellation and reuse of verified files for offline reading.
- ECG recognition installs both components with one action; the PTB-XL download uses a working mirror.
- Content downloads use the correct Android URLs, retry failed queued items, and show bulk/section
  progress. Unavailable document cards offer their exact package download.
- Source previews avoid visible app chrome, keep source actions sticky, and improve dark-theme
  contrast. Navigation and download feedback and backdrop blur are restored.
- Eight registration summaries identify the GRLS price-limit section explicitly.

All 770 existing catalog artifacts remain available, including experimental packages with unchanged
review status. Schema version 2, source identifiers, evidence links and anchors are preserved.
This is a debug-signed engineering prerelease; physical-device and clinical qualification remain open.

## [0.6.33] - 2026-09-05

- All 770 catalog package artifacts are included in release archives, including experimental
  medication and growth-tool packs; their preview/review status is preserved.
- The bundled catalog previews all 69 downloadable calculators and assessments before installation.
- Package auto-updates move to Settings; bulk download confirms the total installed size.
- Disease cards, source-linked definitions, reference illustrations, large knowledge graphs,
  document readers, notes and schema-driven tools include the current workspace improvements.
- Android APK cancellation survives a concurrent network failure instead of scheduling a new download.
- The discovery core is restored from a checksum-verified compressed artifact for GitHub's file limit.

SQL/content-pack schema remains version 2; existing identifiers and anchors are preserved.
This is a debug-signed engineering prerelease. Unreviewed content is included explicitly;
clinical qualification and physical-device testing remain outstanding. Private source libraries
and model weights are excluded from the application and knowledge-package archives.

## [0.6.32] - 2026-09-02

### Added

- Lightweight `core.db` discovery index with medication names, disease aliases, clinical keywords
  and download pointers; full medication instructions remain separate downloadable content.
- Custom patient questionnaires, longitudinal observations, patient-vault controls and reusable
  note templates; pediatric feeding tools and experimental ECG photo/numeric workflows.
- Spreadsheet reading, expanded medical-image printing and separately downloadable EPUB examples.

### Changed

- Medication search handles INN, brands, forms, routes, common misspellings and colloquial liquid
  forms; related source documents remain accessible from medication cards.
- SQLite composition uses bulk transfer, deferred indexing, module checkpoints and resumable final
  validation. Full local medication builds are not bundled with the application release.
- Release jobs preserve the verified discovery core instead of replacing it with pilot fixtures.
- Qualification references now mark order 206n superseded and order 436n active from 1 September 2026.

### Fixed

- Reduced NIfTI 3D rendering cost on mobile and kept medical-image controls below the native status bar.
- Prevented native APK updates from reusing stale service-worker bundles.
- Removed quadratic FTS identity validation while retaining missing, duplicate and orphan checks.
- Kept medication title boosts from displacing relevant legal sections in regulatory search.

### Release boundaries

- SQL/content-pack schema remains version 2. Patient data, private corpora and model weights are
  not committed; no source databases are rebuilt or removed as part of application publication.
- This remains a debug-signed engineering prerelease, without clinical or physical-device qualification.

## [0.6.31] - 2026-08-27

### Added

- Fullscreen DICOM and NIfTI viewer with bundled CT/MRI examples, multiplanar and 3D views,
  study metadata, per-slice annotations, undo/redo, contrast controls, and floating-window support.
- Personal files support archive extraction, folder drag-and-drop, native sharing/download, richer
  thumbnails, editable text documents, notes-library synchronization, and image-to-PDF export.

### Changed

- Files, notes, document readers, module catalogs, and model settings use denser responsive layouts,
  unified controls, improved dark-theme contrast, and mobile-safe toolbars.
- Regulatory and reference collections open directly as searchable document lists with per-document
  actions, accurate section/document counts, adaptive grids, and visible download progress.
- Markdown editing and rendering now share the notes editor experience, including GFM-compatible
  HTML, slash commands, full-page search, explicit drafts, and reliable navigation state.

### Fixed

- OPFS access-handle serialization prevents concurrent SQLite opens from failing module downloads.
- Medication search prioritizes exact and prefix name matches; Whisper downloads retry transient
  network failures without regressing progress.
- RTF/EPUB/FB2 decoding, reader lazy-loading, document TOC anchors, native share fallback, print
  output, file context menus, and note draft persistence were corrected.

## [0.6.30] - 2026-08-20

### Added

- Experimental module downloads can be enabled explicitly in Settings; preview medication,
  calculator, and assessment packs remain hidden until enabled.
- Personal library folders support move, rename, delete, drag-and-drop, and themed context menus.
- Notes have a fullscreen Markdown/LaTeX editor with preview, images, autosave, and document mentions.
- MiniMed icon pack v2 supplies Android adaptive, monochrome and legacy icons, the iOS icon, web
  favicons, and PWA maskable icons from one hash-verified prepared pack.

### Changed

- Personal documents use sanitized Markdown preview, broader Office/book/image extraction, lazy PDF
  page rendering, and one prioritized OCR queue.
- Search history and document outline gestures share one horizontal gesture implementation; reader
  outline transitions and end-of-document tracking are smoother.
- Calculator inputs honor numeric metadata, while saved calculator and questionnaire results retain
  compact schema snapshots and source links.

### Fixed

- Precompiled SQLite packs are no longer schema-mutated during browser initialization; legacy packs
  without tool tables stay readable instead of failing startup with `SQLITE_NOMEM`.
- Browser sqlite-wasm no longer opens the local Allmed `medications.db` (~421 MB) on the shared
  main-thread heap. That pack runs in a dedicated OPFS worker; if it still hits SQLITE_NOMEM, boot
  continues without the drug catalog instead of failing the splash screen.
- Update checks now distinguish production, DEV, latest-version, and visible in-progress states.
- Production builds install bundled medication, calculator, and assessment databases by default.
- PDF.js loads local WASM/font/map assets, releases its loading tasks, bounds page memory, and avoids
  parallel OCR/render spikes.
- Document TOC swipes no longer jump the layout, and assessment subpage navigation is centered.

## [0.6.29] - 2026-08-19

### Added

- The search-home menu can show a same-height «Доступно обновление» pill; tapping it opens Settings
  and hides that version until a newer one is offered.
- The document media viewer has a 100% control between − and + that restores 1× zoom.
- Leaving a questionnaire and opening the same test again restores the latest incomplete draft.

### Changed

- The bottom nav is portaled to `document.body` and uses a locked `--nav-safe-bottom` inset so it
  does not jump during route changes. Settings hides «Проверить» while an APK downloads and the
  apply button shows `Загрузка N%`.
- Regulatory laws, search, and medications sticky chrome keep status-bar blur under header controls;
  the laws sub-route no longer paints a solid paper block over the status bar.
- Official and user document readers extend the folder surface under the floating bottom nav.

### Fixed

- Zoomed tables and images in the media viewer could not be scrolled far enough left to see the full
  scaled content.
- «Куда вернуться» destination cards stretched to the full height of the mobile sheet.

## [0.6.28] - 2026-08-19

### Changed

- Native print preview uses the document circle Back/Share header. Android Share opens the system
  share sheet instead of a no-op WebView `navigator.share` / `window.print()` fallback.

## [0.6.27] - 2026-08-19

### Added

- Published tool packs install at boot so assessments and calculators are available without a manual
  download; mapped empty specialties say the pack is not loaded instead of «появятся позже».
- Diagnosis brain-download fills green with local-model download progress; clinical full-text install
  progress shows as a percent in the reader button.
- Document media viewer zoom controls; in-text table/image pinch-zoom uses an opaque fill, dimmed
  lightbox, and a smooth reset on scroll or a click beside the figure.
- Regenerated launcher icons and favicons from the leather medical-wallet master.

### Changed

- Android APK updates use explicit `CapacitorHttp.get`; global CapacitorHttp fetch-patching is off so
  content-module downloads keep WebView `fetch`.
- Native print preview is one A4 sheet with fitted content, a desk background, and a tap-to-share
  control (no auto `window.print()`).
- Settings heading is back + title on one row without the in-page app icon; notes use the same
  icon + title first-level heading as tests.

### Fixed

- Large companion and tool-pack installs no longer fail with `Failed to fetch` from the global HTTP
  patch.
- Tests, calculators, and settings sat under the Android status bar; catalog and medications search
  sat too low and covered titles.
- Status-bar blur appeared instantly and could cover search fields and `/search` sticky tools.
- Bottom nav jumped when opening Tests.
- Android splash/boot first laid out between the system bars, then stretched under them.

## [0.6.26] - 2026-08-19

### Added

- A green dot on the top-left of the Settings tab marks a waiting application update.
- Settings includes an update-checker card: current version, check, and apply.

### Changed

- Applying a web update still activates the waiting service worker and reloads the page.
- Android APK updates download through `fetch` / `downloadWithRetry` (native HTTP via CapacitorHttp),
  then write the file in chunks to `LocalMedUpdate` before the system installer.

### Fixed

- Android packaging no longer fails on duplicate splash resources (`splash.xml` beside Capacitor's
  `splash.png`). The splash theme uses the paper color.

## [0.6.25] - 2026-08-18

### Added

- User documents can switch to a paper-free book-reading mode from a control above scroll-to-top.
- Pinch-zoom works on document pages (including images) without opening a preview.
- A horizontal swipe opens or hides the document outline.
- Regulatory document lists are a documents sub-route (`#/modules/documents/laws/pediatrics`) with
  in-page search, not a catalog dialog.
- Notes store and render attached questionnaire and calculator result snapshots.
- Uploaded note images keep a thumbnail for the list so returning to Notes does not decode every
  original.
- Print preview includes a second print control; on Android and iOS it uses the share sheet.
- Regenerated favicons, Settings mark, and launcher icons from the new medical-folder master.

### Changed

- Native Android draws page surfaces under a translucent status bar; sticky chrome owns `--safe-top`
  instead of sitting below a solid desk strip.
- The in-app boot screen and Android splash fill the viewport with paper.
- Local-model settings drop the extra helper copy and boxed download status; accordions use the
  Phosphor chevron.
- Questionnaire chrome matches other tool pages: back and breadcrumbs on one row, icon actions in a
  column, and a color transition when an answer is selected.
- Navigation cues are louder relative to go-back; calculator workspace forms use the full board width.
- Document tables keep full height and scroll only horizontally; printing a table closes the zoom
  overlay. The current outline section uses accent green.
- Vite and Android packaging keep `regulatory.db` / `reference.db` in the app; only huge optional
  companions stay out of CI APKs.

### Fixed

- The status bar no longer paints a solid olive overlay.
- The bottom nav no longer drops and snaps back when Capacitor briefly reports a zero inset.
- Sticky search and document chrome sat too low and overlapped page titles or list rows.
- In-document find no longer crashes on uploads with no extractable text.
- Opening Search with an existing query no longer re-runs retrieval on every navigation.
- Questionnaire options no longer overflow the right edge.
- The knowledge-graph canvas follows the dark theme instead of a light fill.
- OCR ingest retries a failed language load and times out instead of staying at 0%.

## [0.6.24] - 2026-08-18

### Changed

- JavaScript, ingest, and GitHub Actions patch/minor updates from Dependabot, with `bun.lock` and
  `uv.lock` regenerated so frozen CI installs stay in sync.

### Fixed

- GitHub Pages no longer fails when `medications.db` is missing from the matching GitHub release;
  the Android job publishes that tag after Pages starts.
- Live Pages smoke uses the bottom navigation for tests and calculators, waits for DOMContentLoaded
  instead of network idle, and does not require downloaded calculator modules.
- Android APK verification treats Info-ZIP warning exit code 1 as success so aligned APKs can finish
  corpus checks, and it fails with a clear error when `core-demo.db` is missing.
- Android packaging ignores companion database filenames instead of every `*.db` file, so the bundled
  core pack is actually present in the APK. aapt `!` only silences skip warnings and cannot keep
  `core-demo.db` after a blanket database ignore.

## [0.6.23] - 2026-08-18

### Added

- In-document find lives in the reader header: exact match, worker search, previous/next, `1/N` or
  `0/0`, and Back becomes × to close find.
- Large local `medications.db` opens through OPFS SAH (and a dedicated worker when the window thread
  lacks sync access handles) instead of deserializing into the SQLite WASM heap.
- Document-catalog overview cards show live document counts plus size, not pack fractions such as
  `0/1`.
- Medication catalog cards open the official document reader; legacy `medications/<registration>`
  hashes redirect there.
- Regenerated app icon, favicons, and launcher mipmaps from `branding/app-icon-source.png`.

### Changed

- Packaged companion modules and local tool packs are treated as already installed at boot.
- Assessment response cards hide the radio; the score is a background numeral and long labels scroll
  inside the card.
- Download progress for active packs stays on the Settings tab pie and the nav indicator.

### Fixed

- In-document find no longer retriggers after it finishes, which had blocked scrolling and kept the
  spinner twitching.
- An optional medications pack with a truncated OPFS copy no longer fails boot on a missing schema
  version.
- Document assessment links rebuild after downloaded questionnaires are registered, instead of
  staying empty from the first import.

## [0.6.22] - 2026-08-18

### Added

- Moved Hadlock gestational-age-by-biometry into the obstetrics-gynecology tool module schema pack,
  including optional BPD/HC/AC/FL inputs and a `present()` expression helper.
- Full-document pages show chrome and outline immediately with a paper loader, plus a back arrow.

### Changed

- Search stays on the Web Worker after content modules are installed.
- Dark theme uses surface tokens for document outline, chrome, spinner overlay, search history,
  search scopes, and example chips; the bottom-nav bubble is pale so the active icon stays readable.
- Tablet-width page headers share the board measure; module installed badges sit inside card padding;
  root-tab transitions no longer leave a split page when sticky chrome meets a scroll offset.

## [0.6.21] - 2026-08-16

### Added

- Added downloadable tool modules `minimed.tools.neonatology.ru`, `minimed.tools.gastroenterology.ru`, and
  `minimed.tools.core-clinical.ru` with validated calculator metadata, source links, and offline installables.

### Changed

- Updated release artifacts to publish new calculator modules (`core-clinical`, `gastroenterology`, `neonatology`).

### Technical

- Added tool-module ingestion and install-path plumbing (`004_tools.sql`, `medbase build-tool-module`, and runtime/schema
  bindings) to keep downloaded calculators in the same offline module framework as documents.

## [0.6.20] - 2026-08-16

### Added

- Kept interim version cadence and updated release metadata root source (`release.json`) for an intermediate public prerelease train.


## [0.6.17] - 2026-08-13

### Changed

- Narrowed the optional local search assistant to query understanding and a short H/M/L relevance
  pass over already-retrieved sources. Removed the slow citation/dose extraction completion and its
  clinical-output UI; deterministic search still renders immediately and remains the fallback.

## [0.6.16] - 2026-08-13

### Added

- Added a native `llama.cpp` inference runtime for Android (NDK/CMake build, JNI bridge, Capacitor
  plugin), so the local model runs as real compiled ARM64 code instead of only through the browser
  WebAssembly path — same GGUF artifacts, native speed. An earlier attempt at native inference via the
  Cactus Compute SDK was rolled back after discovering it cannot load MiniMed's own GGUF models.
- The diagnosis search's local-model step is now progressive: deterministic results render immediately,
  and the model's reordering (a fast relevance pass, followed by the existing citation-checked rerank)
  is applied in place afterward, with a status toast and placeholder row while it works. Previously the
  whole search waited on the model before showing anything.
- Added a toggle next to the search buttons to turn the local-model step off entirely for diagnosis
  search, falling back to plain deterministic search.

### Changed

- Trimmed the bundled local-model catalog to the two Russian-tuned candidates (Vikhr Qwen 2.5 0.5B,
  QVikhr 3 1.7B); the generic Qwen3/Gemma/Llama control models showed no advantage over them and added
  maintenance weight without benefit.
- Improved medication-name search so an exact or full-title match ranks first instead of a similarly
  named but less relevant drug, and removed a redundant clinical-analysis pass that slowed down
  medication-scope search.

### Fixed

- Fixed the local-model download page's layout during the download/loading state and low-contrast
  buttons in dark theme.
- Fixed the local-model status banner rendering above the entire search form instead of between the
  form and results.

## [0.6.15] - 2026-08-12

### Added

- Added a declarative calculator schema (`packages/contracts/calculator-schema.ts`) with a safe,
  hand-rolled expression language (no `eval`/`new Function`) so calculators can be authored as data —
  including date arithmetic, assertions, and threshold interpretations. Migrated 13 calculators
  (Mosteller BSA, CKD-EPI, Schwartz, Holliday-Segar, and 9 obstetric calculators) onto it, rendered by
  one generic schema-driven form.
- Published the `minimed.reference.pediatrics.ru` content module (WHO growth/BMI/BP references, adult
  and pediatric eGFR reference sheets, the Order No. 330 standard-diet system, and 6 Pevzner diet
  tables), with print/share support and explicit bidirectional cross-links between diet tables and the
  standard-diet system.

### Fixed

- Fixed a "Duplicate active content-pack ID" error when installing the reference module: a stale
  built-in module-id guard let the bundled and downloaded copies of the same content mount twice.
- Fixed navigating between the app's 5 main sections (documents, calculators, assessments, notes,
  search) discarding the open sub-page, scroll position, and in-progress calculator/questionnaire
  input; each section's own hash-routing no longer reacts to another section's navigation.
- Fixed a severe scroll stall on the medication list and the "Ядро" document library: both were
  rendering their full (~4,700 / ~4,800 item) lists unvirtualized behind a `hidden` toggle, which
  forced a full relayout on every return visit. Both now use windowed virtualization, and the "Ядро"
  document browser is a real page instead of a modal.
- Fixed several UI issues in the medications/modules reader surfaces: raw content-pack IDs leaking into
  document titles, a redundant "Карточка препарата" section duplicating the medication name, oversized
  outer margins on the medication reader card, and a toast close button positioned on the wrong side
  without theme styling.
- Improved the root-navigation transition so the outgoing section visibly slides away under the
  incoming one instead of the incoming section fading in over empty space.

## [0.6.10] - 2026-07-29

### Added

- Added a bundled `medications.db` vertical pilot for Miramistin with its current GRLS registration,
  official package variants, complete patient leaflet, medication catalog, product route, source
  reader, and medication-scoped search.
- Added a reproducible CLI tester-box that evaluates 20 synthetic clinician cases against the full
  structured recommendation snapshot and records retrieval, model output, latency, and contract
  validation.
- Added light, medium, and heavy WebView haptics without another native plugin.

### Changed

- Reconstructed document lists from preserved PDF layout markers, kept the outline control in the
  reader header, tracked the active section, and pinned the current heading while reading.
- Improved medication intent ranking so indication and administration queries prefer the full
  instruction and relevant treatment sections over registry identity cards.
- Reworked primary navigation into horizontal viewport transitions with an interactive fixed bottom
  bar and a serial queue for rapid tab changes.
- Replaced the mixed document overview with five explicit sections: medications, norms and
  calculations, laws and regulations, clinical recommendations, and core.
- Added scrollbar-free horizontal controls for search modes, examples, and note images; search
  history can also open from an edge swipe.
- Matched Android status-bar icon contrast to the device theme while keeping the application
  background behind the system bar.

### Verification boundary

- `medications.db` remains a one-drug pipeline proof without normalized dosing facts, ATC coverage,
  or a complete Russian medication corpus.
- The tested sub-4B local models did not demonstrate sufficient grounded clinical-answer quality.
- This remains a debug-signed engineering prerelease, not a production-signed medical device.

## [0.6.9] - 2026-07-28

### Changed

- Rebuilt the document download queue around one persistent runtime: transient failures now release
  their slot before automatic retry, catalog refreshes no longer orphan active work, and the manager
  shows real queue/offline/error states with retry and cancellation controls.
- Restored native browser scrolling for pages and download lists; OverlayScrollbars is limited to
  the two compact horizontal search strips.
- Corrected thematic module checksums, removed duplicate download errors, and aligned the notes
  create/scroll controls.
- Moved search modes above the query field, kept horizontal scrollbars visible without edge
  gradients, shifted hover motion to full result groups, and added confirmed red module deletion plus
  open-book actions.
- Merged the legacy clinical-pediatrics entry into clinical recommendations, exposed all 21 sections
  immediately, hid completed progress bars, and stopped category removal from appearing as a stuck
  zero-percent download while search reconnects; installed module cards now use a green outline
  without replacing their normal paper background.
- Added bottom-navigation clearance to search, knowledge-base, and notes pages.
- Refined record editing with header-level tags and deletion, row-based reminder controls, a
  drag-and-drop image tray, related-source cards, and an unsaved-changes guard.
- Removed result-group tilt and moved record hover feedback from its inner button to the whole row.
- Full-recommendation actions now download the matching JSON module in place and replace the open
  summary with the connected full document instead of leaving the reader for the catalog.

## [0.6.8] - 2026-07-28

### Changed

- Android now applies the system-bar safe area on every route and uses native Back for dialogs,
  drawers, nested routes, root navigation, and app minimization instead of closing unexpectedly.
- The app initializes one OverlayScrollbars-owned page scroller immediately, removes mobile edge
  gutters, aligns floating controls, and animates the search-history drawer in both directions.
- Note reminders request system-notification permission automatically when saved, and selected
  images show a preview before they are stored in IndexedDB.
- Clinical summaries identify themselves as recommendation extracts, point to full-version
  installation, and the reader adds search highlighting, active contents headings, a mobile contents
  drawer, and duplicate-heading suppression.
- The exact lower-right-abdominal-pain query is a retrieval benchmark and ranks acute appendicitis
  before urinary-tract infection in the bundled corpus.

## [0.6.7] - 2026-07-28

### Changed

- Added a dedicated 1200×630 Open Graph preview and social metadata to the public website.

## [0.6.6] - 2026-07-28

### Added

- Added opt-in note reminder notifications: native Android scheduling works without a server, while
  browser notifications deliberately require an open MiniMed tab.
- Added device-local note image attachments stored as base64 in IndexedDB.

### Changed

- Release tags, APK names/URLs, UI version labels, Android version metadata, and the release workflow
  now derive from one root release file.

## [0.6.4] - 2026-07-28

### Changed

- Search examples and modes use compact horizontal scrolling, clearer dark-theme states, and shared
  reusable controls; cards, buttons, and fields now have consistent hover and focus feedback.
- Document collections use two-column drilldowns, clearer release-state colors, inspectable module
  contents, and card-local download error details.
- Notes use shared deletion confirmation and clearer record metadata, while the landing page reflects
  the current structured 744-recommendation catalog and offline workflow.
- The application uses a single OverlayScrollbars-owned page scrollbar without a duplicate native
  scrollbar or reserved gutter.

### Verification boundary

- Deterministic local retrieval remains available without the model, network, or downloaded modules.
- This remains a debug-signed engineering prerelease rather than a production-signed medical device.

## [0.6.3] - 2026-07-28

### Changed

- Search mode selection now lives inside the composer; mode-specific examples scroll horizontally,
  the idle composer is centered, and active searches move smoothly to the top.
- The interface follows the device light/dark theme, uses a shared compact page width, and adds
  directional animation between primary routes.
- Personal notes use two-column paper cards, nested record editors, reminders, a first-run colleague
  note, expanding text fields, and accessible deletion confirmation.
- The knowledge-base and model screens use compact drilldown layouts, clearer installed/download
  states, simplified technical information, and direct GitHub/APK links.
- Up to three document modules download concurrently while additional modules stay queued; the local
  model uses an independent reserved download slot.
- Browser application updates wait for explicit approval before activating the new service worker.

### Verification boundary

- Deterministic local retrieval remains available without the model, network, or downloaded modules.
- This remains a debug-signed engineering prerelease rather than a production-signed medical device.

## [0.6.2] - 2026-07-27

### Changed

- Search history restores its source mode, can replay current-session cached results immediately, and
  refreshes them in the background.
- Personal notes use a responsive sticker grid with separate card and dated-record dialogs; source
  suggestions are worker-enriched and hidden when they are not relevant.
- Document collections use nested routes, compact back navigation, up to three columns, and explicit
  download, progress, installed, and delete icons.
- Model selection reports when it is waiting behind active content downloads.
- Clinical snapshot downloads keep their published GitHub Release URLs.

### Verification boundary

- Deterministic search remains the source of candidates both with and without a ready local model.

## [0.6.1] - 2026-07-27

### Changed

- Search now requires an available source mode before the query field appears, and collapsed results
  show document headers only.
- Source readers use document titles, render OCR bullets cleanly, keep narrow layouts contained, and
  make detected medical references searchable.
- Notes use a sticker-style grid with a floating create button and focused creation dialog.
- Content downloads retry temporary HTTP 404 responses automatically and use a compact left-side
  progress control.
- Local-model setup is user-initiated, device performance probing runs in a Worker, and the core
  status screen reports only the local document count.
- Browser builds link to GitHub and the 0.6.1 Android APK.

### Verification boundary

- Deterministic search remains the source of candidates both with and without a ready local model.

## [0.6.0] - 2026-07-27

### Added

- Official Ministry structured-JSON ingestion for all clinical recommendations, preserving headings,
  table cells/spans, and embedded figures in one offline SQLite file per recommendation.
- Automatic search-scope detection, worker-based retrieval, virtualized results, deep document
  browsing, resilient bulk downloads/updates, and device-local patient notes with reminders.

### Changed

- Clinical module versions use the `0.6.0-json.*` line and replace installed `0.5.0-snapshot.*`
  versions through the existing verified background-update and rollback lifecycle.
- Clinical recommendation downloads no longer include original PDF archives or raw JSON.
- The document reader renders validated structured tables and images without injecting source HTML.
- The 744-module snapshot is published as `clinical-json-2026.07.27-13991c1feee5`.

### Verification boundary

- Deterministic search remains available offline without a local model or network.
- Personal notes remain device-local notebook data, not an electronic medical record.

## [0.5.1] - 2026-07-24

### Changed

- Unified knowledge base and document library into one screen with installed/download tabs.
- Model download indicator moved above settings; toast removed; dismissible progress badge.
- Settings show model and module download status; search clear button is red with trash icon.
- Document overlay respects mobile status-bar safe area; registry drug cards show INN first.
- Module catalog stale-remote warning only when remote is strictly older than bundled.

## [0.5.0-alpha.1] - 2026-07-24

### Added

- Searchable individual clinical-recommendation modules with category filtering, one-document
  installation, category installation, checksummed snapshots, and offline rollback.
- A mirrored 744-document Ministry catalog: 723 text-layer recommendations build into searchable
  SQLite modules and 21 scan-only documents remain explicitly blocked for OCR.
- Source-bounded local-model query planning, reranking, diagnostic candidates, dose extraction,
  citations, and deterministic fallback.
- Full official medication and clinical inventories, Russian abbreviation expansion, and
  source-preserving ingestion/update tooling.

### Changed

- Android and workspace packages are aligned to `0.5.0-alpha.1`; Android uses build number 13.
- The knowledge-base UI supports recommendation search and category/individual module downloads.
- GitHub dataset snapshots retain unavailable source documents without presenting them as
  searchable content.

### Verification boundary

- The APK remains debug-signed and embeds the verified 15-document starter pack; large clinical
  modules are downloaded separately and remain local after installation.
- Twenty-one scanned recommendations require OCR, and local-model clinical quality still requires
  clinician review and physical-device evaluation.

## [0.3.3] - 2026-07-22

### Added

- An optional local-model startup layer with a validated six-model catalog, automatic device-fit
  selection, cached viability benchmarks, failure cooldown, one smaller-model fallback, and manual
  controls on the System page.
- Russian-first Vikhr and QVikhr candidates alongside Qwen, Gemma, and Llama comparison models, with
  explicit licence handling, immutable artifact metadata, and configurable mirror/upstream endpoints.
- Browser and Android-WebView GGUF loading through a CPU/WebAssembly wllama adapter, plus a passive
  bottom status toast that never blocks deterministic SQLite search.
- A scheduled/manual real-model CI smoke lane that verifies the compact Vikhr and Qwen artifacts by
  SHA-256 and requires valid structured Russian output.
- Persistent installed-module registry metadata with deterministic snapshots, restart rehydration,
  immutable version/source-set validation, rollback history, and transactional recovery after failed
  storage writes.

### Changed

- Workspace packages, Android application version, public-pilot pack, regulatory pack, and APK-only
  release workflow are aligned to 0.3.3; Android uses build number 11.
- Local-model selection no longer awards a WebGPU bonus to wllama: the implemented browser/WebView path
  is explicitly CPU-only. GPU and NPU acceleration remain a native LiteRT-LM follow-up.

### Verification boundary

- Model output is not used for diagnosis, treatment, retrieval ranking, or generated clinical answers in
  this release. Deterministic retrieval and safety behavior remain authoritative.
- The APK does not bundle model weights. Models are resolved after startup through the validated catalog
  and configured immutable or upstream artifact endpoints.
- Native Android GPU/NPU execution, streaming artifact installation, physical-device model qualification,
  and source-grounded clinical orchestration remain follow-up work.

## [0.3.2] - 2026-07-22

### Added

- A modular-content foundation with a validated GitHub catalog, multi-store routing, rollback records,
  and a portable atomic installer state machine.
- A searchable document archive, direct document opening, readable medical-domain map, sticky document
  reader, and local document filtering.
- A versioned Russian symptom-expression lexicon covering abdominal distension, respiratory wording,
  urinary symptoms, and neuroinfection-related signs.
- Non-blocking clinical clarifications for ambiguous neuroinfection queries, dedicated
  next-diagnostics and differential branches, and 500 ms debounced search.
- Local medical glyphs, passive module-update badges, compact progressive search results,
  exact-fragment source reading, surrounding-context expansion, and scroll-to-top navigation.

### Changed

- Search results show one best fragment per document first; additional matches, surrounding context,
  and the complete document are opened progressively.
- Current medication remains visible as patient context but no longer acts as a diagnostic symptom in
  patient-case retrieval.
- Workspace packages, Android application version, public-pilot pack, regulatory pack, and APK-only
  release workflow are aligned to 0.3.2; Android uses build number 10.
- Module updates never interrupt the clinical search flow; availability is indicated only on the
  Modules icon and page.

### Verification boundary

- The portable installer is tested with injected downloader, staging, validator, registry, and rollback
  adapters; real Android/iOS filesystem downloads and WorkManager notifications remain a later slice.
- The application still embeds the existing 15-document pilot pack. Full extracted recommendations,
  structured tables, source PDFs, and dedicated medication cards remain planned modular artifacts.
- The query parser and retrieval are deterministic and source-grounded. A local neural reranker or
  generative model is not included in this release.

## [0.3.1] - 2026-07-21

### Added

- A provenance-labelled 193-record clinical-query benchmark with Russian-first intent, source-grounded retrieval, and 12 safety/workflow contract overlays.
- A separate Russian regulatory pilot containing current orders 192н and 211н, superseded order 302н, and current-versus-historical retrieval gates.
- Rights-aware collection manifests for supported HTTPS, local, manual, and licensed vendor drug
  exports, including checksums, cache provenance, and separate offline-storage, derivative-processing,
  and redistribution permissions.
- A manual ChatGPT enrichment handoff that exports exact source chunks, imports evidence-backed
  proposals as `proposed`, records missing medical fields as review tasks, and requires an identified
  human reviewer before facts, relations, or document links become searchable.
- A relational SQLite knowledge layer for entities, medicine profiles, typed clinical facts, weighted
  relations, exact evidence, document links, editorial tasks, and a reviewed-only structured FTS
  index.
- A profile-driven Russian query-intent classifier for diagnostic cases, treatment requests,
  medication lookup, disease reference, care guidance, administrative reference, mixed requests,
  and unknown queries.
- Regression coverage for the thirteen Russian search examples collected during design, preserving
  their original wording and misspellings.

### Changed

- Android and iOS application versions, workspace packages, and release content packs are aligned to 0.3.1.
- The APK-only public-pilot workflow is the single release path; the obsolete synthetic full-release workflow is removed.
- Reviewed structured knowledge can extend existing chunk FTS and vector projections while original
  source text, source spans, and stable anchors remain unchanged.
- Medication identity reconciliation now uses concept level, INN, form, route, strength,
  registration identifiers, and external IDs instead of merging medicines by display name alone.
- ChatGPT task export fails closed for non-synthetic sources unless explicit derivative-processing
  permission and a reviewed licence/terms identifier are present in source metadata.

### Verification boundary

- The release APK embeds the 15-document Russian clinical/medication pack. The separate regulatory pack is built and benchmarked in release CI but is not installed in the APK until multi-pack lifecycle support is implemented.
- No licensed medical source data, Allmed content, patient data, model output, or API credentials are
  committed. The checked-in material implements and tests the ingestion, review, graph, and retrieval
  contracts only.
- Dedicated runtime drug-card queries and UI remain a later vertical slice; this change exposes
  reviewed knowledge through the existing local FTS/vector retrieval path and stores the complete
  structured graph in the offline SQLite pack.

## [0.3.0-alpha.1] - 2026-07-18

### Added

- Versioned embedding profiles and compact signed-int8 vectors stored per searchable chunk.
- Deterministic cross-language feature-hash profile for exercising the complete local semantic
  pipeline without presenting it as a neural medical model.
- `lexical`, `semantic`, `hybrid`, and automatic retrieval modes with explicit diagnostics and
  lexical fallback.
- Exact cosine vector search in memory, SQLite WASM, Android SQLite, and iOS SQLite.
- Hybrid score fusion, per-result lexical/semantic evidence, profile compatibility checks, and
  semantic-path benchmark coverage.
- Native Capacitor vector-search contract and regression tests for profile loading, int8 transport,
  and source-record hydration.

### Changed

- Demo content packs use schema version 2 and include one precomputed vector for every chunk.
- The application exposes the active retrieval route as `FTS5 + VECTOR` and the technical panel
  shows profile, fallback, and score information.
- Repository verification runs isolated phases with explicit timeouts instead of one opaque nested
  command chain.
- Android and iOS application versions are aligned to the `0.3.0-alpha.1` source milestone.

### Verification boundary

- Formatting, TypeScript/Astro checks, 29 Vitest tests, strict Python checks, 13 Python tests,
  deterministic content compilation, production builds, real-Chromium E2E, retrieval benchmarks,
  native bridge parity, peer checks, and secret scanning pass in the development environment.
- The feature-hash profile validates mechanics only. Neural retrieval quality, real clinical
  recommendations, native binary builds, and physical-device performance remain separate exit
  criteria.

## [0.2.2] - 2026-07-17

### Added

- Private source registry and atomic `medbase prepare` workspace.
- Text-layer PDF, UTF-8 TXT/OCR, and Markdown extraction paths.
- Repeated header/footer and page-number removal, heading/list/table candidates, low-text warnings,
  and extraction quality reports.
- Hidden page/block or line provenance markers compiled into chunk metadata and page ranges.
- Raw-source SHA-256 propagation into document versions.
- Generated multi-page PDF, path traversal, TXT provenance, and end-to-end private-pack tests.
- Private corpus template and authoring documentation.

### Changed

- Markdown sources can explicitly distinguish synthetic fixtures from imported source material.
- Demo fixtures now declare `synthetic_fixture: true`; generated pack checksum was refreshed.
- Workspace and native application versions are aligned to 0.2.2.

### Verification boundary

- Python formatter/linter, strict Pyright, 11 ingestion tests, deterministic pack build, SQLite
  integrity, native source checks, and checksum parity pass.
- Exact 0.2.2 JavaScript build/test suite, physical mobile builds, and real recommendation parsing
  remain recipient-machine/pilot checks.

## [0.2.1] - 2026-07-17

### Added

- `CapacitorMedicalStore`, a portable adapter that implements the existing `MedicalStore` contract.
- Local Android and iOS `LocalMedDatabase` plugins for read-only packaged SQLite access.
- Checksum-addressed installation into private app storage, integrity probing, FTS5 probing, and
  interrupted-update recovery.
- Automatic native-to-WASM fallback during application composition.
- Storage backend and persistence diagnostics on the System screen.
- Native bridge contract tests, source-registration checks, and a physical-device smoke protocol.

### Changed

- Mobile composition now prefers persistent native SQLite instead of always deserializing the pack
  into WebView memory.
- Workspace and native application versions are aligned to 0.2.1.

### Verification boundary

- Source-level TypeScript, Swift, Java, checksum, Python, and schema checks pass in the handoff
  environment.
- Android/iOS compilation and physical-device persistence remain unverified until the recipient
  runs the documented native smoke suite.

## [0.2.0] - 2026-07-17

### Added

- Deterministic long-case analyzer for age, sex, duration, temperature, measurements,
  investigations, medications, locations, epidemiology, explicit negations, and uncertainty.
- Source-linked query facts, missing-field suggestions, and multiple explainable lexical branches.
- Magnitude-preserving branch fusion with a rank-1 clinical-case regression suite.
- Direct loading of precompiled SQLite content packs in the browser runtime.
- Local bookmarks, richer source navigation, and branch/category diagnostics.
- Archive-folder and paper visual language for the application and landing page.
- Five long clinical-case benchmark fixtures in addition to the compact lexical benchmark.

### Changed

- Browser composition now treats JSON seed loading as a recovery fallback rather than the primary
  content-pack path.
- Core capability now reports deterministic local case extraction as available.
- Search ranking caps weak cross-branch reinforcement so strong lexical evidence remains dominant.

## [0.1.0] - 2026-07-16

### Added

- Offline-first application shell with SolidJS and Capacitor configuration.
- Typed `MedicalCore` boundary and replaceable storage/search ports.
- SQLite WASM integration with verified FTS5 support for the web demo and tests.
- Deterministic clinical-recommendation fixture builder and demo content pack.
- BM25 lexical search, Russian query normalization, aliases, snippets, anchors, and context.
- Astro landing page, GitHub workflows, agent instructions, tests, and retrieval benchmark.
