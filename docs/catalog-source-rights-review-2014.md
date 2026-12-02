# #77 D07 — основания использования и границы проверки

Статус: **Review**, роль content, 20.11.2026. Это исследовательский слой, не разрешение публикации и не принятый знаменатель M0. Исходные записи, личные исключения, runtime и флаги выпуска не меняются.

## Подтверждённое основание

[Первый лист официального SRD 5.1](https://media.wizards.com/2023/downloads/dnd/SRD_CC_v5.1.pdf#page=1) предоставляет именно этот документ по CC BY 4.0 и задаёт атрибуцию. [Страница издателя](https://www.dndbeyond.com/srd) различает SRD 5.1/5e и SRD 5.2/5.5e; актуальный заголовок сайта не меняет редакцию старого PDF. Проверены текст legal page и соответствующие разделы страницы20.11.2026, не все403 страницы.

[Условия CC](https://creativecommons.org/licenses/by/4.0/) требуют указания авторства, ссылки на лицензию и внесённых изменений; нельзя вводить дополнительные ограничения разрешённых лицензией действий. Deed — краткое изложение со ссылкой на legal code, не заключение о соответствии всего приложения. Отдельные права и происхождение конкретного текста проверяются отдельно.

Свидетельства с точными адресами, местом и методом чтения: [source-rights-evidence-2014.json](../catalog/source-rights-evidence-2014.json). Наличие книги WotC, совпадение названия или ссылка на SRD не лицензируют полный текст другой публикации либо чужой перевод. Отсутствие найденного основания означает «не установлено», а не вывод о незаконности использования.

## Воспроизводимый результат

[Диагностика](../catalog/source-rights-audit-2014.json) разделяет три пространства:

| Пространство | Наблюдение | Что ещё не доказано |
|---|---|---|
| Подборка приложения |633 записи;632 декларируют SRD 5.1/CC, одна reference-only|Точное соответствие каждого изложения лицензированному фрагменту, авторство перевода и соблюдение всех условий|
| Источники реестра |70 числовых источников и8 библиографических записей классов|Права на полный текст и перевод каждой публикации;78 не является числом уникальных книг|
| Страницы справочника |4973 исходных наблюдения в7 разделах;575 имеют candidateId|Совпадение ID/имени не разрешает копирование текста страницы и не подтверждает полноту|

Подборка:319 заклинаний,204 существа,56 предметов,1 артефакт,53 механики (включая одну справочную ссылку). Это текущий состав репозитория, не утверждение о составе VPS. Метаданные всех632 SRD-записей указывают точный PDF, страницу1–403, редакцию5.1, условия, атрибуцию и собственное русское изложение. Аудит проверяет наличие деклараций, а не доказывает их истинность.

Все4973 наблюдения сохраняют `not-established-for-reference-text`. У6 страниц классов и69 рас нет числовой атрибуции в исходном поле: это не потеря строк и не доказательство отсутствия иных библиографических свидетельств. Ссылки на неизвестные числовые источники диагностируются отдельно; сейчас их0. Результат не переписывает историческую классификацию или более поздние предложения включения/исключения.

`textsIndependentlyClearedByThisAudit:0` относится **только к этому аудиту**: он не выполняет независимую приёмку текстов и не аннулирует прежние проверки. `accepted:false`, `complete:false`, `approvedDenominator:null` сохраняются во всех итогах. Не использовать этот отчёт как runtime allowlist или запрет ручных личных данных.

## Текст записей SKT, IMR и Folio

[Отчёт D07](../catalog/d07-adventure-wording-rights-2014.json) связывает 136 уникальных наблюдений с основаниями, которых не хватает для использования текста. Из них 94 исходно относятся к SKT, 5 к IMR и 17 к Folio. Ещё 20 сохраняют источник Monster Manual 2014 и цифровые ссылки из выдачи SKT.

У всех 136 наблюдений право на повторное использование текста остаётся неустановленным. В действующем реестре для них нет кандидатов из локальной подборки. Для исходных версий нужны точный фрагмент издания, разрешение на используемый текст и происхождение русского изложения. Для ссылок сохраняется собственная версия Monster Manual. Условия SRD 5.1 относятся к документу SRD. [Оглавление Monster Manual 2014](https://www.dndbeyond.com/sources/dnd/mm-2014), [раздел об изданиях SRD](https://www.dndbeyond.com/srd).

Для 18 именных блоков из SKT отчёт хранит PDF- и печатную страницы, сверенные в [постраничном реестре](../catalog/skt-appendix-d-npc-index-2014.json). На всех десяти страницах издательского PDF есть разрешение копировать страницу для домашней игры. В отчёте оно относится к точным страницам блоков 247–255. Основания для размещения этих формулировок и перевода в СКАЗ ещё требуются. Четыре именных дополнения страницы 256 учтены в отдельной сверке и сохраняют свои цифровые ссылки. [Официальное приложение D](https://media.wizards.com/2016/dnd/downloads/SKT_AppD.pdf).

Отчёт проверяется командой `node scripts/review-d07-adventure-wording-2014.mjs` и тестами `tests/d07-adventure-wording.test.mjs`. Генератор требует проверки человеком при изменении заявленных прав, исходной атрибуции или появлении кандидата в локальной подборке. Эти 136 строк относятся к конкретной части D07. Для остальных книг применяется общий аудит выше.

## Дополнительные камни Йоун из двух приключений

Публичная [карточка Ioun Stone 2014](https://www.dndbeyond.com/magic-items/5415-ioun-stone)
содержит 14 вариантов базового семейства, затем отдельно называет Lost Laboratory
of Kwalish и показывает шесть его описаний. Нижняя подпись Basic Rules (2014),
с. 176 относится к карточке целиком. Она не устанавливает происхождение
или лицензию дополнительных абзацев. [SRD 5.1, с. 227–228](https://media.wizards.com/2023/downloads/dnd/SRD_CC_v5.1.pdf#page=227)
содержит только 14 вариантов семейства. Поиск семи дополнительных названий
и коротких заголовков с редкостью по 403 страницам не дал совпадений.

| Издание | Подтверждено | Осталось сверить |
| --- | --- | --- |
| Lost Laboratory of Kwalish, источник 153 | История, языки, природа, религия, самосохранение и высший интеллект имеют шесть разных ссылок издателя. Все шесть редкие, нужна настройка. Описания доступны в публичной карточке 2014 после явной отсылки к приключению. [Индекс 27](https://www.dndbeyond.com/magic-items?page=27) · [Индекс 28](https://www.dndbeyond.com/magic-items?page=28) | Печатные страницы, совпадение исходного приложения D с опубликованными абзацами и основание для размещения правил в СКАЗ. [Оглавление](https://www.dndbeyond.com/sources/dnd/llok) |
| Infernal Machine Rebuild, источник 161 | У «Живучести» отдельная строка. В индексе предмет помечен как очень редкий и требующий настройки. Его ссылка ведёт к товару IMR. [Индекс 28](https://www.dndbeyond.com/magic-items?page=28) · [Карточка издателя](https://www.dndbeyond.com/magic-items/1145872-ioun-stone-of-vitality) | Описание, точный локатор в приложении C, условия эффекта и основание для публикации. [Оглавление](https://www.dndbeyond.com/sources/dnd/imr) |

Оба приложения перенаправили к товару. В сохранённых попытках сервер магазина
ответил 200, затем чтение завершилось по тайм-ауту без тела страницы. Этот
результат относится и к семи прямым ссылкам. Публичные образцы изданий содержат
ссылки на приложения на с. 2, а секции с предметами находятся за пределами
образцов. [Kwalish, с. 2](https://d1vzi28wh99zvq.cloudfront.net/pdf_previews/258047-sample.pdf#page=2) ·
[IMR, с. 2](https://d1vzi28wh99zvq.cloudfront.net/pdf_previews/294711-sample.pdf#page=2)

[Одноимённая карточка 2024](https://www.dndbeyond.com/magic-items/9228804-ioun-stone)
имеет собственный идентификатор и формулировку активации. Интеллект из
SRD остаётся отдельной карточкой от Supreme Intellect. Связи в одном
наблюдении dndsu:items:79 сохраняют три источника. Наблюдение не меняет
редакцию, идентификатор или права любой из версий.

Лицензия на первой странице CC SRD относится к самому документу. Публичный
просмотр описаний в D&D Beyond сам по себе прав на публикацию в кабинете
не устанавливает. Fan Content Policy требует свободного доступа к общедоступным
фанатским материалам. В FAQ прямо разрешён вход для частной групповой игры.
Это исключение касается участия в такой игре; для публикации общего каталога
с этими правилами основание остаётся неустановленным.
Семь вариантов остаются в реестре источников без карточек импорта,
автоматизации и артов. [Лицензия SRD 5.1](https://media.wizards.com/2023/downloads/dnd/SRD_CC_v5.1.pdf#page=1) ·
[Fan Content Policy](https://company.wizards.com/en/legal/fancontentpolicy)

[Проверяемая запись](../catalog/d07-ioun-source-boundary-2014.json) хранит
SHA публичных страниц, локаторы и состояние каждой попытки чтения.
Исходные страницы и предпросмотры сохраняются отдельно от Git. Сверка
воспроизводится по сохранённой папке и исходному CC PDF.

```sh
python scripts/audit-ioun-source-boundary-2014.py CAPTURES SRD_CC_v5.1.pdf --checked-on 2026-12-02 --output REPORT.json
node --test tests/d07-ioun-source-boundary.test.mjs
```

## Фильтры предметов Kwalish и Infernal Machine Rebuild

Воспроизведены результаты двух фильтров D&D Beyond. Для Lost Laboratory of
Kwalish видны 14 строк на одной странице. Восемь названий совпадают с
наблюдениями источника 153, ещё шесть — отдельные строки камней Йоун из одного
смешанного наблюдения. Powered Armor у Kwalish имеет отдельный цифровой адрес
и ведёт к товару Kwalish. В реестре сохранены `dndsu:items:10841` (источник 153)
и `dndsu:items:10778` (источник 218). Совпадение печатных правил пока не установлено. [Фильтр Kwalish](https://www.dndbeyond.com/magic-items?filter-source=40) ·
[Powered Armor](https://www.dndbeyond.com/magic-items/351921-powered-armor) ·
[Оглавление Quests from the Infinite Staircase](https://www.dndbeyond.com/sources/dnd/qftis)

У Infernal Machine Rebuild видны 25 строк, 20 на первой странице и пять на
второй. Восемь прямых ссылок ведут к товару IMR. Это совпадает с заявленным
в магазине числом новых предметов. Шесть строк сопоставлены по названию с
наблюдениями источника 161. «Живучесть» сопоставлена с группой Йоун.
[Crown of the Forest](https://www.dndbeyond.com/magic-items/1146257-crown-of-the-forest)
имеет собственный адрес и ведёт к IMR. Точного английского имени в наблюдениях
справочника нет. Это кандидат на сверку приложения C, без нового ID СКАЗ.
[Страница 1](https://www.dndbeyond.com/magic-items?filter-source=56) ·
[Страница 2](https://www.dndbeyond.com/magic-items?filter-source=56&page=2) ·
[Страница издателя](https://marketplace.dndbeyond.com/adventures/SRC-00056)

Из оставшихся 17 строк шесть ведут к товарам других изданий. Их наблюдения
сохраняют прежние источники. Ещё 11 строк относятся к Spell Gem. В фильтре
есть родитель и десять вариантов. Прямые ссылки родителя, янтаря и топаза
ведут к Out of the Abyss. Остальные восемь маршрутов и сравнение индексов
проверены [ниже](#spell-gem-в-out-of-the-abyss). [Spell Gem](https://www.dndbeyond.com/magic-items/5536-spell-gem) ·
[Out of the Abyss](https://marketplace.dndbeyond.com/category/SRC-00009)

39 строк — число цифровых результатов. Полные приложения, печатные версии
и права на размещение материалов ещё требуют сверки. Границы и доступы
записаны [в отчёте с SHA страниц](../catalog/d07-adventure-item-index-boundary-2014.json).
Сохранены три страницы индексов, результаты прямых запросов и отдельное
свидетельство для Йоун. Воспроизведение использует сохранённые файлы вне
репозитория.

```sh
python scripts/audit-adventure-item-indexes-2014.py CAPTURES --checked-on 2026-12-02 --output REPORT.json
node --test tests/d07-adventure-item-index-boundary.test.mjs
```

### Spell Gem в Out of the Abyss

Фильтр Out of the Abyss содержит 19 строк. Среди них те же 11 цифровых ID
семейства Spell Gem, которые видны в IMR. Совпали ID, названия, редкость,
тип и отметка настройки. На обеих страницах интерфейс показывает, что
настройка требуется. Это наблюдение о цифровом индексе. Состояние
формулировки в печатном приложении остаётся открытым. [Фильтр Out of the Abyss](https://www.dndbeyond.com/magic-items?filter-source=9)

Все 11 прямых адресов, включая родительский, перенаправляют к товару Out
of the Abyss. Три результата взяты из прежней сверки, ещё восемь проверены
напрямую. Ссылка приложения B из оглавления проходит цепочку изменений URL
и тоже приводит к этому товару. Текст приложения не получен.
[Оглавление](https://www.dndbeyond.com/sources/dnd/oota) ·
[Товар](https://marketplace.dndbeyond.com/adventures/SRC-00009)

На единственной странице публичной эрраты v1.1 нет упоминания Spell Gem
или приложения B. Это относится к данному PDF. Печатные условия, значения
таблицы, соответствие цифрового текста и основание для публикации в СКАЗ
ещё требуют сверки. Группа относится к наблюдению dndsu:items:2373
(источник 129). Совпавшие адреса в фильтре IMR не создают новую версию.
[Эррата WotC](https://media.wizards.com/2017/dnd/downloads/OotA-Errata.pdf#page=1) ·
[Данные сверки и SHA](../catalog/d07-spell-gem-source-boundary-2014.json)
Остальные восемь строк этого фильтра сверены по прямым адресам. Пять ведут
к Out of the Abyss: Dawnbringer, оба Piwafwi, Stonespeaker Crystal и Wand of
Viscid Globs. Рюкзак Хеварда, Scroll of Protection и Tentacle Rod ведут к
товару Dungeon Master's Guide. В наблюдениях им соответствует источник
101. Gravenhollow Compass Ring сохраняет наблюдение dndsu:items:2374.
В фильтре совпадения нет, локатор ищется отдельно. [Карточка Dawnbringer](https://www.dndbeyond.com/magic-items/5533-dawnbringer) ·
[Фильтр Out of the Abyss](https://www.dndbeyond.com/magic-items?filter-source=9)

```sh
python scripts/audit-spell-gem-source-boundary-2014.py CAPTURES --checked-on 2026-12-02 --output REPORT.json
node --test tests/d07-spell-gem-source-boundary.test.mjs
```

### Две карточки Powered Armor

У Lost Laboratory of Kwalish «Силовой доспех» представлен в Magic Items
как легендарный латный доспех. У Quests from the Infinite Staircase предмет
находится в Equipment под ID 21. В фильтре QftIS и в общем списке Equipment
это одна карточка тяжёлого доспеха с КД 18 в метаданных. Оба прямых адреса
ведут к своим книгам. В оглавлении QftIS для него есть отдельная строка
приложения A. [Карточка Kwalish](https://www.dndbeyond.com/magic-items/351921-powered-armor) ·
[Карточка QftIS](https://www.dndbeyond.com/equipment/21-powered-armor) ·
[Оглавление QftIS](https://www.dndbeyond.com/sources/dnd/qftis)

В Equipment по QftIS семь строк, в Magic Items четыре. В сумме десять
названий совпадают с наблюдениями источника 218. Keoghtom's Ointment ведёт
к Dungeon Master's Guide и сохраняет наблюдение источника 101.
[Фильтр Equipment](https://www.dndbeyond.com/equipment?filter-source=137) ·
[Фильтр Magic Items](https://www.dndbeyond.com/magic-items?filter-source=137)

Объявление сотрудника издателя от 9 июля 2024 года подтверждает категорию
Equipment и поддержку экипировки при запуске. Активные способности тогда
не поддерживались листом D&D Beyond. Это состояние цифрового листа на дату
объявления. Печатные формулировки, их эквивалентность и основание для
публикации остаются открытыми. Сохранены оба исходных наблюдения 10778
и 10841 и обе цифровые ссылки. [Объявление издателя](https://www.dndbeyond.com/forums/d-d-beyond-general/release-issues-support/201008-quests-from-the-infinite-staircase-issues-and#c1) ·
[Сверка и SHA](../catalog/d07-powered-armor-source-boundary-2014.json)

### Пять пар предметов Phandelver

Фильтр Lost Mine of Phandelver даёт пять строк. Фильтр Phandelver and Below
даёт 21 на двух страницах. Dragonguard, Hew, Lightbringer, Spider Staff и
Staff of Defense имеют по два цифровых ID. Старые адреса ведут ко входу
в книгу Lost Mine of Phandelver, новые — к товару Phandelver and Below.
В стартовом объявлении издатель отдельно перечисляет пять старых
карточек как Legacy. Руководство Adventurers League на с. 43 связывает
переработку с приключением, опубликованным в Starter Set в 2014 году.
[Старый фильтр](https://www.dndbeyond.com/magic-items?filter-source=8) ·
[Поздний фильтр](https://www.dndbeyond.com/magic-items?filter-source=113) ·
[Объявление издателя](https://www.dndbeyond.com/forums/d-d-beyond-general/release-issues-support/179868-phandelver-and-below-the-shattered-obelisk-issues#c1) ·
[Руководство AL](https://media.dndbeyond.com/compendium-images/ddal/reference-docs/03-2024/d%26d-adventurers-league-adaptation-guides-v2.4.pdf#page=43)

Оба посоха помечены как требующие настройки в обоих указателях.
У поздних карточек в метках перечислены бард, чародей, колдун и волшебник.
В старых строках такой метки нет. Это различие в указателе. Точные
требования к настройке и расходу зарядов требуют сверки самих правил.
[Staff of Defense](https://www.dndbeyond.com/magic-items/7247089-staff-of-defense) ·
[Spider Staff](https://www.dndbeyond.com/magic-items/7247088-spider-staff)

В позднем фильтре 12 строк с наблюдениями источника 202 и четыре материала
Dungeon Master's Guide. Dragonguard, Hew и Lightbringer совпадают по имени
с наблюдениями старого источника 110, сохраняя новые издательские адреса.
У Netherese Ring of Protection и Statuette of Augury нет точного
совпадения в исходном реестре. Полные тексты, печатные версии и права
на публикацию остаются открытыми. [Запись сверки](../catalog/d07-phandelver-item-version-boundary-2014.json)

### Pixie Dust и Faerie Dust в двух приключениях

Эррата WotC v2.0 для Storm King's Thunder меняет название с pixie dust
на faerie dust в двух местах первой главы, Treasure и Development,
на с. 35 книги. Оба изменения указаны на с. 1 PDF и в соответствующих
разделах цифровой эрраты. В полном фильтре предметов Storm King's
Thunder из 20 строк собственной карточки под двумя этими названиями
не найдено. Сохранено исходное наблюдение dndsu:items:2415 (132).
[PDF эрраты](https://media.wizards.com/2021/dnd/downloads/SKT-Errata.pdf#page=1) ·
[Цифровая эррата](https://www.dndbeyond.com/sources/dnd/sae/storm-kings-thunder#Treasure) ·
[Фильтр](https://www.dndbeyond.com/magic-items?filter-source=12)

В Witchlight сохранено имя Pixie Dust. Карточка 3895572 помечена как
необычный чудесный предмет и ведёт к товару Witchlight. Эта строка
находится среди 26 результатов фильтра на двух страницах и соответствует
наблюдению dndsu:items:2839 (151). Правка Storm King's Thunder относится к
двум указанным разделам. Сопоставление эффектов двух версий и права на
публикацию остаются открытыми. [Фильтр Witchlight](https://www.dndbeyond.com/magic-items?filter-source=79) ·
[Карточка](https://www.dndbeyond.com/magic-items/3895572-pixie-dust) ·
[Сверка и SHA](../catalog/d07-pixie-dust-version-boundary-2014.json)

### Три заклинания Lost Laboratory of Kwalish

По фильтру источника найдены три отдельные цифровые карточки. Уровень,
школа, компоненты и отметки концентрации совпали с ранее сохранёнными
метаданными. Полный текст приложения E не получен. Его ссылка и все три
адреса заклинаний ведут к товару Kwalish. [Фильтр издателя](https://www.dndbeyond.com/spells?filter-source=40) ·
[Оглавление](https://www.dndbeyond.com/sources/dnd/llok)

| Заклинание | Круг | Наблюдение источника 153 |
| --- | --- | --- |
| Стая фамильяров | 2 | dndsu:spells:3847 |
| Гальдерова башня | 3 | dndsu:spells:3849 |
| Быстрый гонец Гальдера | 4 | dndsu:spells:3848 |

В проверенных фильтрах колдуна видны «Стая фамильяров» и «Быстрый гонец
Гальдера». У волшебника видны все три. Результаты обеих групп фильтров
5e и 5.5e совпали. Это свойство указателя. Печатные версии и доступность
в редакторе персонажа остаются на сверке. Точные три названия по 403
страницам SRD 5.1 не найдены, контрольное Find Familiar найдено.
Основание для публикации текста в СКАЗ остаётся открытым.
[Колдун 5e](https://www.dndbeyond.com/spells?filter-source=40&filter-class=7) ·
[Волшебник 5e](https://www.dndbeyond.com/spells?filter-source=40&filter-class=8) ·
[SRD 5.1](https://media.wizards.com/2023/downloads/dnd/SRD_CC_v5.1.pdf) ·
[Сверка и SHA](../catalog/d07-kwalish-spell-source-boundary-2014.json)

### Семь заклинаний Acquisitions Incorporated

Оглавление книги ссылается на New Spells. Фильтр издателя возвращает семь
отдельных карточек. На 03.12.2026 их прямые адреса перенаправляли к товару
книги; текст заклинаний при этой сверке не читался.
[Оглавление](https://www.dndbeyond.com/sources/dnd/ai) ·
[Фильтр издателя](https://www.dndbeyond.com/spells?filter-source=44)

У Gift of Gab и Jim’s Glowing Coin рядом с компонентами видна литера R.
Сохранённая проекция содержит V/S/M и S/M соответственно. Сверка сохраняет
обе версии поля, а также звёздочку рядом со временем накладывания Gift of
Gab. Значение этих отметок в полных правилах и условия компонентов ещё
предстоит подтвердить. У Jim’s Magic Missile собственный цифровой адрес
и отдельное наблюдение dndsu:spells:2341. Связь с Magic Missile из SRD
и тождество механик не установлены. Права на публикацию текста, полная
редакция и состав канонического каталога остаются на отдельной проверке.
[Сверка семи карточек и SHA](../catalog/d07-acquisitions-spell-index-2014.json)

### Пять заклинаний Strixhaven: A Curriculum of Chaos

У пяти заклинаний отдельные адреса D&D Beyond и совпадающие сохранённые
метаданные. Звёздочки рядом с реакцией Silvery Barbs и областью Wither
and Bloom сохранены как часть указателя. Пять карточек и глава 2 ведут к
товару Strixhaven. [Оглавление главы](https://www.dndbeyond.com/sources/dnd/sacoc) ·
[Фильтр издателя](https://www.dndbeyond.com/spells?filter-source=80)

Две открытые статьи издателя уточняют условия для будущей проверки:
Silvery Barbs реагирует на успешный бросок, заставляет использовать
меньший результат и даёт другому существу преимущество на один следующий
подходящий бросок в течение минуты. Заклинатель может выбрать и себя.
Wither and Bloom использует область 10 футов и спасбросок
Телосложения, базовый урон 2к6 некротической энергией. Лечение
расходует кость хитов получателя; при повышении круга растут урон
и разрешённое число костей. Статьи служат источником перечисленных
условий. Полный текст, точная редакция и право размещения правил
остаются открытыми. [Статья о Silvery Barbs](https://www.dndbeyond.com/posts/1371-silvery-barbs-snatch-a-victory-from-the-jaws-of) ·
[Статья о Wither and Bloom](https://www.dndbeyond.com/posts/1339-wither-and-bloom-heal-allies-kill-enemies-with-one) ·
[Сверка и SHA](../catalog/d07-strixhaven-spell-index-2014.json)

### Семь заклинаний Fizban и граница плейтеста

Семь цифровых карточек сопоставлены с наблюдениями источника 152.
Пять пар имеют одинаковые английские названия. Flame Stride и Icingdeath’s
Frost отмечены как возможные предшественники Ashardalon’s Stride и Rime’s
Binding Ice. PDF Draconic Options явно помечен как плейтест, который
владелец исключил из общего каталога. Тождество редакций не установлено.
[Фильтр издателя](https://www.dndbeyond.com/spells?filter-source=81) ·
[Оглавление главы](https://www.dndbeyond.com/sources/dnd/ftod) ·
[Плейтест, с. 5–7](https://media.wizards.com/2021/dnd/downloads/UA2021-DraconicOptions.pdf#page=5)

| Наблюдение | Плейтест | Опубликованный указатель |
| --- | --- | --- |
| Fizban’s Platinum Shield | Одно действие | Одно бонусное действие |
| Draconic Transformation | В эффекте конус 30 футов | Конус 60 футов |
| Icingdeath’s Frost и Rime’s Binding Ice | В заголовке 15 футов, в эффекте 30 | Конус 30 футов |
| Nathair’s Mischief | Компоненты S и M | S и M. В сохранённой проекции V и M |

Доступные метаданные подтверждают расхождения и не определяют полный
текст, версию карточки или права на публикацию. Карточки и глава
перенаправляют к товару книги. Рабочий каталог и расчёты сохраняют
прежний состав. [Сверка и SHA](../catalog/d07-fizban-spell-playtest-boundary-2014.json)

### Пятнадцать наблюдений Dunamancy из Wildemount

Публичный фильтр Wildemount вернул одну строку Shape Water. Это тот
же цифровой адрес, который уже наблюдался в указателях XGE и EEPC.
Открытый поиск по имени Gift of Alacrity вернул пустой результат, а
прямая ссылка на это заклинание сохранилась в статье издателя.
По этим двум выборкам состав книги определять нельзя.
[Фильтр](https://www.dndbeyond.com/spells?filter-source=59) ·
[Более ранняя сверка Shape Water](../catalog/xge-eepc-spell-locators-2014.json)

В статье издателя указаны 15 заклинаний главы 4. Сохранены все 15 исходных
наблюдений и десять отдельных издательских ссылок. Ссылок из проверенной
статьи ещё нет у Fortune’s Favor, Immovable Object, Wristpocket, Gravity
Sinkhole и Time Ravage. Десять прямых адресов и ссылка главы ведут к
товару Wildemount. [Оглавление](https://www.dndbeyond.com/sources/dnd/egtw) ·
[Пояснение издателя](https://www.dndbeyond.com/posts/757-spell-spotlight-dunamancy)

Статья описывает обычный доступ для школ гравитургии и хронургии и
допускает решение мастера для других заклинателей. Какой именно школе
положено каждое заклинание, ещё предстоит сверить с опубликованной
таблицей. В СКАЗ для этого применяется принцип предупреждения и ручного
выбора. Глава, полный текст, редактор персонажа и права публикации
остаются открытыми. [Сверка и SHA](../catalog/d07-wildemount-dunamancy-locators-2014.json)

### Двадцать одно заклинание Tasha и пересечения с другими книгами

В двух страницах фильтра Tasha найдена 21 карточка. Четыре строки у
Tasha и Sword Coast Adventurer’s Guide имеют одни и те же цифровые ID
2410–2413. Их метаданные совпадают, а прямые адреса ведут к товару SCAG.
Blade of Disaster с ID 654072 виден также у Icewind Dale. Прямой адрес
ведёт к этой книге. Эти наблюдения сохраняют отдельные источники и не
доказывают совпадение печатных редакций.
[Указатель Tasha](https://www.dndbeyond.com/spells?filter-source=67) ·
[SCAG](https://www.dndbeyond.com/spells?filter-source=13) ·
[Icewind Dale](https://www.dndbeyond.com/spells?filter-source=66)

Эррата SCAG 2.2 уточняет радиус в поле дальности у четырёх заговоров: 5 футов у
Booming Blade, Green-Flame Blade и Sword Burst, 15 у Lightning Lure.
У двух заговоров с оружием материальный компонент требует оружие
ближнего боя стоимостью от 1 см. Страница PDF содержит разрешение
на печать и копирование для личного использования. Основание для
публикации текста и полная сверка редакций остаются открытыми.
[Эррата, с. 2](https://media.wizards.com/2021/dnd/downloads/SCAG-Errata.pdf#page=2) ·
[Отчёт и SHA](../catalog/d07-tasha-scag-spell-boundary-2014.json)

### Два заклинания Icewind Dale и три формы магенов

В указателе осталось две самостоятельные записи источника 120 после
сверки общего Blade of Disaster. Create Magen — заклинание 7-го круга,
Frost Fingers — 1-го. Поиск по бестиарию книги возвращает три самостоятельные
карточки конструктов среднего размера: Demos Magen (ПО 2), Galvan Magen
(ПО 3) и Hypnos Magen (ПО 1). Все пять прямых ссылок ведут к товару книги.
[Указатель заклинаний](https://www.dndbeyond.com/spells?filter-source=66) ·
[Поиск магенов](https://www.dndbeyond.com/monsters?filter-source=66&filter-search=Magen)

В оглавлении подтверждены раздел Wizard Spells приложения D и отдельное
приложение C о существах. Сотрудник D&D Beyond 15.09.2020 сообщил о
выдаче трёх дополнительных существ при покупке Create Magen. Этот
комментарий описывает состояние на дату публикации. Полные правила
и статблоки, актуальные условия покупки и право на публикацию остаются
открытыми. [Оглавление](https://www.dndbeyond.com/sources/dnd/idrotf) ·
[Ответ сотрудника](https://www.dndbeyond.com/forums/d-d-beyond-general/release-issues-support/81555-icewind-dale-rime-of-the-frostmaiden-issues-and?page=2#c34) ·
[Отчёт и SHA](../catalog/d07-rime-spell-magen-boundary-2014.json)

### Два заклинания Astral Adventurer’s Guide

Указатель Spelljammer возвращает Air Bubble и Create Spelljamming Helm.
Сохранены два исходных ID, в том числе наблюдение с английским названием
Creating spelljamming helm. Публичные поля Air Bubble указывают 2-й круг
и 24 часа, у Create Spelljamming Helm — 5-й круг и касание.
Оглавление связывает их с разделом Spells главы об астральных
путешествиях. Обе карточки и глава ведут к товару Spelljammer.
[Фильтр издателя](https://www.dndbeyond.com/spells?filter-source=90) ·
[Оглавление Astral Adventurer’s Guide](https://www.dndbeyond.com/sources/dnd/sais/aag)

В проверенном разделе открытой эрраты есть поправки с явными заголовками
Backgrounds и Speed. Отдельных заголовков двух заклинаний в этом разделе
нет. Печатные версии, полный текст и основание для публикации в СКАЗ
остаются открытыми. [Эррата](https://www.dndbeyond.com/sources/dnd/sae/spelljammer-adventures-in-space) ·
[Отчёт и SHA](../catalog/d07-spelljammer-spell-source-2014.json)

### Два заклинания Sigil and the Outlands

У Gate Seal и Warp Sense отдельные ID карточек и именные ссылки из
оглавления первой главы. Указатель показывает Gate Seal 4-го круга:
дальность 60 футов и значок куба 30 футов. Warp Sense указан на 2-м круге
с концентрацией. Обе карточки и глава ведут к товару Planescape.
[Фильтр издателя](https://www.dndbeyond.com/spells?filter-source=114) ·
[Оглавление Sigil and the Outlands](https://www.dndbeyond.com/sources/dnd/paitm/sato)

Точные два названия в закреплённом SRD 5.1 не найдены. Контрольный заголовок
отдельного заклинания Gate найден на PDF-странице 148. Полные правила,
печатная редакция и права публикации остаются открытыми.
[SRD 5.1](https://media.wizards.com/2023/downloads/dnd/SRD_CC_v5.1.pdf) ·
[Отчёт и SHA](../catalog/d07-planescape-spell-source-2014.json)

### Три заклинания The Book of Many Things

Указатель возвращает шесть строк. В трёх новых карточках закреплены
Antagonize, Spirit of Death и Spray of Cards. Остальные три адреса
также найдены по точным запросам к фильтру PHB 2014: Mansion (2362),
Resilient Sphere (2349) и Hideous Laughter (2320). Прямые карточки
ведут к соответствующим товарам. Оглавление нового источника
помещает Spells в главу Sage.
[Фильтр издателя](https://www.dndbeyond.com/spells?filter-source=109) ·
[Оглавление](https://www.dndbeyond.com/sources/dnd/tbomt)

В помеченном плейтесте Wonders of the Multiverse есть три одноимённых
заклинания. Сопоставление показывает различия, а тождество редакций
остаётся открытым. У Spirit of Death плейтест указывает концентрацию
до одной минуты, опубликованный указатель — один час с концентрацией.
House of Cards и Summon Warrior Spirit присутствуют в черновике
и отсутствуют в проверенной выдаче книги. Плейтест исключён из
общего каталога. Печатные версии и права на публикацию остаются
открытыми. [Плейтест, с. 10–11](https://media.wizards.com/2022/dnd/downloads/UA2022-WondersoftheMultiverse.pdf#page=10) ·
[Отчёт и SHA](../catalog/d07-many-things-spell-boundary-2014.json)

### Encode Thoughts из Guildmasters’ Guide to Ravnica

Указатель возвращает Encode Thoughts и Chaos Bolt. Прямой адрес
Chaos Bolt совпадает с ранее найденной карточкой Xanathar и ведёт
к товару той книги. Encode Thoughts имеет свой ID 83532. В указателе
это заговор очарования с компонентом S. Он виден в обеих проверенных
группах фильтров волшебника, 5e и 5.5e.
[Указатель Ravnica](https://www.dndbeyond.com/spells?filter-source=38) ·
[Прежняя сверка Xanathar](../catalog/xge-eepc-spell-locators-2014.json)

Отдельно сохранено оглавление Dimir Operative и Dimir Guild Spells.
В ответе от 16.09.2021 сотрудник издателя пояснил, что предыстория
добавляет заговор в список доступных и его ещё нужно выбрать при
изучении. Правило доступности не выводится из двух фильтров.
Полные правила, актуальное поведение редактора персонажа и права
публикации остаются открытыми.
[Оглавление](https://www.dndbeyond.com/sources/dnd/ggtr) ·
[Ответ сотрудника](https://www.dndbeyond.com/forums/d-d-beyond-general/bugs-support/63598-dimir-operative-spells#c9) ·
[Отчёт и SHA](../catalog/d07-ravnica-encode-thoughts-boundary-2014.json)

## Мантия архимага: версия и основание

Запись наблюдения dndsu:items:127 относится к источнику 101. Сейчас
у неё нет кандидата в локальном каталоге. Мантия глаз имеет собственное
наблюдение dndsu:items:128 и отдельную механику. Сверка 29.11.2026
уточняет источник для отдельной будущей карточки.
[Реестр наблюдений](../catalog/scope-register-2014.json).

| Свидетельство | Что подтверждено |
| --- | --- |
| [SRD 5.1 CC, с. 239](https://media.dndbeyond.com/compendium-images/srd/5.1/SRD_CC_v5.1.pdf#page=239) | Легендарный чудесный предмет. Настройка доступна чародею, колдуну или волшебнику при соответствии мировоззрения цвету мантии. Без доспеха базовый КД равен 15 + модификатор Ловкости. Действуют преимущество на спасброски от заклинаний и прочих магических эффектов и бонус +2 к СЛ и атакам заклинаниями. |
| [Карточка DMG 2014, 11422918](https://www.dndbeyond.com/magic-items/11422918-robe-of-the-archmagi) · [базовые правила 2014](https://www.dndbeyond.com/sources/dnd/basic-rules-2014/magic-items#RobeoftheArchmagi) | Совпадают классы, условие мировоззрения и три эффекта. Карточка явно помечена Legacy и DMG 2014. |
| [Карточка 4742](https://www.dndbeyond.com/magic-items/4742-robe-of-the-archmagi) · [базовые правила 2024](https://www.dndbeyond.com/sources/dnd/br-2024/magic-items-a-z#RobeoftheArchmagi) | Те же три числовых и игровых эффекта, те же классы настройки. Условие цвета и мировоззрения отсутствует. |
| [Журнал D&D Beyond от 14 апреля 2026](https://www.dndbeyond.com/changelog) | Указано цифровое исправление версии под DMG 2014. Журнал не уточняет, какое поле или адрес менялись. Наличие условия в SRD позволяет установить версию независимо от записи в журнале. |

Для собственного русского изложения подходит подтверждённый фрагмент
SRD 5.1 с атрибуцией и указанием изменений. Издательские карточки служат
сверкой редакции. Основание для копирования русского текста dnd.su
остаётся неустановленным. [Условия SRD, с. 1](https://media.dndbeyond.com/compendium-images/srd/5.1/SRD_CC_v5.1.pdf#page=1).

Следом подготовить собственное изложение с независимой проверкой 2014,
отдельным ID и проверкой настройки как предупреждения при ручном вводе.
Печатная история и точная цифровая правка остаются открытыми. Учёт
покрытия и приложение в этой сверке не меняются.

## Импорт карточки Мантии архимага

[Отдельный пакет](../catalog/srd51-robe-of-the-archmagi.json) привязан к
SRD 5.1 CC, с. 239, с [проверяемым SHA и указателем](../catalog/srd51-robe-of-the-archmagi.coverage.json).
В карточку вошли три класса настройки, три сочетания цвета с
мировоззрением, КД без доспеха, преимущество на спасброски против
магии и оба бонуса +2. Условие показано в характеристиках карточки,
эффекты учитываются вручную. ID отличается от Мантии глаз.

Edge 390×844, Уголь, вымышленная игра. Обычная форма предпросмотрела
одну запись, повтор показал одно совпадение. Поиск RU и EN открыл
ту же карточку. Условие класса и цвета доступно при чтении.
Проверены ссылки на настройку и ношение. Игрок добавил один предмет
в инвентарь, хиты, КД и остальное состояние листа сохранились.
Ревизия увеличилась на 1. [Кадр карточки](design/qa/robe-of-the-archmagi-77/imported-card.png).

Проверено обычным импортом и штатной установкой. Иллюстрация и версии
PNG проверены в трёх темах. [Карточка, поставка и арт](design/qa/robe-of-the-archmagi-77.md).
Следом у остальных спорных единиц D07 проверить право публикации и версию.


## Камень удачи · источник и отдельный импорт

Наблюдение `dndsu:items:82` сопоставлено с Stone of Good Luck
(Luckstone) на с. 246 SRD 5.1. Это необычный чудесный предмет.
Настроенный владелец получает +1 к проверкам характеристик и
спасброскам, пока носит камень при себе. Инициатива входит в
проверки Ловкости, поэтому бонус применяется к ней один раз.
Броски атаки в эту группу не входят.
[Предмет, с. 246](https://media.wizards.com/2023/downloads/dnd/SRD_CC_v5.1.pdf#page=246) ·
[Инициатива, с. 90](https://media.wizards.com/2023/downloads/dnd/SRD_CC_v5.1.pdf#page=90).

Право на подготовленное русское изложение основано на
[лицензионном листе SRD](https://media.wizards.com/2023/downloads/dnd/SRD_CC_v5.1.pdf#page=1).
Файл издателя проверен по SHA-256, атрибуция и изменения указаны
в карточке. Проклятый камень удачи, наблюдение `dndsu:items:2368`,
остаётся отдельной единицей со своим основанием прав.

[Импорт](../catalog/srd51-stone-of-good-luck.json) ·
[Страница и SHA-256](../catalog/srd51-stone-of-good-luck.coverage.json).
Штатная подборка нужна для ссылок на настройку и ношение.
Edge 390×844, Уголь, вымышленная игра. Проверены предпросмотр, повтор, поиск RU и EN и добавление в
инвентарь. [Кадр](design/qa/stone-of-good-luck-77-import.png).
Бонус учитывается вручную. [Штатная карточка и оригинальный арт](design/qa/stone-of-good-luck-77.md)
проверены отдельным обновлением. Основание проклятого варианта остаётся отдельно.


## Три предмета Ghosts of Saltmarsh · 30.11.2026

[Таблица Adventurers League Adaptation Guides v2.4, с. 32](https://media.dndbeyond.com/compendium-images/ddal/reference-docs/03-2024/d%26d-adventurers-league-adaptation-guides-v2.4.pdf#page=32)
называет Cursed Luckstone, Helm of Underwater Action и Charm of Plant Command
в разделе предметов Ghosts of Saltmarsh. Это три исходных наблюдения
`2368`, `2369` и `2370` источника 128. Документ разрешает
печатать и копировать его для личного использования.

[Оглавление издания](https://www.dndbeyond.com/sources/dnd/gos) указывает Appendix B.
[Публичная ссылка приложения](https://www.dndbeyond.com/sources/gos/magic-items) перенаправила
в [магазин издателя](https://marketplace.dndbeyond.com/category/SRC-00043). Полный текст предметов,
версия конкретных правил и основание их публикации требуют отдельного
доступа и проверки. Правила организованной игры в сводке не устанавливают
права на текст приложения.

Поиск точных английских имён по 403 страницам [SRD 5.1 CC](https://media.wizards.com/2023/downloads/dnd/SRD_CC_v5.1.pdf)
не нашёл ни одного из трёх заголовков. Для воспроизведения получить
PDF с указанным SHA-256, извлечь текст каждой страницы через pypdf,
сжать пробелы и перевести в нижний регистр. Обычный Stone of Good Luck
на с. 246 сохранён под своим ID и своим основанием.
[Наблюдения, адреса, страницы и SHA](../catalog/d07-saltmarsh-item-locators-2014.json).

### Фильтр Saltmarsh и уточнение Adventurers League

В цифровом фильтре восемь строк. У всех шести наблюдений источника 128
есть точные английские заголовки и отдельные ID издателя. Все шесть ссылок
ведут к Ghosts of Saltmarsh. Это совпадает с заявленным числом предметов
на странице приключения. Nolzur's Marvelous Pigments и Tentacle Rod
ведут к Dungeon Master's Guide и сохраняют наблюдения источника 101.
Три маршрута подтверждены по тем же ID в предыдущих индексах, пять
сверены напрямую. [Фильтр Ghosts of Saltmarsh](https://www.dndbeyond.com/magic-items?filter-source=43) ·
[Страница издателя](https://marketplace.dndbeyond.com/short/SRC-00043)

Руководство Adventurers League v2.4 на с. 32 задаёт для Pressure Capsule
длительность один час. Публичная эррата приключения не упоминает
Pressure Capsule. Один час относится к проверенному документу лиги.
Длительность в исходном приложении B и право на публикацию правил в СКАЗ
ещё требуют сверки. [Руководство AL, с. 32](https://media.dndbeyond.com/compendium-images/ddal/reference-docs/03-2024/d%26d-adventurers-league-adaptation-guides-v2.4.pdf#page=32) ·
[Эррата](https://www.dndbeyond.com/sources/dnd/sae/ghosts-of-saltmarsh) ·
[Маршруты и SHA](../catalog/d07-saltmarsh-item-index-boundary-2014.json)

```sh
python scripts/audit-saltmarsh-item-index-2014.py CAPTURES --checked-on 2026-12-03 --output REPORT.json
node --test tests/d07-saltmarsh-item-locators.test.mjs
```

## Проверка и обновление

```sh
node scripts/audit-source-rights-2014.mjs
node --test tests/source-rights-audit.test.mjs tests/catalog-input-hashes.test.mjs
node scripts/verify-catalog-input-hashes.mjs
```

Обычный запуск только читает и обнаруживает устаревший отчёт. После рассмотрения изменившихся входов явно выполнить `node scripts/audit-source-rights-2014.mjs --write`. Четыре входных JSON закреплены нормализованными SHA; отдельный SHA всего массива bundled entries обнаруживает изменения текста при прежних метаданных. Проверка воспроизводимости заново читает фактическую allowlist через bundledCatalog, не расширяет её поиском файлов.

Отрицательные сценарии: другой SRD/поддельный домен/сторонний перевод под CC-декларацией; неверная страница/версия; пустые attribution/changes; повтор ID; неизвестная атрибуция; совпавший candidateId и даже upstream-декларация лицензии не превращаются в установленное основание. Входы не мутируются, отдельные namespace источников не сливаются по одинаковой строке ID.

## Передача

QA: независимо воспроизвести отчёт, проверить отрицательные сценарии и границы утверждений. Контент: для следующей публикации связать конкретную версию и используемый фрагмент с первичным основанием, отдельно указать происхождение русского текста; декларации без доказательств оставить открытыми. Геймдизайнер: проверить, что ограничения публикации не подменяют цель полного официального каталога и не запрещают личные исключения. D01–D06 и знаменатель/заключения D07 остаются открыты; этап закрывает владелец.

Выпуск приложения, браузер и Android неприменимы: новые файлы не подключены к runtime и не меняют интерфейс. Не переносить этот статус на непроверенный интерфейс PR104.

Рефлексия: полезный результат — одна воспроизводимая граница между метаданными и основаниями использования. Повторное чтение больших общих отчётов увеличивало вывод без новых фактов; далее выбирать только нужные поля. Предложение планировщику: испытывать эту диагностику при обновлении источников в следующем контентном PR (малая стоимость, риск принять нулевые findings за clearance компенсирован явными полями и тестами). Решение планировщика пока не принято.
