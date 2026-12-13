# Статблоки Princes of the Apocalypse Online Supplement

Издатель датирует оба PDF 8 апреля 2015 года и указывает версию 1.0 на обложке. На страницах 6–38 цветная и печатная копии содержат одинаковые 86 именных статблоков. Текст о правке защиты у Kuo-toa Monitor отсылает к Kuo-toa Whip и отмечен как вариант. Статблоки главы 7 и Basic Rules за пределами этого дополнения. [Цветной PDF](https://media.wizards.com/2015/downloads/dnd/PrincesApocalypse_AdvSupplementv1.0.pdf#page=6) · [Печатный PDF](https://media.wizards.com/2015/downloads/dnd/PrincesApocalypse_AdvSupplementv1.0_PrinterFriendly.pdf#page=6).

SHA-256 цветного файла `4140d76e9b1f782c8ee318b4dd2c1ad732338c9a3c42fe1eb5d30982fd38a5e0`, печатного `b8e7d7c8619291f1e607f6a998c8a80d192d5c437318227fb6112468b2222b55`. Для воспроизведения извлечь заголовки перед сочетанием размера и строки Armor Class, сверить двуколоночную страницу при пропуске, затем сопоставить английское имя в категории «Бестиарий». Для *Deep Gnome (Svirfneblin)* учтено имя *Deep Gnome*, у *Troglodyte* убраны пробелы, добавленные при извлечении.

В проверенном наборе `6cd8a302` совпадают 57 имён и их КД, из них два вошли через завершение Hoard. Сверка существующих записей ограничена именем и КД. Этот пакет добавляет пять из 29 отсутствующих.

| Запись | С. | ID |
| --- | ---: | --- |
| Ааракокра | 6 | `legacy:2014:monster:pota-supplement-aarakocra` |
| Ползающая рука | 12 | `legacy:2014:monster:pota-supplement-crawling-claw` |
| Кенку | 21 | `legacy:2014:monster:pota-supplement-kenku` |
| Пронзатель | 28 | `legacy:2014:monster:pota-supplement-piercer` |
| Дымовой мефит | 32 | `legacy:2014:monster:pota-supplement-smoke-mephit` |

После [выпуска ещё четырёх записей](pota-supplement-creature-controls-2014.md) в рабочем справочнике 66 из 86 статблоков. Остались Barlgura (9), Dao (13), Drow Mage (15), Fire Snake и Galeb Duhr (17), Gnoll Pack Lord (18), Half-Ogre (19), Jackalwere (21), Kuo-toa и Kuo-toa Archpriest (22), Kuo-toa Whip (23), Lizardfolk Shaman и Lizard King/Queen (24), Mezzoloth (26), Nycaloth (27), Orc Eye of Gruumsh и Orog (28), Revenant (29), Shadow Demon (32) и Umber Hulk (35).

Проверены пять записей, 12 внутренних переходов, оба языка и безопасный повтор установки. В Edge 159 размеры 1512×982, 820×1180, 1180×820 и 390×844, три темы. Из карточки Дымового мефита открываются «Пляшущие огоньки», после возврата фокус остаётся на ссылке. В вымышленной игре при 1180×820 карточка призыва показывает 22 базовых хита и длительность ослепления.

## Заклинания из открытого дополнения

На с. 39–55 цветного и печатного PDF совпали 84 заголовка, круги и нормализованный текст страниц. Подсчёт сверяет шрифт заголовков и строки времени накладывания. В рабочем каталоге `6cd8a30` для всех 84 подтверждены совпадающие круги, редакция 2014 и доступный игровой текст. Из них 80 относятся к заговорам и кругам 1–5. «Щупальца Эварда» и «Кислотная стрела Мелфа» сопоставлены с ID существующих карточек SRD. [Раздел заклинаний](https://media.wizards.com/2015/downloads/dnd/PrincesApocalypse_AdvSupplementv1.0.pdf#page=39) · [Ведомость по страницам и ID](../catalog/pota-spell-supplement-2014.json).

Для повторной проверки сохраните цветной PDF как `pota-supplement-v1.pdf`, печатный — как `pota-supplement-pf-v1.pdf` в одном каталоге. Потребуются Python с `pypdf` и Node.js.

~~~sh
python scripts/audit-pota-spell-supplement-2014.py CAPTURE_DIR REPORT_JSON
~~~

Сверка охватывает списки и круги этих двух PDF. Игровые формулировки отдельных карточек проверяются по своим источникам.

## Магические предметы

На с. 2–5 цветного и печатного PDF совпали 32 заголовка предметов. С учётом шести зелий силы великана, трёх вариантов Палочки боевого мага (+1, +2, +3) и одной напечатанной фигурки «Серебряный ворон» сверены 39 вариантов. Рабочий справочник на выпуске `608540f` содержит 32 варианта. Остаются семь предметов.

| Страница | Предметы |
| --- | --- |
| 2 | Driftglobe, Elixir of Health |
| 3 | Mariner’s Armor, Potion of Fire Breath |
| 4 | Potion of Invulnerability, Potion of Longevity, Tentacle Rod |

[Раздел предметов в PDF издателя](https://media.wizards.com/2015/downloads/dnd/PrincesApocalypse_AdvSupplementv1.0.pdf#page=2).
