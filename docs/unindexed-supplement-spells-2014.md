# Заклинания в остальных источниках с пустой выдачей издателя

Проверка #77 охватила оставшиеся 32 источника из 59 с пустой выдачей в закреплённой выборке D&D Beyond. Для всех 59 зафиксированы полученные страницы или причины, по которым их не удалось прочитать. Полный состав закрытых публикаций и канонический знаменатель 2014 остаются открытыми. [Закреплённая выборка](publisher-spell-filter-coverage-2014.md) · [Первые 27 источников](unindexed-adventure-spells-2014.md) · [Отчёт с URL и SHA-256](../catalog/unindexed-supplement-spells-2014.json).

| Полученная страница | Источники |
| --- | ---: |
| Публичное оглавление | 10 |
| Страница получения доступа | 8 |
| Открытая глава Spelljammer Creatures | 1 |
| Открытый PDF Curse of Strahd: Character Options | 1 |
| Переход в магазин с тайм-аутом чтения | 10 |
| Не получены заголовки ответа | 2 |

## Доказанные совпадения и границы

В открытой главе Spelljammer Creatures есть 13 разных ссылок на игровые карточки. Все издательские ID есть в закреплённых фильтрах Basic Rules 2014 или Player’s Handbook 2014. Для каждой найден постоянный ID СКАЗ. Двенадцать ссылок ведут к карточкам до пятого круга, Plane Shift — седьмой круг. Hunger of Hadar проверен и по точному URL издателя в игровом пакете СКАЗ. Источник карточки и место, где её использует существо, записаны отдельно. [Открытая глава](https://www.dndbeyond.com/sources/dnd/mcv1/spelljammer-creatures) · [Заклинания книги, фильтр 89](https://www.dndbeyond.com/spells?filter-source=89) · [Hunger of Hadar](https://www.dndbeyond.com/spells/2339-hunger-of-hadar).

- Fractine может заменить фокус «Наблюдения», когда находится в пределах 5 футов от заклинателя. Plane Shift упомянут как способ выйти из полуплана существа. [Fractine](https://www.dndbeyond.com/sources/dnd/mcv1/spelljammer-creatures#Fractine).
- Если Eldritch Lich погибает внутри Magic Circle, созданного для удержания нежити, особенность самого существа меняет результат его возрождения. [Eldritch Lich](https://www.dndbeyond.com/sources/dnd/mcv1/spelljammer-creatures#EldritchLich).
- Speak with Plants может помочь убедить Yggdrasti прекратить атаку. Результат зависит от ситуации. [Yggdrasti](https://www.dndbeyond.com/sources/dnd/mcv1/spelljammer-creatures#Yggdrasti).

Фильтр D&D vs. Rick and Morty даёт ноль. Оглавление показывает главу Spellcasting со списками и описаниями. Открытие главы перенаправляет на сообщение об окончании лицензии Adult Swim и прекращении продаж. Состав и отличия её печатных правил пока неизвестны. [Оглавление](https://www.dndbeyond.com/sources/dnd/ddvram) · [Сообщение издателя](https://www.dndbeyond.com/old-changelog/1365-update-on-d-d-vs-rick-and-morty).

Фильтр Curse of Strahd: Character Options имеет отдельный номер без строки в библиотечной выдаче. Открытый двухстраничный PDF издателя содержит предысторию Haunted One и таблицу Gothic Trinkets. В этих двух страницах отсутствуют признаки самостоятельного списка или описания заклинаний. [PDF](https://media.wizards.com/2016/downloads/DND/CoS_Character_Options.pdf) · [Предыстория](https://www.dndbeyond.com/backgrounds/34-haunted-one).

В статье об Heroes’ Feast для ведущих Raise Dead и Dominate Person приведены как примеры заклинаний пятого круга, доступных персонажам десятого уровня. Оба точных ID сверены с фильтром 2014 и карточками СКАЗ. Текст приключения при проверке не получен. Четыре главы Spelljammer Academy ведут на страницу получения доступа. [Статья издателя](https://www.dndbeyond.com/posts/1623-heroes-feast-the-joys-of-running-high-level) · [Оглавление Spelljammer Academy](https://www.dndbeyond.com/sources/dnd/sja).

## Проверка и продолжение

```sh
python scripts/audit-unindexed-supplement-spells-2014.py SUPPLEMENTS_DIR FINAL_A_DIR FINAL_B_DIR CHAPTERS_DIR FILTER_CAPTURES_DIR --output REPORT_JSON
python -m unittest discover -s tests -p test_unindexed_supplement_spells_2014.py
```

Первые четыре папки содержат публичные снимки и квитанции `capture.json`. Последняя содержит архивные страницы исходной выдачи с контрольными суммами. Скрипт проверяет точный адрес, статус и SHA перед чтением, сопоставляет контекст ссылок и сохраняет только метаданные. Для PDF нужен `pypdf`. На тех же снимках и версии входных файлов отчёт воспроизводится побайтно.

Следующий шаг #77 — проверить официальные версии с доступными текстами вне уже выбранных 80 фильтров и продолжить сверку других категорий. По закрытым главам нужен источник с проверяемой редакцией. Для добавления игровых карточек нужна точная самостоятельная запись, а условия из статблоков остаются свидетельствами применения к отдельному существу.

**Рефлексия контент-специалиста.** Больше времени заняла классификация фактических страниц после перенаправления. Предложение планировщику — сохранять конечный адрес и вид страницы в одной записи с исходным фильтром. Это ускорит повторную проверку и уменьшит риск принять витрину за прочитанную главу.
