# Заклинания Starter Set и Essentials Kit

Для #77 сверены два открытых оригинала Wizards of the Coast. Снимки закреплены SHA-256 в [наборе наблюдений](../catalog/introductory-spellbooks-2014.json). Страницы PDF и печатные номера Essentials различаются на одну страницу.

| Публикация | Разделы | Заговоры | 1-й | 2-й | 3-й | Всего |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Starter Set Rulebook, 2014 | Списки на с. 23, описания на с. 24–31 | 10 | 18 | 16 | 9 | 53 |
| Essentials Kit Rulebook, 2019, правила 2014 | Списки на с. 12, 14 и 22, описания на с. 51–62 | 16 | 24 | 20 | 14 | 74 |

[Starter Set, PDF с. 23](https://media.wizards.com/2020/dnd/downloads/dnd_starter_rulebook.pdf#page=23) · [Essentials, PDF с. 52](https://media.wizards.com/2020/dnd/downloads/dnd_essentials_rulebook.pdf#page=52).

У книг 51 общее название. Все 76 разных заклинаний открываются как игровые карточки редакции 2014 с русским описанием в проверенной установке СКАЗ. Среди них 75 карточек штатной подборки SRD и «Мантия крестоносца» из уже выпущенного дополнения PHB. В Starter Set все 53 описания сверены с двумя классовыми списками. В Essentials 72 из 74 описаний входят в списки барда, жреца или волшебника. Две оставшиеся карточки — «Божественное благоволение» и «Мантия крестоносца». В СКАЗ у «Мантии крестоносца» есть источник PHB и принадлежность паладину. [Мантия крестоносца, Essentials PDF с. 54](https://media.wizards.com/2020/dnd/downloads/dnd_essentials_rulebook.pdf#page=54) · [Карточка DnD.su 5e14](https://5e14.dnd.su/spells/156-crusaders-mantle/).

Проверены круг, школа, дистанция, время сотворения, компоненты, ритуал и наличие концентрации. Для дистанции «На себя» сравнён источник области, а геометрия оставлена в исходном наблюдении. Тест проверяет поиск по пяти классовым спискам. Всего 161 строка «класс — заклинание» из двух книг, включая повторы версий.

## Различия версий, которые видны в правилах

- В исходном Starter Set «Возрождение» относится к Вызову. Поправка к PHB и Essentials показывают Некромантию. СКАЗ использует Некромантию в игровой карточке и фильтре школы. [Starter Set, с. 29](https://media.wizards.com/2020/dnd/downloads/dnd_starter_rulebook.pdf#page=29) · [Essentials, PDF с. 60](https://media.wizards.com/2020/dnd/downloads/dnd_essentials_rulebook.pdf#page=60) · [Поправка PHB](https://www.dndbeyond.com/sources/dnd/sae/players-handbook-2014#Revivifyp272).
- Starter Set указывает два способа прервать «Убежище». Essentials также учитывает случай, когда защищённое существо наносит урон другому. В СКАЗ третье условие уже приведено в карточке. [Starter Set, с. 29](https://media.wizards.com/2020/dnd/downloads/dnd_starter_rulebook.pdf#page=29) · [Essentials, PDF с. 61](https://media.wizards.com/2020/dnd/downloads/dnd_essentials_rulebook.pdf#page=61) · [Поправка PHB](https://www.dndbeyond.com/sources/dnd/sae/players-handbook-2014#Sanctuaryp273).
- В Essentials «Левитация» ограничена незакреплённым предметом. В карточке СКАЗ это условие уже указано вместе с ограничением веса в 500 фунтов. [Essentials, PDF с. 58](https://media.wizards.com/2020/dnd/downloads/dnd_essentials_rulebook.pdf#page=58) · [Поправка PHB](https://www.dndbeyond.com/sources/dnd/sae/players-handbook-2014#Levitatep255).

## Повтор проверки

~~~sh
python scripts/audit-introductory-spellbooks-2014.py starter.pdf essentials.pdf /tmp/introductory-spellbooks-2014.json
cmp /tmp/introductory-spellbooks-2014.json catalog/introductory-spellbooks-2014.json
node --test tests/introductory-spellbooks-2014.test.mjs
~~~

Для извлечения использован pypdf 6.21.4. Проверка повторяет извлечение из обоих PDF, сверку с основной подборкой и дополнением PHB, поиск по кругу и классу. В репозитории сохранены факты, заголовки и номера страниц. Полные описания из открытых PDF проверялись только в указанных выше примерах, поэтому два совпавших заголовка сами по себе не подтверждают полное совпадение текстов.

Издатель указывает 30 заклинаний в коробочной версии Dragons of Stormwreck Isle 2022. Перечень в доступной карточке магазина отсутствует. Для этой книги нужен отдельный первичный экземпляр главы. [Страница издателя](https://marketplace.dndbeyond.com/adventures/starter-set).
