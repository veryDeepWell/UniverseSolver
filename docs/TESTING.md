# Тестировщик UniverseSolver

## Правила с 24 декабря 2026 года

Агент вправе запускать проверки самостоятельно. Для экономии сначала воспроизводить проблему одним тестом или минимальной сценой. После исправления запускать этот тест и связанные с изменением проверки. Общий локальный прогон выполнять после серии связанных изменений, при смене игрового снимка или перед выпуском. Для правок только в документации достаточно `node tester.cjs --test check-docs-links` и проверки изменений. Повторять весь набор после каждой правки не требуется.

В отчёте о работе указывать результат, охват и оставшиеся ошибки. В чат выводить краткую сводку и существенные расхождения. Сетевые проверки нужны отдельно для проверки доступности ссылок. Проверка источника игровой механики требует чтения и сопоставления содержания.

[Два сбоя до обновления](BASELINE-2026-12.md) исправлены. Для быстрой проверки секции 07 и 4.8 использовать `node tester.cjs --test verify-prebattle,verify-status-control,verify-reaction-context,verify-release48`. Ожидания выводить независимо от результата симуляции. События проверять по типу, участнику и параметрам. [Охват выпуска](RELEASE-4.8.md).

Для [секции 14](SECTION-14.md) использовать `node tester.cjs --test verify-relics-14-01,verify-relic-audit,check-evidence`. Сверка с локальным снимком 4.8 запускается отдельно командой `node scripts/audit-relics-14.cjs`.

Для [секции 13](SECTION-13.md) использовать `node tester.cjs --test verify-roster-13-01,verify-roster-13-02,verify-roster-13-03,verify-roster-13-04,verify-roster-13-05,verify-roster-13-06,verify-roster-13-07,verify-roster-13-08,verify-roster-13-09,verify-roster-13-10,verify-resources,verify-five-stars,verify-release48,verify-team-goals`. Числовые строки каталога и прибавки рангов сверяет `node scripts/audit-roster-13.cjs`. В локальном снимке для сверки нужны также `AvatarServantConfig.json` и `AvatarServantSkillConfig.json`. Без аргумента скрипт обращается к закреплённому релизу.

Для [секции 12](SECTION-12.md) использовать `node tester.cjs --test verify-techniques,verify-prebattle,verify-encounters,verify-planner-build,verify-release48,verify-resources`. Сверка с релизом запускается отдельно через `node scripts/audit-techniques.cjs`. При наличии локального снимка передай `artifacts/test-results/raw48` первым аргументом.

Для [секции 11](SECTION-11.md) использовать `node tester.cjs --test verify-companions,verify-fourth-ten,verify-sixth-ten,verify-relic-audit,verify-resources,verify-encounter-replay`. Релизная сверка выполняется отдельно через `node scripts/audit-companions.cjs` или с локальным каталогом `artifacts/test-results/raw48` первым аргументом.

Для [секции 10](SECTION-10.md) использовать `node tester.cjs --test verify-encounters,verify-encounter-replay,verify-planner-build,verify-prebattle,verify-resources,verify-incoming,verify-hit-packets,verify-break-lifecycle,verify-team-goals`. Независимая сверка релизных таблиц и решений Гепарда запускается через `node scripts/audit-encounters.cjs`. При наличии локального снимка передай каталог `artifacts/test-results/raw48` первым аргументом. В обычный прогон сеть не входит.

Для [секции 09](SECTION-09.md) использовать `node tester.cjs --test verify-resources,verify-team-goals,verify-prebattle,verify-base-kits,verify-relic-audit,verify-planner-build,verify-encounter-replay`. Дополнительная сверка полей релизного снимка 4.8 выполняется через `node scripts/audit-resources.cjs` или с аргументом `artifacts/test-results/raw48` при наличии локальной копии. Для быстрой проверки двух рейтингов взяты четыре кандидата из полного перебора.

Для [секции 08](SECTION-08.md) использовать `node tester.cjs --test verify-incoming,verify-status-control,verify-counter-queue,verify-encounter-replay,verify-foundations,verify-planner-build`. Сверка групп спасения с неизменяемым снимком 4.8 запускается отдельно через `node scripts/audit-incoming.cjs`. Скрипт проверяет семь конфигураций и не устанавливает порядок двух эффектов с одинаковым приоритетом.

## Запуск

Нужен **Node.js 20 или новее**. Никаких `npm install` и серверов. Открой терминал в папке проекта и выполни:

```powershell
node tester.cjs
```

