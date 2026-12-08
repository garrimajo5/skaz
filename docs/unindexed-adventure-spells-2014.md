# Заклинания в приключениях с пустой выдачей издателя

Проверка #77 от 08.12.2026 охватывает 26 публичных оглавлений и открытую главу Frozen Sick. Для всех 27 выбранных публикаций ранее зафиксировано по нулю результатов соответствующего фильтра заклинаний D&D Beyond. Игровые карточки сверены с существующими пакетами СКАЗ. Число публикаций и игровых единиц для полной приёмки 2014 остаётся открытым. [Задача #77](https://github.com/garrimajo5/skaz/issues/77) · [Снимок исходных фильтров](publisher-spell-filter-coverage-2014.md) · [Отчёт с URL и SHA-256](../catalog/unindexed-adventure-spells-2014.json).

| Свидетельство | Что подтверждено |
| --- | --- |
| Princes of the Apocalypse | У фильтра 10 ноль карточек. В оглавлении есть приложение B со списками и описаниями заклинаний. Введение к Elemental Evil Player’s Companion связывает заклинания пособия с этим приложением. У всех 43 названий из сверки пособия есть точные игровые ID в СКАЗ. |
| Frozen Sick | В открытом тексте главы три различные ссылки на заклинания. Сами страницы издателя указывают Basic Rules (2014). Все три имеют игровые карточки СКАЗ. |
| Curse of Strahd и Storm King’s Thunder | Поправки удаляют заговоры из книг Виктора и Касимира и задают особое время ряда заклинаний в действиях пяти NPC. Базовые карточки этих заклинаний присутствуют в СКАЗ. |
| Tomb of Annihilation и Frozen Sick | Wailing Winds относится к ловушке. Frigid Woe — болезнь из приключения, для которой требуется специальное противоядие. Оба условия относятся к приключению. |
| Остальные оглавления | Halls of Sacred Spells и Magic of Wyllowwood ведут к локациям. Living Spells — раздел существ. Sidebar: Tribal Spells относится к особенностям существ. В Keys from the Golden Vault явно обозначены три магических предмета. Содержимое закрытых глав остаётся предметом сверки. |

[Оглавление Princes of the Apocalypse](https://www.dndbeyond.com/sources/dnd/pota) · [Фильтр 10](https://www.dndbeyond.com/spells?filter-source=10) · [Введение EEPC 2016, с. 2](https://media.wizards.com/2016/downloads/DND/EE-Players-Companion.pdf#page=2) · [Поправки к печатным версиям](../catalog/pota-spell-errata-locators-2014.json).

[Открытая глава Frozen Sick](https://www.dndbeyond.com/sources/dnd/wa/frozen-sick) · [Понимание языков](https://www.dndbeyond.com/spells/2035-comprehend-languages) · [Вечный огонь](https://www.dndbeyond.com/spells/2048-continual-flame) · [Обнаружение магии](https://www.dndbeyond.com/spells/2065-detect-magic) · [Статус сверки книжной главы Wildemount](frozen-sick-publication-component-2014.md).

[Поправки CoS](https://media.wizards.com/2020/dnd/downloads/CoS-Errata.pdf#page=1) · [Поправки SKT](https://media.wizards.com/2020/dnd/downloads/SKT-Errata.pdf#page=1) · [Поправки ToA](https://media.wizards.com/2020/dnd/downloads/ToA-Errata.pdf#page=1).

Четыре прямых запроса к главам завершились после перенаправления в магазин издателя и тайм-аута чтения. Отдельно чтение PDF Dragonlance завершилось по тайм-ауту. Открытая HTML-страница поправок Dragonlance получена и содержит раздел о лунных дарах. У 43 позиций EEPC доказано наличие карточки в СКАЗ. Применимость отдельных поправок к версиям PotA проверяется по уже выделенным печатным источникам. [Поправки Dragonlance](https://www.dndbeyond.com/sources/dnd/sae/dragonlance-shadow-of-the-dragon-queen#LunarBoons) · [Сравнение пятого тиража](../catalog/eepc-pota-fifth-printing-comparison-2014.json).

## Воспроизведение

```sh
python scripts/audit-unindexed-adventure-spells-2014.py EARLY_DIR LATER_DIR CHAPTER_ATTEMPTS_DIR OPEN_FOLLOWUP_DIR EEPC_DIR --output REPORT_JSON
python -m unittest discover -s tests -p test_unindexed_adventure_spells_2014.py
```

Аргументы указывают на внешние папки с публичными снимками и их `capture.json`. Для PDF нужен `pypdf`. Состав каждой группы восстанавливается по URL в отчёте. Скрипт проверяет точный адрес, статус, размер и SHA перед чтением источников, после чего сопоставляет игровые записи по имени и редакции. Введение читается из сохранённого PDF EEPC 2016 года. Для Frozen Sick скрипт проверяет ссылки внутри тела статьи и отдельно проверяет атрибуцию трёх карточек. Повторный запуск на тех же снимках и версии входных файлов воспроизводит отчёт.

Следующий доступный шаг #77 — проверить оставшиеся фильтры с пустой выдачей и открытые материалы по ним. Для книг с доступным только оглавлением нужны точные главы или страницы, прежде чем считать весь их состав проверенным.

**Рефлексия контент-специалиста.** Пустая выдача привела к повторной сверке приложения PotA. Предложение планировщику — хранить в одной строке ссылку на индекс, оглавление и статус доступа к тексту. Это недорого для следующей группы источников и сохраняет видимыми ограничения приёмки.
