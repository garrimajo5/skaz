# Заклинания из открытых приложений The Rise of Tiamat · #77

В трёх официальных PDF издателя подтверждены 37 описаний, в том числе 33 от заговоров до пятого круга. У каждого заголовка есть карточка с тем же кругом. Разделы занимают страницы 29–37 в обоих октябрьских файлах и 30–38 в ноябрьском. Извлечённый текст каждой страницы совпал после удаления номеров и обозначения версии из колонтитулов и нормализации пробелов. [Октябрь](https://media.wizards.com/2014/downloads/dnd/RiseTiamatSupplement.pdf#page=29) · [Октябрь для печати](https://media.wizards.com/2014/downloads/dnd/RiseTiamatSupplement_Printer.pdf#page=29) · [Ноябрь](https://media.wizards.com/2014/downloads/dnd/RiseTiamatSupplementv0.2.pdf#page=30).

В каждом файле отдельно проверен заголовок `Permanent Image`. Он указывает на повышение «Большого образа» и ведёт к существующей карточке `srd51:2014:spell:major-image`. При ячейке от шестого круга «Большой образ» держится до рассеивания без концентрации. Этот локатор относится к варианту применения существующей карточки. [Отсылка в ноябрьском PDF](https://media.wizards.com/2014/downloads/dnd/RiseTiamatSupplementv0.2.pdf#page=36) · [SRD 5.1, с. 162](https://media.wizards.com/2023/downloads/dnd/SRD_CC_v5.1.pdf#page=162).

Сверка выделила две карточки для предметного исправления. В «Охранной руне» надо раскрыть момент появления эффекта, цель и центр области, место появления существ или ловушек. В «Замедлении» надо различить выпадение 1–10 и потерю уже отложенного заклинания. Эти пункты проверяются в игре после обновления карточек. [Руна, с. 33](https://media.wizards.com/2014/downloads/dnd/RiseTiamatSupplement.pdf#page=33) · [Замедление, с. 36](https://media.wizards.com/2014/downloads/dnd/RiseTiamatSupplement.pdf#page=36).

[Структурированная сверка](../catalog/rise-spell-supplements-2014.json) хранит SHA-256 PDF и нормализованных страниц. Номер страницы карточки равен начальной странице раздела в выбранном PDF плюс `pageOffset`. Файлы издателя сохрани как `rise-supplement-v1.pdf`, `rise-supplement-printer.pdf` и `rise-supplement-v0-2.pdf`. Проверка использует Node.js и Python с `pypdf`.

```sh
python scripts/audit-rise-spell-supplements-2014.py CAPTURE_DIR REPORT_JSON
python -m unittest discover -s tests -p test_rise_spell_supplements_2014.py
```

Вывод относится к заклинательному разделу трёх опубликованных приложений. Проверка полного текста печатного приключения остаётся отдельным критерием #77. Сверка [приложений Hoard of the Dragon Queen](hoard-spell-supplements-2014.md) воспроизводится с теми же данными после выделения общей проверки заголовков.