Появится полный каталог с категориями. Введи `all`, название категории или ID теста. Несколько ID/категорий можно перечислить через запятую. `q` — выход. Запускать можно и из другой папки, указав полный путь к `tester.cjs`: рабочую папку тестов запускатель выставляет сам.

## Команды

```powershell
node tester.cjs --list
node tester.cjs --all
node tester.cjs --category battle
node tester.cjs --category integrity,links,data
node tester.cjs --test verify-reaction-context
node tester.cjs --test check-html-links,verify-break
node tester.cjs --category network --timeout 1800000
node tester.cjs --all --network --timeout 1800000
node tester.cjs --all --fail-fast
```

`--timeout` — ограничение **на один тестовый процесс**, в миллисекундах; по умолчанию 300000. Просроченный процесс завершается, получает TIMEOUT, остальные тесты продолжаются. Внешние ссылки вынесены в `network`: обычный `--all` работает без сети. HTTP 403/429 и таймауты означают невозможность подтвердить доступность, а не доказанное отсутствие страницы. Сетевая проверка может занять много времени.

## Категории

| Категория | Что проверяет |
| --- | --- |
| integrity | Структура папок, синтаксис всех скриптов, JSON, загрузка браузерных модулей |
| links | Локальные ссылки HTML/CSS/JS/документации, регистр имён, импорты воркеров, состав публикации |
| data | Связность каталога, ID, навыки/следы/эйдолоны, конусы, реликвии, фикстуры, паспорта механик и покрытие попаданий |
| battle | Очередь, длительности, SP/энергия, пробитие, вероятности, техники, replay и противники |
| characters | Ростер, базовые киты, эйдолоны, отдельные партии персонажей и Аха |
| optimization | Подбор команды/билда/сетов, характеристики, фарм и скорость |
| interface | Маркировка и сохранение контекста; это программные контроли, не визуальная проверка браузером |
| tooling | Каталог самого запускателя, ошибки аргументов, PASS/FAIL/TIMEOUT, сохранение вывода и параметров |
| network | Проверка доступности внешних источников и ссылок документации |

Точный актуальный список всегда выдаёт `--list`: все `tests/verify-*.cjs` автоматически включаются в каталог. Новые структурные проверки перечисляются в массиве `structural` внутри [tester.cjs](../tester.cjs).

## Результаты и исходные параметры

Каждый запуск сохраняется отдельно:

```text
artifacts/test-results/run-2026-11-20T09-56-39-221Z-330108.json
```

JSON содержит начало/конец запуска, версию Node/ОС, часовой пояс, Git commit, выбранные тесты, timeout, команды, длительность, статус PASS/FAIL/ERROR/TIMEOUT, код выхода и полный stdout/stderr. Для каждого исполненного теста сохраняется **его полный исходник**: текущие боевые параметры большинства прежних проверок заданы непосредственно в этом исходнике, отдельной общей настройки seed/статов у них нет. Запускатель не выдаёт неиспользуемые настройки за реальные входы.

Также сохраняются фикстуры, паспорт механик и SHA-256 исходников, данных, CSS и тестов. Хеши фиксируют версию локальных незакоммиченных файлов: одного Git commit для этого недостаточно. Это не архив всего каталога игры — для повторения на другой машине нужны файлы с совпадающими хешами. Сетевой вывод фиксирует URL и HTTP-статус, но не архивирует внешние страницы.

Отчёт обновляется после каждого теста. При Ctrl+C остаётся частичный отчёт. При аварийном отключении компьютера останется последняя записанная версия с `state: running`. FAIL/ERROR/TIMEOUT и незапущенные из-за `--fail-fast` тесты дают ненулевой код выхода.

Отчёты могут быть объёмными. Они исключены из Git и не публикуются на Pages. При наличии локального отчёта читать его напрямую. Для прогона на другой машине можно передать соответствующий JSON.

## Структура проекта

```text
index.html                 сайт
tester.cjs                 единый тестировщик
src/                       JavaScript приложения и воркеры
assets/css/                стили
assets/                    изображения и иконки
data/                      каталог и реестры механик
tests/                     проверки
tests/fixtures/            технические фикстуры тестировщика
scripts/                   обновление данных и служебные утилиты
scripts/fixtures/           зафиксированные внешние снимки ростера
docs/                      документация и аудиты
artifacts/test-results/    результаты запусков
.github/                   публикация GitHub Pages
```

Служебные dot-файлы Git остаются в корне. В корне нет прикладных JS/CSS, кроме `tester.cjs`. Перенос файлов не означает закрытие открытых долгов механик: успешная целостность ссылок не подтверждает соответствие коэффициентов игре.
