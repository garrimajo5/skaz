# D06 · границы индексов SKT, IMR и Fiendish Folio

Сверка для [#77](https://github.com/garrimajo5/skaz/issues/77) сохраняет ID и принадлежность карточек к источникам. Статусы полного текста, канонической связи и использования материалов остаются открытыми.

## Storm King’s Thunder

В цифровой выдаче 105 карточек. У 85 указан SKT, у 20 указан Monster Manual 2014. Последние сохранены со ссылками на исходные наблюдения Monster Manual. Четыре карточки Yuan-ti Malison различаются по URL.

Из 94 наблюдений dnd.su по SKT для 25 пока нет кандидата по имени. Среди карточек издателя такой кандидат отсутствует у 16. В отчёте сохранены 3 изученные группы вариантов, 6 цифровых меток вариантов великанов, 4 строки с пустым CR, 1 заголовок приложения и 2 строки, видимые только в индексе.

Cloud Giant Child имеет CR 0 и размер Medium. Отдельная карточка Young Cloud Giant имеет CR 5 и размер Huge, а её имя совпадает с наблюдением 7728. Оснований объединять две карточки по общему имени великана нет. Пустое значение CR остаётся неизвестным. [Наблюдение Young Cloud Giant](https://dnd.su/bestiary/7728-young-cloud-giant/).

Оглавление подтверждает расположение Hulking Crab, New Giant Options, Tribal Spells и Appendix D. При прямой проверке три карточки без CR перенаправили в магазин, Vaasha завершилась тайм-аутом. Состав четырёх именных карточек описан ниже. Остальные связи вариантов и точный список 22/24 ещё проверяются. Список относится к шаману и не добавляет отдельную единицу существа, его состав нужен в M4. [Оглавление SKT](https://www.dndbeyond.com/sources/dnd/skt), [официальные исправления](https://www.dndbeyond.com/sources/dnd/sae/storm-kings-thunder).

### Именные карточки штормовых великанов

На печатной странице 256 (страница 10 PDF) находится один общий блок Storm Giant и четыре именные карточки для главы 12. Издатель предлагает выдать каждому игроку копию общего блока вместе с одной именной карточкой. Nimir, Orlekto, Shaldoor и Vaasha добавляют индивидуальные навыки и сведения для отыгрыша. Все четыре строки остаются в цифровом индексе со своими URL и пустым CR. В приложении D это четыре именных дополнения к одному блоку. Число канонических единиц и эквивалентность блоку Monster Manual 2014 подлежат отдельному решению. [Официальное приложение D](https://media.wizards.com/2016/dnd/downloads/SKT_AppD.pdf#page=10).

[Машиночитаемая сверка](../catalog/skt-appendix-d-npc-composition-2014.json) хранит страницы, SHA-256 исходника и четыре связи. Скачанный PDF весит 1 497 598 байт. Для воспроизведения скачать PDF по ссылке, сверить SHA с реестром и открыть страницу 10. Разрешение в полях страницы касается копирования для домашней игры. Основание для публикации текста в СКАЗ остаётся открытым.

Полная сверка строк без CR охватывает все 22 цифровые карточки SKT. На печатных страницах 247–255 есть по два отдельных блока именованных NPC. Все 18 имён сопоставлены по точному названию с цифровой строкой SKT и исходным наблюдением 132. Страница 256 добавляет четыре именных дополнения, описанных выше. Пустой CR сохранён у всех 22 строк, печатная структура остаётся самостоятельным свидетельством. [Постраничный реестр](../catalog/skt-appendix-d-npc-index-2014.json), [официальное приложение D](https://media.wizards.com/2016/dnd/downloads/SKT_AppD.pdf).

### Базовый штормовой великан и общий блок NPC

AC 16 и 230 HP совпадают в четырёх опубликованных блоках. Для выбора версии этого недостаточно. У печатного NPC из приложения D нет CR, общего списка навыков и мировоззрения в общем блоке. Навыки и мировоззрение находятся на четырёх именных дополнениях. У SRD и отдельной Legacy-карточки есть собственные CR 13 и набор навыков. В цифровой главе Basic Rules есть мировоззрение, а полей CR и навыков в этом блоке нет. [Печатное приложение D](https://media.wizards.com/2016/dnd/downloads/SKT_AppD.pdf#page=10), [SRD 5.1, страницы 313–314](https://media.wizards.com/2023/downloads/dnd/SRD_CC_v5.1.pdf#page=313).

| Источник | Восстановление удара молнии | Заклинания |
| --- | --- | --- |
| SRD 5.1, страницы 313–314 | 5–6 на к6 | Врождённая особенность, четыре заклинания без лимита, два по три раза в сутки каждое. |
| SKT, печатное приложение D, страница 256 | Короткий или продолжительный отдых | Врождённая особенность, тот же список и пределы, что в SRD. |
| Эррата SKT, страница 256 | В поправке не указано | Действие. Feather Fall исключено, два суточных заклинания применяются по одному разу каждое. Control Weather явно занимает одно действие. |
| Глава Basic Rules (2014) | Короткий или продолжительный отдых | Совпадает с поправкой SKT по перечисленным полям заклинаний. |
| Отдельная Legacy-карточка 17026 | 5–6 на к6 | Совпадает с поправкой SKT по перечисленным полям заклинаний. |

В заголовке главы Basic Rules ссылка ведёт на карточку 17026. Значения перезарядки у двух поверхностей одного сайта различаются. Для переноса полей используй URL конкретной поверхности и издание. Поправку к заклинаниям читай как изменение одного блока с собственным указателем. [Эррата SKT](https://www.dndbeyond.com/sources/dnd/sae/storm-kings-thunder#StormGiant), [глава Basic Rules](https://www.dndbeyond.com/sources/dnd/basic-rules-2014/monster-stat-blocks-s), [карточка 17026](https://www.dndbeyond.com/monsters/17026-storm-giant).

Если при проверке восстановления выпало 5 на к6, потраченное действие по SRD снова доступно. Для печатного NPC бросок сам по себе ничего не восстанавливает. При проверке доступности ежедневных заклинаний учитываются два отдельных счётчика. Итог зависит от выбранного источника. Эти примеры предназначены для будущих тестов при выборе версии.

[Реестр границ источников](../catalog/skt-giant-source-boundaries-2014.json) сохраняет 5 представлений, 4 именных дополнения, 6 ссылок на варианты и SHA-256 семи свидетельств. У всех шести цифровых вариантов CR совпадает с соответствующей базой SRD. Для четырёх печатная страница подтверждает количество дополнительных действий. Для двух остальных это поле неизвестно. Сходство CR и ссылка между страницами не доказывают эквивалентность правил, автоматическое объединение отключено.

Для Cloud Giant исправление Monster Manual 2014, страница 154, меняет спасбросок Телосложения с +9 на +10. В базовом SRD зафиксировано +10. Для варианта SKT значение не установлено. При открытой проверке обе карточки Cloud и Fire Giant (variant), а также ссылки на главы 8 и 9 и раздел «New Giant Options» ведут в магазин. Открытая страница 246 сохраняет два фрагмента без подтверждённого родителя. [Эррата Monster Manual 2014](https://www.dndbeyond.com/sources/dnd/sae/monster-manual-2014#CloudGiant), [вариант Cloud Giant](https://www.dndbeyond.com/monsters/324263-cloud-giant-variant), [вариант Fire Giant](https://www.dndbeyond.com/monsters/324266-fire-giant-variant).

Чтобы повторить сравнение, сохрани семь открытых страниц/PDF из поля `sources` с указанными именами вне Git и выполни `python scripts/audit-skt-giant-source-boundaries-2014.py <папка> --verify` с pypdfium2. Команда сравнивает сохранённые байты и наблюдения с реестром. Если свежая HTML-выдача изменилась, запусти без `--verify` и сверяй новые поля и хэши отдельным срезом. Для PDF работают закреплённые хэши. Для зрительной проверки открой страницу 10 приложения D и страницы 313–314 SRD. Сохранённые в реестре наблюдения не дают основания публиковать текст SKT, не устанавливают эквивалентность Monster Manual и не меняют знаменатель.

### Дополнительные действия великанов

На открытой печатной странице 246 есть отдельные заголовки Frost, Hill, Stone и Storm Giants. Под ними описаны соответственно одно, одно, два и одно дополнительных действия для взрослых великанов. Это подтверждает форму четырёх вариантов в приложении C. Их цифровые карточки сохраняются по собственным URL и CR. Совпадение полного содержимого с цифровыми карточками остаётся открытым. Для Fire и Cloud Giant нужны соседние страницы: у первых двух фрагментов на странице 246 отсутствует заголовок родителя. [Официальная страница приложения C](https://media.wizards.com/2016/dnd/downloads/SKT_GiantOptions.pdf).

[Реестр вариантов](../catalog/skt-appendix-c-giant-options-2014.json) связывает все шесть цифровых строк с четырьмя подтверждёнными заголовками и двумя открытыми. Для воспроизведения скачать одностраничный PDF размером 728 068 байт, сверить SHA-256 и проверить заголовки страницы 246. Текст действий и иллюстрация остаются в источнике. Право на публикацию текста и число канонических единиц требуют отдельных решений.

### Три цифровых локатора Cloud Giant и Fire Giant

25.11.2026 в открытом индексе издателя для каждого великана проверены
три разные карточки. Все шесть строк имеют CR 9, тип Giant и размер Huge.
Индекс показывает Neutral у облачного и Lawful Evil у огненного.
Эти поля подходят для поиска, но не определяют редакцию или эквивалентность блока.
[Облачный в индексе](https://www.dndbeyond.com/monsters?page=32).
[Огненный в индексе](https://www.dndbeyond.com/monsters?page=58).

| Имя | Basic Rules (2014) | Storm King’s Thunder | Monster Manual (2025) |
| --- | --- | --- | --- |
| Cloud Giant | [16827](https://www.dndbeyond.com/monsters/16827-cloud-giant), две атаки моргенштерном и отдельный бросок камня | [324263](https://www.dndbeyond.com/monsters/324263-cloud-giant-variant), индекс доступен, карточка открывает магазин | [5194947](https://www.dndbeyond.com/monsters/5194947-cloud-giant), новое дальнее действие наносит урон громом и даёт состояние недееспособности |
| Fire Giant | [16862](https://www.dndbeyond.com/monsters/16862-fire-giant), две атаки двуручным мечом и отдельный бросок камня | [324266](https://www.dndbeyond.com/monsters/324266-fire-giant-variant), индекс доступен, карточка открывает магазин | [5194994](https://www.dndbeyond.com/monsters/5194994-fire-giant), появились урон огнём у обеих атак и эффекты отбрасывания и помехи при попадании молотом |

Издатель описывает [Monster Manual 2025](https://www.dndbeyond.com/posts/1913-updates-in-the-monster-manual-2025)
как отдельную редакцию. Для сверки 2014 базовый блок привязывается к
конкретному источнику и ID. Открытые поля и действия базовых изданий
не устанавливают состав варианта SKT. Родитель двух фрагментов на с. 246
остаётся неподтверждённым, пока нет соседних первичных страниц. Результат
фиксирует цифровые указатели и различия, решения о правах и включении
единиц остаются открытыми.

Для воспроизведения в локальных снимках двух индексов разберите
`ul.rpgmonster-listing` через `Tree` и `read_index_rows` из
`scripts/audit-fiendish-folio-index.py`. Выберите шесть ID из таблицы
и сверяйте опубликованную строку источника вместе с CR, типом и размером.
Четыре открытые карточки прочитаны отдельно от пользовательских комментариев.
Снимки остались вне Git.

| Локальный снимок | SHA-256 |
| --- | --- |
| cloud-index.html | `5b90fe1b0d45fe186b32dd31c80ef46bf1f99bf9c3a4dcc9e810f6e82ec57693` |
| fire-index.html | `28081b5c8c1b3d56b9e20048b1a17695396ffe27ff31438579188f4d74b35141` |
| cloud-2014.html | `e4881dabdc923ebc242376d0a17bf81eb3932217dc85b3016dbfe7c8704829ec` |
| fire-2014.html | `80a0b505dc0330ca7245e83bae8745a0d7eb715e2b2977ceed3a9603213ea004` |
| cloud-2025.html | `9c3c8f1e735ab747f1be078f25de13d9ff2e73eb38e0e970da774827c9ef63e3` |
| fire-2025.html | `663c3095674de8503395037a480444fea80b2a4c40bc2212a26225a547a5b1a2` |

### Локаторы морозного и каменного великанов

26.11.2026 у каждого великана проверены три цифровые строки издателя. Тип Giant и размер Huge совпадают в обеих тройках. У морозного везде CR 8 и Neutral Evil, у каменного CR 7 и Neutral. Издатель различает записи по источнику и ID. [Индекс Frost Giant](https://www.dndbeyond.com/monsters?page=62) · [Индекс Stone Giant](https://www.dndbeyond.com/monsters?filter-cr-max=19&filter-search=&filter-type=0&page=123&sort=cr)

| Имя | Basic Rules (2014) | Storm King’s Thunder | Monster Manual (2025) |
| --- | --- | --- | --- |
| Frost Giant | [16867](https://www.dndbeyond.com/monsters/16867-frost-giant), 138 хитов, мультиатака состоит из двух ударов секирой, камень бросается отдельным действием | [324275](https://www.dndbeyond.com/monsters/324275-frost-giant-variant), публичный переход в магазин, на с. 246 одно дополнительное действие | [5195001](https://www.dndbeyond.com/monsters/5195001-frost-giant), 149 хитов, в мультиатаке можно сочетать секиру и лук, боевой клич даёт временные хиты |
| Stone Giant | [17024](https://www.dndbeyond.com/monsters/17024-stone-giant), попадание камнем допускает спасбросок Силы СЛ 17 от падения, ловля камней имеет собственное условие | [324283](https://www.dndbeyond.com/monsters/324283-stone-giant-variant), публичный переход в магазин, на с. 246 два дополнительных действия | [5195220](https://www.dndbeyond.com/monsters/5195220-stone-giant), попадание валуном сбивает с ног цель Large или меньше, защитная реакция имеет перезарядку 5–6 |

Для синтетической проверки одинакового CR у каменного великана подойдёт цель размера Medium с успешным спасброском Силы. На открытой карточке 2014 такой результат сохраняет её на ногах, а на карточке 2025 попадания достаточно для падения. По варианту SKT этот сценарий остаётся без результата. Страница 246 подтверждает структуру дополнительных действий. Полные блоки SKT, печатная эквивалентность, права и знаменатель остаются открытыми. Карточки 2025 служат сравнением версий. [Открытая страница приложения C](https://media.wizards.com/2016/dnd/downloads/SKT_GiantOptions.pdf) · [Описание отдельной редакции 2025](https://www.dndbeyond.com/posts/1913-updates-in-the-monster-manual-2025)

Для воспроизведения примените существующий разбор rpgmonster-listing к двум индексам и выберите по три ID. В четырёх открытых карточках сверяйте блоки mon-stat-block и mon-stat-block-2024. Оба адреса вариантов отвечают 303 и передают официальный URL магазина Storm King’s Thunder. Таблица привязывает полный открытый HTML к снимкам вне Git.

| Снимок | Байт | SHA-256 |
| --- | ---: | --- |
| frost-index.html | 412280 | 1947b4c8a2bb3b33bc405a4961017ef08f499b33b0d1ed5097bdd160b9e5f05d |
| stone-index.html | 412073 | d1a9258d3bface34bc301788613fcec41b405800ed1880809c35cb5ae11f28b0 |
| frost-2014.html | 367071 | 35d53af9295832c5907fc32222750d4d44f45d1aa9b543bbfde9310bcb680cd0 |
| frost-2025.html | 304649 | 78dd8f5ba356062438181f0eccff310ebd7f41853219953dd401d82edeebea6d |
| stone-2014.html | 363692 | d0231d53131e248ee9480677237b3b534d58fe8692650b13fd549d576d325518 |
| stone-2025.html | 291520 | f8d3a7afeabf127650f549a2b8b3aca98817b99a0fb2416db2db3d0da6249eae |

### Локаторы холмового и штормового великанов

26.11.2026 у двух оставшихся великанов сверены три цифровые строки издателя. Тип Giant и размер Huge совпадают. В тройке Hill Giant везде CR 5 и Chaotic Evil, у Storm Giant CR 13 и Chaotic Good. [Индекс Hill Giant](https://www.dndbeyond.com/monsters?filter-search=Hill+Giant) · [Индекс Storm Giant](https://www.dndbeyond.com/monsters?page=154)

| Имя | Basic Rules (2014) | Storm King’s Thunder | Monster Manual (2025) |
| --- | --- | --- | --- |
| Hill Giant | [16923](https://www.dndbeyond.com/monsters/16923-hill-giant), две атаки дубиной в мультиатаке и самостоятельный бросок камня | [324280](https://www.dndbeyond.com/monsters/324280-hill-giant-variant), публичный переход в магазин, на с. 246 одно дополнительное действие | [5195074](https://www.dndbeyond.com/monsters/5195074-hill-giant), в мультиатаке можно сочетать атаку дубиной и дальний бросок, попадание броском вызывает состояние отравления |
| Storm Giant | [17026](https://www.dndbeyond.com/monsters/17026-storm-giant), две атаки двуручным мечом, отдельно бросок камня и удар молнии | [324286](https://www.dndbeyond.com/monsters/324286-storm-giant-variant), публичный переход в магазин, на с. 246 одно дополнительное действие | [5195221](https://www.dndbeyond.com/monsters/5195221-storm-giant), в мультиатаке можно сочетать меч с дальним разрядом, попадание разрядом накладывает на цель состояния ослепления и глухоты |

Дальняя атака Hill Giant по цели без иммунитетов даёт различимый результат при попадании: открытая карточка 2014 описывает урон, карточка 2025 добавляет состояние отравления. Для случая попадания Storm Giant различаются дальнее действие и его последствия. Значения базовых карточек не определяют полный блок SKT. Вариант Storm Giant из приложения C и именной общий блок приложения D имеют разные указатели в реестре. Во всех шести тройках, описанных в этом разделе, совпадение CR сохранилось рядом с отдельными источниками и ID. Полные блоки SKT, печатная эквивалентность, права и знаменатель остаются открытыми. [Граница Storm Giant в приложении D](#базовый-штормовой-великан-и-общий-блок-npc) · [Открытая страница приложения C](https://media.wizards.com/2016/dnd/downloads/SKT_GiantOptions.pdf)

Для воспроизведения извлеките по три ID из двух открытых индексов и проверьте четыре блока характеристик по приведённым ссылкам. Оба варианта SKT отвечают 303 с адресом магазина. Полные открытые снимки вне Git.

| Снимок | Байт | SHA-256 |
| --- | ---: | --- |
| hill-index.html | 385098 | 714b3bbf7b10defb27c39bdbaf587962e556c21940e24b57070420989e2bfc09 |
| storm-index.html | 412587 | 7dcbfe38d68359d20053336196a0be4e81e01e23797551dcd26014277ea4571a |
| hill-2014.html | 366603 | 4eb8e599b3f814bf022bdb97bf08081a31822f7621b9f871c899595e3f46f6a3 |
| hill-2025.html | 365936 | f59136a7d33a845b7ca308ca1543e06b04485b4d740ed6e16aadc2cb641dc064 |
| storm-2014.html | 364091 | f0c39992804b5a44d0306257e9ca57f1c5cd74dd206727e3d60aac2f50c43389 |
| storm-2025.html | 281503 | 93187ec2cfcfbf60d5ce08c5bfbb854dc4eb875454f5dc570bd4076cbd57b82b |

### Hulking Crab и Huge Giant Crab

Издательский индекс показывает обе карточки на одной странице. У Hulking Crab из SKT CR 5 и URL 17349. У Huge Giant Crab из Tales from the Yawning Portal CR 8 и URL 294086. У обеих записей тип Beast и размер Huge. У SKT есть самостоятельный заголовок в приложении C. Для обоих названий в текущем исходном снимке dnd.su совпадений по точному английскому имени нет. [Индекс издателя](https://www.dndbeyond.com/monsters?filter-search=&filter-senses=1&filter-type=0&page=16), [оглавление SKT](https://www.dndbeyond.com/sources/dnd/skt).

[Реестр двух цифровых записей](../catalog/skt-crab-index-comparison-2014.json) хранит SHA-256, URL и различие CR. Ссылки обеих карточек ведут в магазин. Отдельные цифровые локаторы сохранены. Связь печатных версий, права и статус в полном реестре остаются открытыми.

## Отсылки между приключениями в приложении A SKT

На печатной с. 231 открытое приложение A связывает Благофкуса, облачного
великана, с замком Skyreach и призраком его сына Эйгерона. Эррата 2021
заменяет заголовок *Hoard of the Dragon Queen* на *Tyranny of Dragons* и
указывает замену первых трёх абзацев. Имена, замок и отсылка к главе 4
сохраняются. Цифровая эррата ведёт прямо к `#EigeronsGhost`. Это
свидетельство об отсылке сюжета. Игровые параметры NPC определяет его
собственный блок, который по этой ссылке публично не открывается.
[Приложение A, с. 231](https://media.wizards.com/2016/dnd/downloads/EL2_SKT_AppA_0821.pdf#page=1) ·
[Эррата, PDF с. 2](https://media.wizards.com/2021/dnd/downloads/SKT-Errata.pdf#page=2) ·
[Цифровая эррата](https://www.dndbeyond.com/sources/dnd/sae/storm-kings-thunder).

| Объект | Публичное свидетельство | Граница для каталога |
| --- | --- | --- |
| Благофкус | Оглавление Tyranny of Dragons называет его в приложении D. Указатель даёт карточку 17468, CR 9, Huge, Giant (cloud giant). | Наблюдение `3330` сохраняет источник 105. Тип и CR совпадают с облачным великаном из SRD, что недостаточно для замены именной записи. [Оглавление](https://www.dndbeyond.com/sources/dnd/tod) · [указатель](https://www.dndbeyond.com/Monsters?page=21) |
| Эйгерон | Печатное приложение называет призрак Эйгерона. В цифровой эррате указан фрагмент `EigeronsGhost`, карточка 299573 опубликована как *Eigeron’s Spirit*. CR 4 и Huge. | Название *Eigeron's Ghost* из наблюдения `7738` связывается с тем же сюжетным персонажем. Совпадение блоков ещё требует первичного текста. Обычный Ghost из SRD имеет тот же CR 4 и размер Medium. [Ссылка главы](https://www.dndbeyond.com/sources/skt/the-chosen-path#EigeronsGhost) · [указатель SKT](https://www.dndbeyond.com/monsters?filter-source=12&page=2) |
| Культ Чёрной Земли | В приложении A, с. 232, культ отправляет участников в Deadstone Cleft, глава 6. Оглавление PotA отдельно называет культ и группу существ в приложении B. | Принадлежность к культу подтверждает сюжетную отсылку. Разделы, группа и индивидуальная карточка имеют собственные указатели. [Приложение A, с. 232](https://media.wizards.com/2016/dnd/downloads/EL2_SKT_AppA_0821.pdf#page=2) · [оглавление PotA](https://www.dndbeyond.com/sources/dnd/pota) |

В общем указателе отдельные строки: *Black Earth Cultist* (SKT, 297972,
CR 2), *Black Earth Guard* (PotA, 17428, CR 2) и *Black Earth Priest*
(PotA, 17429, CR 3). У первых двух совпадают размер, тип, мировоззрение и CR.
Публичные карточки ведут на страницы покупки. Guard и Priest остаются
кандидатами для наблюдений `4915` и `4912` с источником 107. Для варианта
Cultist так и требуется первичный блок. Автоматической подстановки Guard,
Priest или базового SRD Cultist из этой связи не следует.
[Общий указатель издателя](https://www.dndbeyond.com/Monsters?page=21).

В объединённой цифровой публикации Tyranny of Dragons есть собственная
эррата. Ссылку на неё и на общее оглавление нельзя использовать для
переноса параметров в прежнее печатное наблюдение. Манифест сохраняет исходные
ID и SHA восьми снимков. Он не меняет рабочий каталог, счётчик полноты и
статус прав. [Эррата Tyranny of Dragons](https://media.dndbeyond.com/compendium-images/errata/ToD/ToD-Errata.pdf) ·
[Проверяемые данные](../catalog/skt-linked-adventure-boundaries-2014.json).

## Границы адаптаций Adventurers League

Два руководства издателя привязывают отдельные сюжетные объекты к приключениям.
В v2.4 проверены страницы PDF и контрольная сумма исходного файла. Для v2026.2
проверены текст публичного PDF, оглавление и страницы. Издатель указывает,
что эта версия действует с 25.11.2025. Предисловие относит её указания к
организованной игре. [Назначение руководства, с. 2](https://wizardsprod.a.bigcontent.io/v1/static/D%26D%20Adventurers%20League%20Adaptation%20Guide%20v2026.2#page=2) ·
[Указатель версий издателя](https://www.dndbeyond.com/forums/dungeons-dragons-discussion/d-d-organized-play/192532-d-d-adventurers-league-resources-links-updated-08#c1).

| Приключение | v2.4 | v2026.2 | Вывод для сверки источников |
| --- | --- | --- | --- |
| *Phandelver* | С. 43 различает приключение *Lost Mine of Phandelver* из набора 2014 года и его версию в *Phandelver and Below*. Для игры по исходной версии даёт условие об адаптации и уведомлении игроков. [PDF, с. 43](https://media.dndbeyond.com/compendium-images/ddal/reference-docs/03-2024/d%26d-adventurers-league-adaptation-guides-v2.4.pdf#page=43) | С. 19 сохраняет это различие. [PDF, с. 19](https://wizardsprod.a.bigcontent.io/v1/static/D%26D%20Adventurers%20League%20Adaptation%20Guide%20v2026.2#page=19) | На с. 231 приложения A SKT указан исходный *Lost Mine of Phandelver*. Сохраняем привязку к этому изданию. Рекомендация AL сама по себе не подтверждает совпадение карточек двух версий. |
| *Princes of the Apocalypse* | С. 46 выделяет список сюжетных предметов и адаптацию раздела *Aftermath*. [PDF, с. 46](https://media.dndbeyond.com/compendium-images/ddal/reference-docs/03-2024/d%26d-adventurers-league-adaptation-guides-v2.4.pdf#page=46) | С. 20 сохраняет адаптацию *Aftermath* и имя Orcsplitter. [PDF, с. 20](https://wizardsprod.a.bigcontent.io/v1/static/D%26D%20Adventurers%20League%20Adaptation%20Guide%20v2026.2#page=20) | Это указатель сюжетного эпизода. Для сравнения Black Earth Cultist, Guard и Priest по-прежнему нужны их блоки. |
| *Storm King’s Thunder* | С. 49 перечисляет сюжетные предметы и отдельно указывает реликвию из красного дракона. [PDF, с. 49](https://media.dndbeyond.com/compendium-images/ddal/reference-docs/03-2024/d%26d-adventurers-league-adaptation-guides-v2.4.pdf#page=49) | С. 22 сохраняет указание на эту реликвию. За подробностями оба руководства отсылают к приключению. [PDF, с. 22](https://wizardsprod.a.bigcontent.io/v1/static/D%26D%20Adventurers%20League%20Adaptation%20Guide%20v2026.2#page=22) | Указание относится к конкретному объекту и не даёт свойств других реликвий или вариантов великанов. |
| *Tyranny of Dragons* | С. 56 включает летающий замок Благофкуса в список сюжетных объектов. В отдельном уточнении для *Hoard* указано имя *white dragon scale*. [PDF, с. 56](https://media.dndbeyond.com/compendium-images/ddal/reference-docs/03-2024/d%26d-adventurers-league-adaptation-guides-v2.4.pdf#page=56) | С. 26 называет *Hoard* и *Rise* отдельно. В том же уточнении для *Hoard* теперь явно назван *Dragon Scale Mail (White)*. [PDF, с. 26](https://wizardsprod.a.bigcontent.io/v1/static/D%26D%20Adventurers%20League%20Adaptation%20Guide%20v2026.2#page=26) | Список v2.4 подтверждает связь замка с Благофкусом. Формулировка v2026.2 определяет предмет для AL. У общей эрраты объединённой книги своё применение и такой замены в её перечне нет. [Эррата книги, с. 1](https://media.dndbeyond.com/compendium-images/errata/ToD/ToD-Errata.pdf#page=1) |

В журнале изменений v2026.2 указано, что часть указаний убрана, поскольку
их охватывают общие руководства AL. Поэтому пропуск строки прежнего списка
сам по себе не решает статус объекта даже для AL. Указатели выше сохраняют
границы источников и не меняют карточки, ID, покрытие или права публикации.
[Журнал изменений, с. 30](https://wizardsprod.a.bigcontent.io/v1/static/D%26D%20Adventurers%20League%20Adaptation%20Guide%20v2026.2#page=30).

## Оглавления Hoard и Tyranny — 25.11.2026

В открытом цифровом оглавлении *Hoard of the Dragon Queen* приложение B
подписано *Council Scorecard*, раздел *Monsters* — приложение D.
В объединённом *Tyranny of Dragons* тоже указан раздел *Appendix D: Monsters*,
с другим адресом. В объединённом оглавлении есть отдельная ссылка
на Благофкуса. Открытая проверка старого адреса Hoard не вернула
приложение, а именованная ссылка ToD направила в магазин. Буквы
приложений относятся к цифровым оглавлениям. Нумерация печатного Hoard
остаётся на проверке. [Hoard](https://www.dndbeyond.com/sources/dnd/hotdq) ·
[Tyranny](https://www.dndbeyond.com/sources/dnd/tod) ·
[Именной указатель ToD](https://www.dndbeyond.com/sources/tod/monsters#Blagothkus).

В двух открытых дополнениях издателя для Hoard нашли блок *Stone Giant*:
с. 18 PDF из 30 в v1 и с. 17 PDF из 28 в v0.3. Поиск имени Благофкуса
по всем страницам этих файлов не дал совпадений. Дополнения дают
указатель на базового каменного великана, именованный блок остаётся
на сверке. [Дополнение v1](https://media.wizards.com/2014/downloads/dnd/HoardDragonQueen_Supplement1.pdf#page=18) ·
[Дополнение v0.3](https://media.wizards.com/2014/downloads/dnd/HoardDragonQueen_Supplement_v0.3.pdf#page=17).

Вторая страница PDF эрраты SKT v2.0 отмечает поправки на с. 129 и 231
книги. Отсылка теперь ведёт на объединённое приключение, начало
подраздела заменено. Это свидетельство связи сюжетов. Полный статблок,
права и эквивалентность изданий ждут отдельного свидетельства.
У `dndsu:bestiary:3330` и базового SRD Cloud Giant свои указатели.
[Эррата SKT v2.0](https://media.wizards.com/2021/dnd/downloads/SKT-Errata.pdf#page=2).

[Реестр пяти снимков](../catalog/hotdq-monster-locators-2014.json)
сверяется командой `python scripts/audit-hotdq-monster-locators-2014.py <папка-снимков>`.
В Git сохранены версии, размеры, SHA и адреса. Исходные PDF и HTML вне Git.
Для Благофкуса остаётся сверить полные блоки печатного Hoard и объединённого
ToD при доступе к ним. Следующий доступный шаг D06 — проверить
локаторы соседних страниц приложения C для Cloud и Fire Giant.

### Цветное и печатное дополнения Rise of Tiamat

Официальные цветной PDF и PDF для печати содержат по 37 страниц.
На обложке обоих стоит октябрь 2014, версия 1. После нормализации Unicode,
апострофов и пробелов извлечённый текст совпадает на всех 37 страницах.
На отрисованной с. 4 различается оформление. В её введении издатель
отделяет блоки существ, упомянутых в приключении, от блоков приложения
самой книги. [Цветное дополнение, с. 4](https://media.wizards.com/2014/downloads/dnd/RiseTiamatSupplement.pdf#page=4) ·
[Дополнение для печати, с. 4](https://media.wizards.com/2014/downloads/dnd/RiseTiamatSupplement_Printer.pdf#page=4).

| Заголовки, проверенные в обоих PDF | Страница |
| --- | --- |
| Assassin | [6](https://media.wizards.com/2014/downloads/dnd/RiseTiamatSupplement_Printer.pdf#page=6) |
| Cult Fanatic и Cultist | [10](https://media.wizards.com/2014/downloads/dnd/RiseTiamatSupplement_Printer.pdf#page=10) |
| Half-Red Dragon Veteran | [16](https://media.wizards.com/2014/downloads/dnd/RiseTiamatSupplement_Printer.pdf#page=16) |
| Mage | [18](https://media.wizards.com/2014/downloads/dnd/RiseTiamatSupplement_Printer.pdf#page=18) |

По общему текстовому слою нет упоминаний Guard Drake, Neronvain,
Blagothkus и Black Earth Cultist. Это результат для двух файлов
дополнения. Для правил именных записей и связи Cultist с иными
именованными карточками нужен собственный блок соответствующего издания.
В [реестре](../catalog/rise-supplement-print-scope-2014.json) закреплены
два адреса, размеры, SHA и указатели. Воспроизведение с Python и pypdfium2:

```sh
python scripts/audit-rise-supplement-print-scope-2014.py <папка_с_двумя_PDF>
```

Поместите исходники в эту папку под именами `rot-color.pdf` и
`rot-printer.pdf`. Исходники остаются вне Git. Из этих указателей не
следует право публикации или новый объём покрытия каталога.

### Какие поправки Guard Drake относятся к Tyranny of Dragons

На 28.11.2026 у *Rise of Tiamat* подтверждён общий адрес старого
приложения D. Именной ссылки Guard Drake в сохранённом оглавлении нет.
Поиск по текстовому слою всех 37 страниц публичного дополнения
*October 2014, version 1* также не дал совпадений. Для исходного
наблюдения 490/106 по-прежнему нужна страница самого приключения.
[Оглавление Rise](https://www.dndbeyond.com/sources/dnd/rot) ·
[Официальное дополнение](https://media.wizards.com/2014/downloads/dnd/RiseTiamatSupplement.pdf).

В оглавлении объединённого *Tyranny of Dragons* есть [именной указатель
Guard Drake](https://www.dndbeyond.com/sources/tod/monsters#GuardDrake).
PDF эрраты версии 1.0 (2023) и цифровая эррата совпадают по двум правкам
для печатной с. 185 приложения D. Из записи удаляется строка
сопротивлений урону. Мультиатака состоит из одного укуса и одного удара
хвостом. Область этих правок ограничена названной записью объединённого
издания. [PDF эрраты](https://media.dndbeyond.com/compendium-images/errata/ToD/ToD-Errata.pdf#page=1) ·
[Цифровая эррата](https://www.dndbeyond.com/sources/dnd/sae/tyranny-of-dragons#GuardDrake).

Цифровой фильтр объединённой книги показывает карточки с подписью MotM.
У Volo и MotM собственные основные и цветовые карточки. В проверенной
эррате Volo нет именного заголовка Guard Drake. Полные блоки Rise,
Tyranny и Volo, точные редакции MotM и права остаются открытыми.
[Фильтры](remaining-bestiary-attribution-review-2014.md#pech-redbrand-guard-drake-и-strahd) ·
[Эррата Volo](https://www.dndbeyond.com/sources/dnd/sae/volos-guide-to-monsters).

[Реестр шести первичных снимков](../catalog/guard-drake-source-edition-evidence-2014.json)
воспроизводится командой `python scripts/audit-guard-drake-source-edition-2014.py <каталог-снимков>`.
В Git сохранены адреса, SHA, страницы и два структурированных изменения.
Исходные PDF и HTML остаются отдельно. Каталог приложения и игровые
расчёты сохраняются.

### Фарблекс и Неронвейн в эррате объединённого Tyranny

По PDF и цифровой эррате совпали ещё три правки приложения D,
печатная с. 187. Фарблекс Спаттергу получает *Poison Spray* вместо
*Poison Cloud* в списке заклинаний. У Неронвейна бонус атаки коротким
мечом меняется с +7 на +6. СЛ действия «Ядовитое облако» в третьем
предложении становится 15. В самой поправке прежняя СЛ не указана.
[PDF эрраты](https://media.dndbeyond.com/compendium-images/errata/ToD/ToD-Errata.pdf#page=1) ·
[Цифровая эррата](https://www.dndbeyond.com/sources/dnd/sae/tyranny-of-dragons#Nerovain).

| Наблюдение | Именной указатель | Выдача объединённого издания |
| --- | --- | --- |
| 3337/105, Pharblex Spattergoo | [Статблок в приложении D](https://www.dndbeyond.com/sources/tod/monsters#PharblexSpattergoo) | 17475 с подписью Tyranny of Dragons. [Индекс](https://www.dndbeyond.com/monsters?filter-search=pharblex+spattergoo&filter-source=102). |
| 485/106, Neronvain | [Статблок в приложении D](https://www.dndbeyond.com/sources/tod/monsters#Neronvain) | 21907 с той же подписью. Запрос буквального заголовка эрраты `Nerovain` явно пуст. [Neronvain](https://www.dndbeyond.com/monsters?filter-search=neronvain&filter-source=102) · [Nerovain](https://www.dndbeyond.com/monsters?filter-search=nerovain&filter-source=102). |

Сюжетная ссылка Neronvain сохранилась в обоих цифровых оглавлениях,
с собственным адресом для отдельного Rise и для объединённой книги.
Ссылка приложения D относится к статблоку, а заголовок *Nerovain* —
к эррате. Исходные ID и атрибуции 105/106 сохранены. Поправки
привязаны к указанному объединённому изданию. [Сюжет Rise](https://www.dndbeyond.com/sources/rot/death-to-the-wyrmspeakers#Episode4Neronvain) ·
[Сюжет Tyranny](https://www.dndbeyond.com/sources/tod/death-to-the-wyrmspeakers#Neronvain).

[Реестр семи снимков](../catalog/tod-npc-errata-evidence-2014.json)
сверяется командой `python scripts/audit-tod-npc-errata-2014.py <каталог-снимков>`.
Четыре исходных материала совпали по SHA с проверкой Guard Drake.
Старые полные блоки, печатное соответствие и права остаются на сверке.

## Infernal Machine Rebuild и Fiendish Folio

Индекс IMR содержит 56 карточек. У 26 указан IMR, из них у пяти есть наблюдения исходного источника IMR. У 30 карточек указаны другие книги. Boggle и Redcap имеют отдельные цифровые версии. Число 26 на странице издателя относится к доступности в Encounter Builder. Ссылка на приложение B ведёт в магазин при публичной проверке. [Оглавление IMR](https://www.dndbeyond.com/sources/dnd/imr), [страница IMR](https://marketplace.dndbeyond.com/adventures/SRC-00056).

В двух индексах совпадает ровно один URL, Eye of Fear and Flame. Цифровая карточка помечена как IMR, исходное наблюдение остаётся в источнике Folio 206, печатная единица сохранена. Для Folio отдельно учтены 18 строк печатного оглавления, исторические 17 из описания цифрового продукта, 18 карточек текущего фильтра и 17 карточек с подписью Folio. Печатная эквивалентность Eye и причина исторического расхождения остаются без доказательства. [Цифровая карточка](https://www.dndbeyond.com/monsters/581278-eye-of-fear-and-flame), [разъяснение сотрудника издателя](https://www.dndbeyond.com/forums/d-d-beyond-general/release-issues-support/53208-mordenkainens-fiendish-folio-volume-1-bugs-and#c8).

Needlefolk / Needle Spawn остаётся кандидатом. CR 1/2 совпадает, публичная ссылка на карточку перенаправляет к товару. Для решения нужна доступная страница соответствующей версии или прямое подтверждение издателя. [Цифровая карточка Needle Spawn](https://www.dndbeyond.com/monsters/589001-needle-spawn).

## Цифровые исправления от 14 апреля 2026

D&D Beyond сообщил об исправлении опечатки в цифровом Xill из
Fiendish Folio и ссылки Temple Exit в Tyranny of Dragons. Журнал
не раскрывает точную правку Xill и прежний или новый адрес ссылки.
Оглавление Tyranny подтверждает раздел храма в главе 17, но
публичные данные не связывают его с исправленным адресом. Эти два
свидетельства уточняют историю цифровых материалов. Границы изданий,
печатные блоки и число единиц сохраняются.
[Журнал D&D Beyond, 14 апреля 2026](https://www.dndbeyond.com/Changelog) ·
[Оглавление Tyranny](https://www.dndbeyond.com/sources/dnd/tod).

Проверка на смешение редакций. В том же журнале обновление Sorcerous
Burst стоит под меткой PHB 2014, а отдельное описание издателя относит
само заклинание к новым в PHB 2024. Неверная метка журнала не служит
основанием для включения в каталог 2014. При расхождении для редакции
используется первичная публикация.
[Обновления PHB 2024](https://www.dndbeyond.com/posts/1810-updates-in-the-players-handbook-2024) ·
[Базовые правила 2024](https://www.dndbeyond.com/sources/dnd/br-2024/spell-descriptions#SorcerousBurst).

## Воспроизведение

- [SKT](../catalog/skt-index-residual-2014.json) собирается командой `node scripts/review-skt-index-residual-2014.mjs`.
- [Отсылки приложения A](../catalog/skt-linked-adventure-boundaries-2014.json) сверяет `python scripts/audit-skt-linked-adventure-boundaries-2014.py <каталог-снимков>`. Извлекаются только метаданные и указатели. Для обновления снимка используется явный `--write` после проверки источников.
- [IMR и Folio](../catalog/imr-folio-index-boundary-2014.json) собирается командой `node scripts/review-imr-folio-index-boundary-2014.mjs`.
- У обоих генераторов `--verify-toc <saved HTML>` проверяет SHA-256 сохранённого оглавления и ожидаемые ссылки. Сырые страницы хранятся отдельно от репозитория.
- `node --test tests/skt-index-residual.test.mjs tests/skt-appendix-d-npc-composition.test.mjs tests/skt-appendix-d-npc-index.test.mjs tests/skt-appendix-c-giant-options.test.mjs tests/imr-folio-index-boundary.test.mjs` проверяет разбиение по источникам, сохранение исходных ID и запрет продвижения кандидатов.

Следом проверить первичные блоки Blagothkus, Eigeron и Black Earth Cultist при законном доступе. Нужны также соседние страницы приложения C для Cloud и Fire Giant и свидетельство связи Needlefolk / Needle Spawn. Если первичный текст недоступен, следующая работа — независимый кандидат с открытым свидетельством. Планировщик может независимо сверять спорные единицы и права D07. #77 и этап M0 остаются открытыми.

Рефлексия. Соединение по точному публичному URL и две отдельные выборки строк без совпадений сократили ручную сверку. При следующем пересмотре стоит сохранять ссылку на раздел и причину отсутствия полного текста вместе с карточкой. Это ускорит повторную проверку без потери происхождения.
