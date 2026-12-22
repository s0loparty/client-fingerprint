# client-fingerprint

Лёгкая ESM-библиотека для браузера с типами TypeScript. Вычисляет отпечаток локально, только при вызове функции. Нет сетевых запросов, записи в cookies или хранилища и зависимостей во время выполнения.

## Подключение

Установите из GitHub. Готовые JS и декларации типов уже лежат в `dist/`.

```sh
npm install github:s0loparty/client-fingerprint
```

JavaScript и TypeScript используют один и тот же импорт.

```js
import { getGuestFingerprint } from '@s0loparty/client-fingerprint'

const result = await getGuestFingerprint()
if (result.visitorId !== null) {
  console.log(result.visitorId)
}
```

Без сборщика скопируйте `dist/index.js` на свой сайт и импортируйте как ES-модуль.

```html
<script type="module">
  import { getGuestFingerprint } from '/vendor/client-fingerprint/index.js'

  const result = await getGuestFingerprint({ scope: 'poll:42' })
  console.log(result.status)
</script>
```

## API

```ts
import type { FingerprintOptions, FingerprintResult, Signal } from '@s0loparty/client-fingerprint'
```

`getGuestFingerprint(options?: FingerprintOptions): Promise<FingerprintResult>` учитывает текущий origin (протокол, хост и порт). Путь, размер окна и IP в расчёт не входят. Необязательный `scope` задаёт отдельный идентификатор внутри сайта. Например, для каждого опроса передавайте `{ scope: "poll:" + pollId }`. При неизменных сигналах и одинаковой области результат воспроизводим. Пустая строка, строка из пробелов или значение другого типа вместо строки вызывают `TypeError`.

| status | visitorId | Дополнительные поля |
| --- | --- | --- |
| `complete` | 64 шестнадцатеричных символа | `missing: []` |
| `partial` | 64 шестнадцатеричных символа | `missing` со списком недоступных групп |
| `unavailable` | `null` | `reason` со значением `environment`, `crypto` или `signals` |

Во всех случаях `version: 1` обозначает версию алгоритма. Сравнивайте результаты одной версии и области. Вызов при SSR или в документе с непрозрачным origin вернёт `unavailable`. Нужен современный браузер с Web Crypto (HTTPS или localhost). При отсутствии ID не используйте `null` как общий ключ для всех гостей.

## Примеры использования

### Подготовить голос для отправки на сервер

Передайте ID опроса в `scope`. Если отпечаток недоступен, поле `fingerprint` пропускается. Пример только формирует объект для вашего API.

```js
import { getGuestFingerprint } from '@s0loparty/client-fingerprint'

const pollId = 42
const result = await getGuestFingerprint({ scope: `poll:${pollId}` })
const vote = { pollId, optionId: 3 }

if (result.visitorId !== null) {
  vote.fingerprint = {
    version: result.version,
    visitorId: result.visitorId,
    status: result.status,
  }
}

console.log(vote)
```

Пример результата, когда доступны все пять групп сигналов. Значение `visitorId` зависит от браузера, сайта и опроса.

```json
{
  "pollId": 42,
  "optionId": 3,
  "fingerprint": {
    "version": 1,
    "visitorId": "a3f8c21d9e7b4a605d18f923bc76e41087da52fc319e680bb7412e5690ac34df",
    "status": "complete"
  }
}
```

### Сравнить отпечатки для двух опросов

```js
import { getGuestFingerprint } from '@s0loparty/client-fingerprint'

const first = await getGuestFingerprint({ scope: 'poll:42' })
const repeat = await getGuestFingerprint({ scope: 'poll:42' })
const other = await getGuestFingerprint({ scope: 'poll:43' })

if (first.visitorId && repeat.visitorId && other.visitorId) {
  console.log({
    samePoll: first.visitorId === repeat.visitorId,
    differentPolls: first.visitorId === other.visitorId,
  })
}
```

При неизменных сигналах в одном браузере на одном сайте совпадут только первые два ID.

```json
{ "samePoll": true, "differentPolls": false }
```

### Обработать недоступные сигналы в TypeScript

Проверьте `status`, чтобы отличить частичный результат от ситуации, когда получить ID не удалось.

```ts
import { getGuestFingerprint, type FingerprintResult } from '@s0loparty/client-fingerprint'

function describe(result: FingerprintResult): string {
  if (result.status === 'unavailable') {
    return `ID недоступен (${result.reason})`
  }
  if (result.status === 'partial') {
    return `ID получен без сигналов: ${result.missing.join(', ')}`
  }
  return 'ID получен по всем группам сигналов'
}

console.log(describe(await getGuestFingerprint()))
```

Если браузер заблокировал только WebGL, в консоли появится

```text
ID получен без сигналов: webgl
```

При серверном рендеринге (SSR) та же функция выведет

```text
ID недоступен (environment)
```

## Как это работает

Собственная реализация по мотивам [Fingerprints are the new cookies](https://royfish.dev/fingerprints-are-the-new-cookies) автора Royfish. Формат ID у библиотеки свой.

- **Canvas** рисует градиент, текст и эмодзи в памяти.
- **WebGL** учитывает характеристики GPU, расширения, точность шейдеров и пиксели треугольника.
- **OfflineAudioContext** обрабатывает сигнал через компрессор без воспроизведения звука. Лимит ожидания аудио составляет 800 мс.
- **Intl** даёт часовой пояс, локаль и настройки форматов.
- **Navigator** даёт язык, число логических ядер и объём памяти, если он доступен.

Модуль объединяет измерения в фиксированном порядке с версией, origin и scope и вычисляет SHA-256. Исходные данные наружу не возвращаются. Для расчёта нужны хотя бы две группы, включая Canvas, WebGL или аудио. Это эвристика, точность распознавания она не измеряет.

## Ограничения

У разных людей с похожими устройствами отпечатки могут совпадать. Обновления браузера, настройки приватности и изменение доступных сигналов могут сменить ID одного гостя. Клиент может подставить любое значение. Для голосований используйте совпадение как дополнительный сигнал, без автоматического отказа только по отпечатку. Не используйте его для входа в аккаунт или выдачи доступа.

Хеширование само по себе не гарантирует анонимность. Объясните пользователю цель измерений и вызывайте функцию только когда это уместно, получив согласие там, где оно требуется.

## Разработка

Для сборки и тестов используйте Node.js 20+ и npm.

```sh
npm ci
npm test
npx playwright-core install chromium
npm run test:browser
```

Для уже установленного Chromium можно задать переменную окружения `CHROMIUM_PATH` с путём к исполняемому файлу. После изменений исходников выполните `npm run build` и включите обновлённый `dist/` в коммит.

