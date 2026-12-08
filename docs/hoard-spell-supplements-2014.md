# Заклинания из открытых приложений Hoard of the Dragon Queen · #77

В приложении WotC от 8 августа 2014 года 35 блоков описаний заклинаний на страницах 24–30. В приложении от 7 ноября 30 блоков на страницах 23–28. У цветного и печатного файлов ноября совпадает извлечённый текст каждой страницы раздела. У всех 35 заголовков есть игровые карточки с тем же кругом. «Эвардовы чёрные щупальца» сопоставлены с `srd51:2014:spell:black-tentacles`. [Август](https://media.wizards.com/2014/downloads/dnd/HoardDragonQueen_Supplement1.pdf#page=24) · [Ноябрь](https://media.wizards.com/2014/downloads/dnd/HoardDragonQueen_Supplement_v0.3.pdf#page=23) · [Печатная копия ноября](https://media.wizards.com/2014/downloads/dnd/HoardDragonQueen_Supplement_PF_v0.3.pdf#page=23).

В ноябрьском разделе убраны отдельные описания «Контрзаклинания», «Маскировки», «Ядовитых брызг», «Дребезгов» и «Огненной стены». Карточки всех пяти входят в СКАЗ. Отдельно в трёх документах разобраны два заголовка-указателя. `Antimagic Shell` для возможного применения игроком отсылает к «Преграде магии» 8-го круга. `Poison Cloud` в статблоке Фарблекса отсылает к заговору «Ядовитые брызги». Это ссылки из приключения на существующие карточки. Граница проверки охватывает опубликованные PDF, текст печатного приключения рассматривается отдельно. [Указатель Antimagic Shell](https://media.wizards.com/2014/downloads/dnd/HoardDragonQueen_Supplement_v0.3.pdf#page=23) · [Указатель Poison Cloud](https://media.wizards.com/2014/downloads/dnd/HoardDragonQueen_Supplement_v0.3.pdf#page=27).

Во всех трёх PDF «Посох огня» связывает «Огненные ладони», «Огненный шар» и «Огненную стену» с ценами 1, 3 и 4 заряда. Для «Дружбы с животными» все три PDF уточняют, что каждая ступень ячейки выше первой добавляет одного зверя. Это подтверждает и текст Basic Rules 2014. [Посох огня в PDF](https://media.wizards.com/2014/downloads/dnd/HoardDragonQueen_Supplement_v0.3.pdf#page=2) · [Справка СКАЗ о Посохе](design/staff-of-fire-casting-evidence-2014.md) · [Basic Rules 2014](https://www.dndbeyond.com/spells/1993-animal-friendship) · [DnD.su 5e14](https://5e14.dnd.su/spells/72-animal-friendship/).

Отчёт хранит SHA-256 исходных PDF, локаторы, ID, круг и отпечатки извлечённого текста страниц. Для воспроизведения сохрани три издательских файла в `CAPTURE_DIR` с именами `hotdq-supplement-v1.pdf`, `hotdq-supplement-v0-3.pdf`, `hotdq-supplement-pf-v0-3.pdf`. Нужны Node.js и Python с `pypdf`.

```sh
python scripts/audit-hotdq-spell-supplements-2014.py CAPTURE_DIR REPORT_JSON
```

[Структурированная сверка](../catalog/hoard-spell-supplements-2014.json). Следом #77 проверяет остальные доступные издательские тексты вне выборки фильтров. Сравнение заголовков устанавливает покрытие карточек, а полнота каждой карточки требует отдельной сверки игрового текста.
