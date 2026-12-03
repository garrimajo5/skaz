# EEPC и PotA · инвентарь заклинаний 2014

Два открытых PDF Elemental Evil Player’s Companion дают полный список из 43 заголовков раздела Spell Descriptions. Все 43 совпадают по имени с исходными наблюдениями dnd.su источников 107 и 109. Круг, школа и ритуальность совпадают между двумя PDF и сохранённым снимком dnd.su по каждому ID. Create Bonfire находится на странице 16 оригинального PDF и на странице 17 альтернативного. Skywrite учтён как ритуал 2-го круга. [Оригинальный PDF Wizards](https://media.wizards.com/2015/downloads/dnd/EE_PlayersCompanion.pdf), [альтернативный PDF Wizards](https://media.wizards.com/2016/downloads/DND/EE-Players-Companion.pdf).

Издательское примечание на странице 2 оригинала связывает заклинания второй главы с приложениями Princes of the Apocalypse. Вторичный снимок сохраняет исходную атрибуцию 107 и 109. Точные формулировки приложения PotA, воспроизведение издания 109, различия правил между PDF и права требуют отдельных доказательств. Для семи выбранных заклинаний уже описаны [различия снимков и исправлений](design/ee-selected-source-comparison-2014.md).

[Инвентарь](../catalog/eepc-spell-inventory-2014.json) хранит исходные ID, страницы двух PDF и проверенные поля. Аудит закрепляет источники по SHA-256, берёт пары заголовок/классификация после начала раздела описаний и требует уникальных совпадений по имени. При извлечении он восстанавливает знак апострофа в притяжательном окончании в тех заголовках, где PDF-парсер выдаёт символ замены. Исходные имена dnd.su остаются в отчёте.

```sh
python scripts/audit-eepc-spell-inventory.py --original <EE_PlayersCompanion.pdf> --alternate <EE-Players-Companion.pdf>
python -m unittest discover -s tests -p test_eepc_spell_inventory.py
node --test tests/eepc-spell-inventory.test.mjs
```

Первый вызов сверяет результат с зафиксированным отчётом. При необходимости `--output` создаёт новый файл. Оригиналы PDF остаются вне Git.

## Сравнение описаний двух PDF

Сверены 43 описания на страницах 15–24 обоих закреплённых PDF.
В семи случаях извлечение совпало после сведения пробельных символов
к одному пробелу. Ещё в 34 совпала последовательность непробельных
символов. Два различия проверены на отрисованных страницах.

- **Erupting Earth, с. 17.** Во втором PDF прибавка к урону начинается
  с ячейки четвёртого круга, затем даёт 1к12 за каждый круг выше
  третьего. В первом PDF порог и база были на круг ниже.
  [Первый PDF](https://media.wizards.com/2015/downloads/dnd/EE_PlayersCompanion.pdf#page=17) ·
  [Второй PDF](https://media.wizards.com/2016/downloads/DND/EE-Players-Companion.pdf#page=17)
- **Whirlwind, с. 24.** Второй PDF требует выбрать видимую точку
  на земле в пределах дальности. В первом описании явного требования
  видимости нет. В эррате PotA есть отдельная правка этого заклинания
  для пятого тиража (с. 242 книги).
  [Первый PDF](https://media.wizards.com/2015/downloads/dnd/EE_PlayersCompanion.pdf#page=24) ·
  [Второй PDF](https://media.wizards.com/2016/downloads/DND/EE-Players-Companion.pdf#page=24) ·
  [Указатель PotA](../catalog/pota-spell-errata-locators-2014.json)

[Отчёт сравнения](../catalog/eepc-spell-descriptions-comparison-2014.json)
хранит ID, страницы и хеши извлечений. Текст в отчёт не включён.
Посимвольное сопоставление помогает найти изменения двух цифровых
снимков. Полная игровая интерпретация, сверка печатных XGE и PotA
и право публикации остаются открытыми.

Для воспроизведения запустить команду инвентаря с --compare-bodies.
Без --output результат сверяется с зафиксированным отчётом.

## Исправления к приложению B PotA

[Эррата PotA v1.5](https://media.wizards.com/2016/downloads/DND/PotA-Errata.pdf#page=2) содержит 22 заголовка поправок к описаниям и четыре добавления в списки классов. Вместе это 24 исходных ID: Tidal Wave и Whirlwind встречаются в обоих разделах. В пятом тираже в список чародея добавлены Absorb Elements, Tidal Wave и Whirlwind, в список волшебника добавлен Warding Wind.

У Catapult и Create Bonfire в пределах одного заголовка есть поправки с разными пометками тиража. [Постраничный реестр](../catalog/pota-spell-errata-locators-2014.json) сохраняет обе пометки, исходный ID и страницу книги. Исправления относятся к PotA. При выборе версии EEPC или XGE требуются сведения именно о ней. Пометка о будущем тираже не устанавливает, в каком тираже изменение фактически появилось.

Для воспроизведения выполнить `python scripts/audit-pota-spell-errata.py <PotA-Errata.pdf>`. Вход проверяется по SHA-256. Аудит восстанавливает переносы в словах «future» и «conjuration» в конкретных фрагментах извлечения. В отчёт входят заголовки, локаторы и пометки о тиражах. Полные формулировки и права остаются открытыми.

### Пятый тираж PotA и два PDF EEPC

Для шести правок описаний с пометкой пятого тиража проверена
формулировка ожидаемого изменения. В первом PDF она не найдена
ни у одного заклинания. Во втором найдены два совпадения: порог
усиления Erupting Earth и видимая точка у Whirlwind. Формулировки
правок к Catapult, Control Flames, Create Bonfire и Maximilian’s
Earthen Grasp не найдены в обоих PDF. Сверка Catapult и Create Bonfire
здесь относится только к части пятого тиража.
[Официальная эррата v1.5, с. 2–3](https://media.wizards.com/2016/downloads/DND/PotA-Errata.pdf#page=2)

В обоих PDF на с. 13 в списке чародея нет Absorb Elements первого
круга, Tidal Wave третьего и Whirlwind седьмого. На с. 14 в списке
волшебника нет Warding Wind второго круга.
[Первый PDF, с. 13–14](https://media.wizards.com/2015/downloads/dnd/EE_PlayersCompanion.pdf#page=13) ·
[Второй PDF, с. 13–14](https://media.wizards.com/2016/downloads/DND/EE-Players-Companion.pdf#page=13)

[Отчёт](../catalog/eepc-pota-fifth-printing-comparison-2014.json)
привязывает шесть описаний и четыре добавления к девяти исходным ID.
Для каждого сохранён адрес карточки из открытых индексов XGE и EEPC.
Печатные XGE и PotA, применимость примечаний о будущем тираже и право
публикации остаются открытыми.

Для воспроизведения запустить python scripts/audit-eepc-pota-fifth-printing.py
с аргументами --original, --alternate и --errata для трёх указанных PDF.
Все три файла проверяются по SHA-256. В отчёт входят страницы, результаты
проверок и ссылки.
