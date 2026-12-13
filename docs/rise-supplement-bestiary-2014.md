# Бестиарий The Rise of Tiamat Online Supplement · #77

В реестре зафиксированы 59 отдельных заголовков статблоков и один вариант «Псевдодракон-фамильяр». Имена, КД и порядок совпали в трёх официальных PDF. В ноябрьской версии раздел сдвинут на одну страницу. Приложение самой книги издатель выделяет отдельно. [Октябрь](https://media.wizards.com/2014/downloads/dnd/RiseTiamatSupplement.pdf#page=4) · [Октябрь для печати](https://media.wizards.com/2014/downloads/dnd/RiseTiamatSupplement_Printer.pdf#page=4) · [Ноябрь](https://media.wizards.com/2014/downloads/dnd/RiseTiamatSupplementv0.2.pdf#page=5).

- Юань-ти мерзость имеет КД 15, 127 хитов и ПО 7. В истинной форме у неё врождённые заклинания и мультиатака, а укус и сдавливание доступны и в форме змеи. В карточке открываются три заклинания, два вида оружия и три состояния. [Октябрь, с. 27](https://media.wizards.com/2014/downloads/dnd/RiseTiamatSupplement.pdf#page=27) · [Ноябрь, с. 28](https://media.wizards.com/2014/downloads/dnd/RiseTiamatSupplementv0.2.pdf#page=28).
- У псевдодракона-фамильяра те же числовые параметры, что у обычного псевдодракона. Добавлено условие добровольной связи: чувства доступны в пределах 1 мили, Сопротивление магии — в пределах 10 футов. Сам псевдодракон может оборвать связь. Из варианта доступен переход к обычному псевдодракону. [Октябрь, с. 21](https://media.wizards.com/2014/downloads/dnd/RiseTiamatSupplement_Printer.pdf#page=21) · [Ноябрь, с. 22](https://media.wizards.com/2014/downloads/dnd/RiseTiamatSupplementv0.2.pdf#page=22).

Текст двух новых блоков совпал во всех трёх PDF после нормализации пробелов. Остальные именованные записи сопоставлены по названию и КД с существующими карточками 2014. Для `Succubus` используется общий блок «Суккуб / инкуб» из SRD 5.1. У Дао сверены характеристики, врождённые заклинания и два разных механизма падения по карточке Princes. [Суккуб, с. 22](https://media.wizards.com/2014/downloads/dnd/RiseTiamatSupplement.pdf#page=22) · [Дао, с. 11](https://media.wizards.com/2014/downloads/dnd/RiseTiamatSupplement.pdf#page=11).

[Реестр](../catalog/rise-supplement-bestiary-2014.json) связывает заголовки с устойчивыми ID. Скрипт проверяет SHA исходных файлов, полный набор заголовков, КД, страницы и отдельный вариант. Поместите оригиналы в папку под именами `rise-supplement-v1.pdf`, `rise-supplement-printer.pdf` и `rise-supplement-v0-2.pdf`.

```sh
python scripts/audit-rise-supplement-bestiary-2014.py <папка-с-тремя-PDF>
node --test tests/rise-supplement-bestiary-2014.test.mjs
```

[Сверка 37 заклинаний из тех же файлов](rise-spell-supplements-2014.md) ведётся отдельно.

В рабочем `14a58c2` все 59 статблоков ищутся по закреплённым ID, вариант имеет те же параметры, что базовый псевдодракон. Подтверждены 11 ссылок и 37 заклинаний, из них 33 до 5-го круга. [Защищённый выпуск](https://github.com/garrimajo5/skaz/issues/77#issuecomment-7676691065).
