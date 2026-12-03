# Последние 68 ссылок для строк индекса заклинаний 5e14

Сверка #77 воспроизводит 68 ссылок на цифровые карточки по 11 официальным публикациям. Для каждой строки закреплённый реестр пропусков и издательское свидетельство сходятся по исходному ID и адресу. Круг и русское имя берутся из реестра пропусков, английское имя — из цифрового указателя. «Создание руля спеллджамминга» сопоставлено через записанный в источнике вариант Creating spelljamming helm → Create Spelljamming Helm. Пять ссылок Уайлдмаунта сверены по издательскому сообщению о выпуске. [Исходная сверка индекса 5e14](../spell-catalog-gap-2014.md) · [Издательское сообщение Уайлдмаунта](https://www.dndbeyond.com/forums/d-d-beyond-general/release-issues-support/59558-support-thread-explorers-guide-to-wildemount)

| Публикация | Ссылки |
| --- | ---: |
| Guildmasters’ Guide to Ravnica | 1 |
| Acquisitions Incorporated | 7 |
| Explorer’s Guide to Wildemount | 15 |
| Tasha’s Cauldron of Everything | 21 |
| Icewind Dale: Rime of the Frostmaiden | 2 |
| Fizban’s Treasury of Dragons | 7 |
| Lost Laboratory of Kwalish | 3 |
| Strixhaven: A Curriculum of Chaos | 5 |
| Spelljammer: Adventures in Space | 2 |
| Planescape: Adventures in the Multiverse | 2 |
| The Book of Many Things | 3 |

С 42 ссылками PHB, 43 указателями EEPC и 52 ссылками XGE получается одна предпочтительная ссылка для каждой из 205 строк вне открытого SRD в закреплённом снимке DnD.su 5e14. Условия доступа определяет издатель. Предпочтительный адрес сохраняет происхождение и устойчивый ID. Ссылки не добавляют игровых карточек и полных описаний. Общий знаменатель официальной редакции задаётся отдельной сверкой проекта. [Условия выпуска и редакций](../catalog-source-decisions-2014.md) · [Пример официального указателя Квалиша](https://www.dndbeyond.com/sources/dnd/llok)

Ссылки подключены к отдельной выдаче справочника. Фильтр передаёт точное название выбранной публикации. Проверяем границы редакции, безопасный прямой адрес и наличие обычной карточки при поиске с совпадающим личным названием.

```sh
node --test tests/additional-publisher-links-contract.test.mjs tests/xge-publisher-links-contract.test.mjs tests/eepc-publisher-links-contract.test.mjs tests/spell-catalog-gap.test.mjs
```

[Серверная сверка](../../server/additional-spell-source-links.mjs) проверяет 68 точных адресов и 205 уникальных наблюдений во всех четырёх партиях. Edge подтвердил девять размеров в трёх темах, варианты названий, внешнюю ссылку по активации и возврат фокуса. На двух широких размерах сделан выбор каждого из 11 новых источников. Переход проверялся с имитированным ответом издателя. [Кадр](qa/additional-spell-publisher-links-77/complete.png).
