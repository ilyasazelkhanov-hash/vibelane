# Источники дизайна и смежные проекты

Проверено 20.12.2026. Лицензии GitHub-репозиториев — по файлу LICENSE через GitHub API. Условия сайтов — по их страницам terms/license, если такие нашлись.

Правило набора: **в шаблоны и код попадает только то, что под MIT, Apache-2.0, BSD или ISC.** Всё остальное — референсы: агент смотрит, но не копирует код, тексты и картинки. Платные и «только для личного использования» источники набор никогда не вставляет в приложение пользователя сам.

## Можно встраивать (открытые лицензии)

| Проект | Лицензия | Что даёт | Как используем |
|---|---|---|---|
| [lucide](https://github.com/lucide-icons/lucide) · [lucide.dev](https://lucide.dev/) | ISC | ~1 500 иконок, пакеты для React/Vue/Svelte | Иконки по умолчанию в `templates/` |
| [oil-ui](https://github.com/oil-oil/oil-ui) | MIT | Навык UI-дизайна для Claude Code и Codex: несколько направлений, сравнение бок о бок | Профиль `design`: ставится как внешний навык, в ядро не копируется |
| [open-bot-avatar](https://github.com/DominikScholz/open-bot-avatar) | MIT | JSON-формат и рендерер интерактивных аватаров агента | Аватар ассистента в шаблонах с чатом (по желанию) |
| [cinetic](https://github.com/Leonxlnx/cinetic) | MIT | Промо-ролики и моушн из кода силами агента | Профиль `design`: ролик о запуске приложения |
| [humanoit](https://github.com/azakhary/humanoit) | MIT | 3D-редактор персонажей | Только ссылка для 3D-проектов |
| [open-artifacts](https://github.com/openartifactsai/open-artifacts) | Apache-2.0 | Артефакты как локальные файлы, экспорт | Идея для отчётов `review_pack` / `cost_report` |

## Только референсы (код не копируем)

| Сайт | Что это | Условия | Зачем агенту |
|---|---|---|---|
| [scrolltide.co](http://scrolltide.co/) (components, shaders, ui, templates) | Промпты: скролл-шаблоны, React-компоненты, шейдеры, дашборды | В основном платно; перепродавать и раздавать нельзя | Идеи для героя и анимированного фона, если у пользователя есть своя подписка |
| [jiro.build/templates](https://jiro.build/templates) | 250+ шаблонов лендингов, часть Premium | Условия не проверены | Структура лендинга; лицензию проверять перед использованием |
| [header.design](https://header.design/) | Промпты анимированных шапок (от jiro.build) | Для своих и клиентских сайтов; раздавать нельзя | Только по подписке пользователя |
| [supply.madebyoversight.com](http://supply.madebyoversight.com/) | Промпты секций и компонентов с кодом | Лицензия на один проект; раздавать нельзя | Только по подписке пользователя |
| [liike.design](https://liike.design/) | Анимированные React-компоненты | Бесплатная часть разрешена для коммерции; перепродавать нельзя | Пользователь может взять сам; набор не вшивает |
| [navbar.gallery](http://navbar.gallery/) | 500+ скриншотов навигации живых сайтов | Скриншоты чужих сайтов | Вдохновение для меню |
| [landdding.com](https://landdding.com/) | Галерея лендингов | Только личное некоммерческое использование | Вдохновение для композиции |
| [60fps.design](https://60fps.design/) | Покадровые записи анимаций iOS | Условия не указаны | Референс для движения |
| [snalb.com](http://snalb.com/) | Галерея дизайна постов брендов | Принадлежит авторам | Референс для соцсетей |
| [fontinlogo.com](http://fontinlogo.com/) | Какие шрифты в логотипах брендов | У каждого шрифта своя лицензия | Идеи пар шрифтов; лицензию шрифта проверять |

## Навыки дизайна и качества UI (внешние, ставятся отдельно)

Лицензии проверены по GitHub 20.12.2026. Эти навыки набор не копирует в себя: профиль `design` подсказывает, какой поставить, а ставит пользователь. Правило из практики: **один** навык арт-дирекшна и **один** процессный набор на проект, а не всё сразу.

| Репозиторий | Лицензия | Роль | Решение |
|---|---|---|---|
| [pbakaus/impeccable](https://github.com/pbakaus/impeccable) | Apache-2.0 | Аудит визуального качества и исправления | Кандидат №1 на «дизайн-критика» |
| [Nutlope/hallmark](https://github.com/Nutlope/hallmark) | MIT | Арт-дирекшн, разнообразие структуры | Альтернатива |
| [Leonxlnx/taste-skill](https://github.com/Leonxlnx/taste-skill) | MIT | Эстетика интерфейса | Для визуально амбициозных проектов |
| [anthropics/skills](https://github.com/anthropics/skills) → `frontend-design` | Apache-2.0 (у навыка свой LICENSE.txt; у репозитория общей лицензии нет) | Интерфейсы со стилевой дисциплиной | Базовый вариант |
| [nextlevelbuilder/ui-ux-pro-max-skill](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill) | MIT | Справочник паттернов UX/UI | Для исследования |
| [emilkowalski/skills](https://github.com/emilkowalski/skills) | MIT | Взаимодействия и motion | Ревью анимации |
| [vercel-labs/web-interface-guidelines](https://github.com/vercel-labs/web-interface-guidelines) | MIT | Технические правила UI | Источник пунктов для `ui_check` |
| [GoogleChrome/modern-web-guidance](https://github.com/GoogleChrome/modern-web-guidance) | Apache-2.0 | Современные веб-практики | Справочник |
| [google-labs-code/design.md](https://github.com/google-labs-code/design.md) | Apache-2.0 | Формат дизайн-контекста | Сверить с нашим шаблоном DESIGN.md |
| [google-labs-code/stitch-skills](https://github.com/google-labs-code/stitch-skills) | Apache-2.0 | Дизайн → код через Stitch | По желанию |
| [meta/astryx](https://github.com/meta/astryx) | MIT | Архитектура дизайн-системы | Изучить подход |
| [nexu-io/open-design](https://github.com/nexu-io/open-design) | Apache-2.0 | Рабочее пространство ИИ-дизайна | Отдельный продукт, не встраиваем |
| [heydamir/unslop](https://github.com/heydamir/unslop) | **CC-BY-4.0** | Anti-slop проверки | Можно использовать с указанием авторства; это лицензия для контента, не для кода |

Наш собственный короткий чек-лист — [skills/design/references/anti-slop.md](../skills/design/references/anti-slop.md). Он написан своими словами, чужой текст не скопирован.

## Библиотеки для шаблонов

| Библиотека | Лицензия | Решение |
|---|---|---|
| [shadcn/ui](https://github.com/shadcn-ui/ui) | MIT | База компонентов шаблонов; переопределять токенами из DESIGN.md |
| [motion-primitives](https://github.com/ibelick/motion-primitives) | MIT | Отдельные микроанимации |
| [React Bits](https://github.com/DavidHDev/react-bits) | **MIT + Commons Clause** | В шаблоны не кладём; пользователь может добавить сам |
| [axe-core](https://github.com/dequelabs/axe-core) | **MPL-2.0** | Нужен `ui_check` для проверки доступности. Нужно решение: разрешить MPL-2.0 как неизменённую зависимость (см. [ROADMAP-NOTES.md](ROADMAP-NOTES.md#7-решения-которые-нужны-от-владельца)) |

## Смежные проекты (конкуренты-конструкторы)

| Проект | Лицензия | Чему учимся | Чего у них нет |
|---|---|---|---|
| [dyad](https://github.com/dyad-sh/dyad) | Apache-2.0, кроме `src/pro/` (своя лицензия) | Локальный конструктор приложений, свой ключ | Нет гейта безопасности перед деплоем |
| [bolt.diy](https://github.com/stackblitz-labs/bolt.diy) | MIT | Промпт → запуск → деплой в браузере, любой LLM | Нет механической проверки «готово» |
| [screenshot-to-code](https://github.com/abi/screenshot-to-code) | MIT | Скриншот → HTML/Tailwind/React | Только вёрстка |
| [open-lovable](https://github.com/firecrawl/open-lovable) | MIT | Клон сайта в React-приложение | Только вёрстка, нужен ключ Firecrawl |
| [spellcast3d](https://github.com/IgorAherne/spellcast3d) | **AGPL-3.0** | Генерация 3D-ассетов | Не встраивать: AGPL |

Вывод: эти конструкторы — отдельные приложения со своим интерфейсом и своим ключом к модели. Наш набор работает внутри агента, которым человек уже пользуется, и добавляет проверку и безопасность. Это не конкуренция в лоб, а другой слой.

## Профиль `design` (план на этап 4)

По умолчанию выключен, чтобы не тратить контекст. Включается командой `connect --profile design` и добавляет:

- навык `design` из этого репозитория (уже есть в `skills/design/`);
- shadcn MCP (локально, бесплатно);
- рекомендацию поставить навык oil-ui как внешний;
- lucide в шаблонах.
