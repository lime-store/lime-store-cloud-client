# AGENTS.md

Инструкции для ИИ-агента по репозиторию **LimeStore Cloud Client**.

## Что это за проект

Тонкий Electron-клиент сайта `https://limestore.az`. Внутри — только оболочка браузера и автообновление. Windows-установщик (NSIS) собирается в GitHub Actions и публикуется в GitHub Releases; клиенты обновляются через `electron-updater`.

## Команды

| Команда | Что делает |
|---|---|
| `pnpm test` | Тесты логики URL |
| `pnpm start` | Запуск без сборки |
| `pnpm dist` | Локальная Windows-сборка (`--publish never`), только для проверки |
| `pnpm dist:linux` | AppImage для Linux |

Релиз **никогда** не делается локально — только через GitHub Actions по тегу.

## Триггер

Если пользователь говорит **«релизни»**, **«сделай релиз»**, **«выпусти версию»**, **«зарелизь»** — выполни полный цикл релиза ниже.

- Версия не указана → подними **patch** (`1.1.2` → `1.1.3`).
- Версия указана («релизни 1.2.0») → используй её.
- Не задавай лишних вопросов, если всё однозначно.

## Чек-лист релиза

1. **Подготовка**
   - Убедись, что ты на `main`, рабочее дерево чистое: `git status -sb`.
   - `git pull --ff-only origin main`.
   - Проверь GitHub CLI: `gh auth status`. Если не залогинен — попроси пользователя выполнить `gh auth login` и остановись.

2. **Версия**
   - Текущая версия — в `package.json`. Последний тег: `git describe --tags --abbrev=0`.
   - Новая версия должна быть строго больше последней.
   - Подними `version` в `package.json`.
   - Обнови версии/имена файлов в `README.md`, если там указаны `LimeStore-Setup-<версия>.exe` или `LimeStore-<версия>.AppImage`.

3. **Проверка**
   - `pnpm install --frozen-lockfile` (если менялся `pnpm-lock.yaml`).
   - `pnpm test` — все тесты должны пройти.
   - `node --check src/main.js`.

4. **Коммит и тег**
   ```
   git add -A
   git commit -m "chore: release X.Y.Z"
   git push origin main
   git tag vX.Y.Z
   git push origin vX.Y.Z
   ```
   Тег `vX.Y.Z` запускает workflow `Build Windows installer`.

5. **Дождаться сборки**
   ```
   gh run list --workflow build-windows.yml --limit 1
   gh run watch <run-id> --exit-status
   ```
   Если упало: `gh run view <run-id> --log-failed`, исправь, закоммить.
   - Если релиз ещё **не создан** — можно удалить тег, исправить и запушить тег заново.
   - Если релиз уже опубликован — не переписывай его, выпусти следующий patch.

6. **Проверить релиз**
   ```
   gh release view vX.Y.Z --json assets --jq '[.assets[].name]'
   ```
   В релизе **обязаны** быть три файла:
   - `LimeStore-Setup-X.Y.Z.exe`
   - `latest.yml`
   - `LimeStore-Setup-X.Y.Z.exe.blockmap`

   Скачай `latest.yml` и проверь, что `version: X.Y.Z`.

7. **Скачать exe для раздачи**
   - Предпочтительно из артефакта (CDN релиза периодически рвёт соединение):
     ```
     gh run download <run-id> -n LimeStore-Windows -D /tmp/opencode/artifact
     cp /tmp/opencode/artifact/LimeStore-Setup-X.Y.Z.exe dist/
     ```
   - Если качаешь с релиза, используй `curl -L --retry 8 --retry-all-errors -C -`.

8. **Финальная проверка exe**
   - Размер совпадает с `size` из `latest.yml`.
   - SHA-512 совпадает с `sha512` из `latest.yml`:
     `openssl dgst -sha512 -binary <exe> | base64 -w0`
   - `file <exe>` → `Nullsoft Installer self-extracting archive`.
   - SHA-256 для отчёта: `sha256sum <exe>`.

9. **Отчитаться пользователю**
   Укажи:
   - путь к exe и размер;
   - SHA-256;
   - ссылку на релиз;
   - какая версия стала доступна для автообновления.

## Жёсткие запреты

- **Не менять** `appId`, `productName` и `nsis.guid` в `electron-builder.yml`. От них зависят обновление поверх и автообновление. Смена = второе приложение у клиентов.
- **Не менять** `artifactName` без необходимости: на него завязаны `latest.yml` и автообновление.
- **Не удалять** `electron-updater` из `dependencies`.
- **Не редактировать** `latest.yml` руками — его генерирует electron-builder в CI.
- **Не публиковать** релиз вручную в обход workflow.
- **Не коммитить** `dist/` (он в `.gitignore`).
- **Не переписывать** уже опубликованные теги/релизы; выпускай следующий patch.

## Как устроено автообновление

- `electron-updater` подключён в `src/main.js`.
- Проверка: через 10 секунд после старта и каждые 4 часа; вручную — меню «Файл → Проверить обновления…».
- При наличии версии показывается окно с кнопкой «Обновить», загрузка идёт в фоне, установка тихая (`quitAndInstall(true, true)`).
- Источник обновлений — `publish` в `electron-builder.yml` (GitHub: `lime-store/lime-store-cloud-client`).
- `app-update.yml` попадает в установщик автоматически; проверять его вручную не нужно, но можно распаковать exe через `7z`.
- Версии **старше 1.1.0** не содержат автообновления — им нужна одна ручная установка.
- Установщик не подписан: SmartScreen покажет «Неизвестный издатель» — это ожидаемо.

## Если CI упал

- Смотри `gh run view <run-id> --log-failed`.
- Частая причина: electron-builder пытается сам публиковать релиз. Скрипт `pnpm dist` обязан оставаться `electron-builder --win --publish never`, а публикацией занимается отдельный шаг workflow.
- После исправления повтори шаги 3–8.
