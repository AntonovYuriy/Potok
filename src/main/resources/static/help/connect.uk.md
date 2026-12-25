# Підключення та API

Довідник для розробників, які інтегрують *інші* програми з екземпляром Potok.
Дві точки інтеграції:

- **A. Вхідні вебхуки** — ваша програма запускає сценарій, надсилаючи `POST` на вебхук-тригер.
- **B. REST API** — ваша програма керує сценаріями, запускає їх і читає результати запусків.

На цій сторінці `{base}` — адреса вашого екземпляра, наприклад `http://localhost:8080`
при запуску через `docker compose up` або адреса Render / Koyeb у продакшні.
Публічний ендпоінт `GET {base}/api/meta` повертає `{ "app": "potok", "authRequired": true|false }`,
тож інтеграція може дізнатися, чи потрібен `X-API-Key`, без пробних запитів.

**SDK немає** — звичайний HTTP, JSON на вході й виході, сирий YAML для тіла сценарію.

---

## A. Запуск Potok з вашого застосунку

Сценарій із тригером `webhook` отримує власний публічний шлях:

```yaml
name: gh-events
trigger:
  webhook:
    path: "gh-events"          # → POST /hooks/gh-events
steps:
  - name: notify
    action: telegram
    with:
      chat_id: "${TELEGRAM_CHAT_ID}"        # or: to: approved | to: subscribers (M7) | to_recipient: "Name"
      text: "Got event from {{ trigger.body.repository.full_name }}"
```

Після того як `POST /api/workflows` прийме цей YAML, сценарій слухає
`POST {base}/hooks/gh-events`. Тіло запиту стає даними тригера, і ваші
кроки читають його через шаблони:

| Шлях | Значення |
|---|---|
| `{{ trigger.body }}` | розібране JSON-тіло (або `{ raw: "..." }`, якщо тіло — не JSON) |
| `{{ trigger.body.some.field }}` | шлях через крапку всередині JSON-тіла |
| `{{ trigger.path }}` | сегмент URL, за яким знайдено сценарій |
| `{{ trigger.type }}` | рядок `"webhook"` |

> Вебхуки **не** закриті ключем `X-API-Key`. Єдині відкриті шляхи екземпляра Potok —
> `/hooks/**`, `/api/meta` та `/actuator/**`; усе інше під `/api/**` вимагає
> ключ, коли задано `POTOK_API_KEY`.

### Приклад без підпису

```bash
curl -sS -X POST {base}/hooks/gh-events \
  -H 'Content-Type: application/json' \
  -d '{"repository":{"full_name":"acme/widgets"},"pusher":"alice"}'
```

`202 Accepted`:

```json
{
  "executionId": "8c2b1c2a-1f4d-4f08-8e3a-2a1d8a4d2f51",
  "workflowId":  "0e1d2c3b-4a5b-4c6d-8e7f-90a1b2c3d4e5",
  "status":      "PENDING"
}
```

Невідомий шлях → `404` (а не `401`), бо фільтр автентифікації для `/hooks/**` не працює.

### Приклад із підписом (HMAC) — сумісний із GitHub

Вкажіть `hmac_secret_env` у тригері; значення читається зі змінної середовища
сервера в момент доставки. Сам секрет **ніколи** не потрапляє в базу даних.

```yaml
trigger:
  webhook:
    path: "gh-events"
    hmac_secret_env: "GH_WEBHOOK_SECRET"    # set on the server
```

Кожна доставка має містити `X-Hub-Signature-256: sha256=<hex>`, де `<hex>` —
**HMAC-SHA256 від сирого тіла запиту в нижньому регістрі**, з ключем-секретом.
Порівняння виконується за сталий час. Незадана змінна середовища означає відмову
(`401`) — сценарій, що вимагає підпис, не прийме непідписаний запит мовчки.

Оберіть мову, з якої викликаєте:

**bash (openssl)**

```bash
BODY='{"hello":"world"}'
SIG="sha256=$(printf '%s' "$BODY" | openssl dgst -sha256 -hmac "$GH_WEBHOOK_SECRET" -hex | awk '{print $2}')"
curl -sS -X POST {base}/hooks/gh-events \
  -H 'Content-Type: application/json' \
  -H "X-Hub-Signature-256: $SIG" \
  -d "$BODY"
```

**Python (`hmac` + `hashlib`)**

```python
import hmac, hashlib, os, urllib.request, json

secret = os.environ["GH_WEBHOOK_SECRET"].encode()
body   = json.dumps({"hello": "world"}).encode()
sig    = "sha256=" + hmac.new(secret, body, hashlib.sha256).hexdigest()

req = urllib.request.Request(
    "{base}/hooks/gh-events",
    data=body,
    headers={"Content-Type": "application/json", "X-Hub-Signature-256": sig},
    method="POST",
)
print(urllib.request.urlopen(req).read().decode())
```

**Node (`crypto`)**

```js
import crypto from "node:crypto";

const secret = process.env.GH_WEBHOOK_SECRET;
const body   = JSON.stringify({ hello: "world" });
const sig    = "sha256=" + crypto.createHmac("sha256", secret).update(body).digest("hex");

const r = await fetch("{base}/hooks/gh-events", {
  method:  "POST",
  headers: { "Content-Type": "application/json", "X-Hub-Signature-256": sig },
  body,
});
console.log(r.status, await r.json());
```

Правильний підпис повертає ту саму відповідь `202 Accepted`, що й приклад без підпису.
Відсутній чи неправильний підпис повертає `401` із тілом problem+json:

```json
{
  "type":   "about:blank",
  "title":  "Unauthorized",
  "status": 401,
  "detail": "missing or invalid X-Hub-Signature-256 signature"
}
```

Якщо `hmac_secret_env` називає змінну, якої на сервері немає, спрацьовує той самий `401`
з `detail: "webhook signature secret is not configured on the server"`.

### Підключення вебхука GitHub

Репозиторій → **Settings → Webhooks → Add webhook**:

- **Payload URL** — `{base}/hooks/<path>` (значення `path:` з вашого сценарію).
- **Content type** — `application/json`.
- **Secret** — те саме значення, що стоїть за `hmac_secret_env`.
- Тип події — на ваш вибір (push, pull_request, …).

GitHub надсилає `X-Hub-Signature-256` сам; Potok перевіряє його так само, як
будь-який інший підписаний виклик. За основу візьміть приклад `signed webhook (HMAC)`
у галереї (`examples/github-notify.yaml`).

---

## B. Керування Potok через REST API

### Автентифікація

Коли `POTOK_API_KEY` не задано, фільтр автентифікації **вимкнено** — це зручно
для локальної розробки. Коли задано, кожен маршрут `/api/**` вимагає
заголовок `X-API-Key`. Приймаються:

- сам root-ключ із `POTOK_API_KEY`, або
- будь-який активний токен, створений через `POST /api/tokens`.

Використовуйте root-ключ лише для створення окремих токенів під кожну інтеграцію;
інтеграціям видавайте саме токени. Токени зберігаються як хеші SHA-256; відкрите
значення показується рівно один раз під час створення. Відкликання діє миттєво.

Порівняння виконується за сталий час в обох випадках (root-ключ і пошук за хешем токена).
Відсутній чи неправильний заголовок повертає `401` у форматі RFC 7807 problem+json:

```json
{
  "type":   "about:blank",
  "title":  "Unauthorized",
  "status": 401,
  "detail": "missing or invalid X-API-Key header"
}
```

Створити токен:

```bash
curl -sS -X POST {base}/api/tokens \
  -H "X-API-Key: $POTOK_API_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"name":"ci-deploy-bot"}'
```

`201 Created`:

```json
{
  "id":    "1c33b5f4-7ad9-4e92-8a91-2c2e6b8f54a3",
  "name":  "ci-deploy-bot",
  "token": "ptk_3a9c1e…",
  "note":  "store this token now — it is shown only once"
}
```

Відкликати (миттєво; токен відхиляється вже з наступного виклику):

```bash
curl -sS -X DELETE {base}/api/tokens/1c33b5f4-7ad9-4e92-8a91-2c2e6b8f54a3 \
  -H "X-API-Key: $POTOK_API_KEY"
```

`POST /api/admin/purge` додатково вимагає root-ключ — сам лише api_token
отримує `403`.

### Довідник ендпоінтів

Стовпець `auth`: `public` = ключ не потрібен, `token` = будь-який активний токен або root-ключ,
`root` = лише початковий `POTOK_API_KEY`. Коли автентифікацію вимкнено, відкриті всі маршрути.

| Метод | Шлях | Auth | Призначення |
|---|---|---|---|
| `GET`    | `/api/meta` | public | Назва застосунку та прапорець `authRequired` |
| `POST`   | `/hooks/{path}` | public¹ | Запустити сценарій із вебхук-тригером |
| `POST`   | `/api/workflows` | token | Створити із сирого YAML у тілі (див. Content-Type) |
| `GET`    | `/api/workflows` | token | Список сценаріїв (увімкнених і вимкнених) |
| `GET`    | `/api/workflows/{id}` | token | Деталі сценарію (визначення + YAML + поточна версія) |
| `PUT`    | `/api/workflows/{id}` | token | Оновити; додає нову версію, знову вмикає |
| `DELETE` | `/api/workflows/{id}` | token | М'яко вимкнути (історія зберігається); `?permanent=true` видаляє остаточно разом з усією історією (спершу сценарій треба вимкнути, інакше `409`) |
| `POST`   | `/api/workflows/{id}/enable` | token | Знову ввімкнути вимкнений сценарій |
| `POST`   | `/api/workflows/{id}/run` | token | Ручний запуск (повертає `202` з `executionId`) |
| `GET`    | `/api/workflows/{id}/versions?page=&size=` | token | Історія версій посторінково |
| `POST`   | `/api/workflows/{id}/versions/{n}/rollback` | token | Додати нову версію із вмістом версії `n` |
| `POST`   | `/api/preview` | token | Пробний запуск YAML без збереження будь-чого |
| `GET`    | `/api/executions?workflowId=&page=&size=` | token | Останні запуски (посторінково) |
| `GET`    | `/api/executions/{id}` | token | Деталі запуску з хронологією кроків |
| `POST`   | `/api/executions/{id}/steps/{stepName}/decide` | token | Схвалити/відхилити крок `approval`, що очікує |
| `GET`    | `/api/dlq?page=&size=` | token | Черга невдалих задач (DLQ) |
| `POST`   | `/api/dlq/{id}/requeue` | token | Повторно поставити в чергу; відновлює пропущені залежні кроки |
| `DELETE` | `/api/dlq/{id}` | token | Видалити запис із DLQ |
| `POST`   | `/api/tokens` | token² | Створити токен; відкрите значення показується один раз |
| `GET`    | `/api/tokens` | token | Список токенів (id, назва, створено/використано/відкликано) |
| `DELETE` | `/api/tokens/{id}` | token | Відкликати токен |
| `GET`    | `/api/settings/smtp` | token | Налаштування SMTP (без пароля); `configured`, `password_set`, `source` |
| `PUT`    | `/api/settings/smtp` | token | Зберегти налаштування SMTP; `password` необов'язковий (не вказано — лишається збережений) |
| `DELETE` | `/api/settings/smtp` | token | Очистити налаштування SMTP у базі (повернення до env) |
| `POST`   | `/api/settings/smtp/test` | token | Лише з'єднання + автентифікація (нічого не надсилає); `{ok, error}` |
| `POST`   | `/api/admin/purge` | root | Негайно запустити очищення старих даних |

¹ Доставки вебхуків відкриті за задумом. Коли в тригері задано `hmac_secret_env`,
запит має додатково містити правильний `X-Hub-Signature-256`.

² Будь-який активний токен може створити інший токен. Якщо хочете, щоб токени створював
лише root-ключ, обмежте це на рівні мережі чи реверс-проксі.

#### Типи вмісту

- `POST/PUT /api/workflows` і `POST /api/preview` приймають сирий YAML.
  Використовуйте `Content-Type: text/plain`, `application/yaml`, `application/x-yaml`
  або `text/yaml`. Запит у форматі форми отримує `415 Unsupported Media Type`.
- Інші ендпоінти на запис приймають тіло `application/json`.
- Тіла вебхуків передаються як є; підпис, коли він потрібен, покриває
  сирі байти — підписуйте до будь-якого форматування чи перетворення.

#### Приклади

Створити сценарій із YAML:

```bash
curl -sS -X POST {base}/api/workflows \
  -H "X-API-Key: $POTOK_TOKEN" \
  -H 'Content-Type: text/plain' \
  --data-binary @my-workflow.yaml
```

Запустити сценарій вручну:

```bash
curl -sS -X POST {base}/api/workflows/$WF_ID/run \
  -H "X-API-Key: $POTOK_TOKEN"
```

Останні запуски сценарію:

```bash
curl -sS "{base}/api/executions?workflowId=$WF_ID&size=20" \
  -H "X-API-Key: $POTOK_TOKEN"
```

Схвалити крок, що очікує, з вашого CI:

```bash
curl -sS -X POST "{base}/api/executions/$EXEC_ID/steps/ask/decide" \
  -H "X-API-Key: $POTOK_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"approved": true}'
```

### Типова інтеграція покроково

Програмі, яка хоче «створити сценарій і запустити його», потрібні чотири виклики:

```bash
# 1. Mint a per-integration token (run once, store the result).
TOKEN=$(curl -sS -X POST {base}/api/tokens \
  -H "X-API-Key: $POTOK_API_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"name":"ci-deploy-bot"}' | jq -r .token)

# 2. Create a workflow from YAML.
WF_ID=$(curl -sS -X POST {base}/api/workflows \
  -H "X-API-Key: $TOKEN" \
  -H 'Content-Type: text/plain' \
  --data-binary @deploy.yaml | jq -r .id)

# 3. Run it now (returns 202 with executionId).
EXEC_ID=$(curl -sS -X POST {base}/api/workflows/$WF_ID/run \
  -H "X-API-Key: $TOKEN" | jq -r .executionId)

# 4. Poll for completion (terminal states: SUCCEEDED, FAILED). WAITING means a
#    durable wait or approval step is parked — keep polling, or drive it via
#    /api/executions/{id}/steps/{stepName}/decide.
while :; do
  STATUS=$(curl -sS {base}/api/executions/$EXEC_ID \
    -H "X-API-Key: $TOKEN" | jq -r .status)
  echo "status=$STATUS"
  case "$STATUS" in SUCCEEDED|FAILED) break ;; esac
  sleep 2
done
```

Якщо сценарій запускається власним тригером (cron / webhook / poll), крок 3
зникає — програма просто опитує `/api/executions?workflowId=…` на нові записи.

### Помилки

Усі помилки `/api/**` — у форматі RFC 7807 `application/problem+json`. Окрім `401`,
найчастіші такі:

```json
{
  "type":   "about:blank",
  "title":  "Invalid workflow definition",
  "status": 400,
  "detail": "step 'notify' references unknown step 'fetcher' (did you mean 'fetch'?)"
}
```

- `400 Invalid workflow definition` — помилка розбору YAML, невідома дія, невідомий
  `needs`, циклічна залежність, посилання в шаблонах за межами залежностей кроку,
  некоректні `if:` / `fire_when:`.
- `409 Workflow conflict` — `name` збігається з іншим *увімкненим* сценарієм.
- `404` — сценарій / запуск / запис DLQ / схвалення не знайдено.
- `415` — неправильний `Content-Type` на YAML-ендпоінті (використовуйте `text/plain` або
  `application/yaml`, а не `application/json`).

### Обмеження, про які варто знати

- `POST /api/preview` виконується синхронно і за замовчуванням обмежений **10 кроками** та
  **10 секундами** реального часу (`POTOK_PREVIEW_TIMEOUT=PT10S`).
  Кроки після дедлайну повертаються як `skipped`, а не як помилка. Рядкові
  результати обрізаються після ~4 КБ, щоб відповідь лишалася значно меншою за 256 КБ.
- `GET /api/executions` приймає `size` до **200**; за замовчуванням 100.
- `GET /api/workflows/{id}/versions` приймає `size` до **100**; за замовчуванням 20.
- `GET /api/dlq` приймає `size` до **200**; за замовчуванням 20.
- Посторінкова навігація: `page=` (з нуля) разом із `size=`.

Окремого обмеження розміру тіла вебхука немає, окрім типового для сервлет-контейнера;
дуже великі дані краще розбити або скоротити перед надсиланням.

---

## Загальне

### Канали доставки — Telegram і Email

Potok доставляє повідомлення двома каналами; обидва — звичайні дії, тож сценарій
може використовувати будь-який із них або обидва.

- **`telegram`** — `text` плюс одне з `chat_id` / `to_recipient` / `to: approved` /
  `to: subscribers`. Потрібен `TELEGRAM_BOT_TOKEN`.
- **`email`** — SMTP, незалежно від провайдера (змінні `SMTP_*`). Параметри:

  | Параметр | Обов'язковий | Примітки |
  |---|---|---|
  | `to` | так | рядок або список адрес; один рядок може містити адреси через кому чи крапку з комою |
  | `cc`, `bcc` | ні | рядок або список |
  | `subject` | так | підтримує шаблони |
  | `body` | так | підтримує шаблони; звичайний текст, якщо не `html: true` |
  | `html` | ні | за замовчуванням `false` → надсилати `text/html`, коли `true` |

  Адреси перевіряються, дублікати прибираються (без урахування регістру), а разом у
  To+Cc+Bcc — не більше **50**. Одне надсилання розходиться всім отримувачам; крок падає,
  лише якщо не вдалося надіслати взагалі — якщо сервер відхилив частину адрес, крок
  усе одно успішний і перелічує їх у `failed`. Результат: `{sent_count, failed_count, recipients}`
  (плюс `failed`). Якщо `SMTP_HOST` не задано, крок коректно падає зі зрозумілим
  повідомленням — так само, як `telegram` без токена. Налаштування Gmail (пароль застосунку)
  та Brevo/SendGrid — у [deploy.md](deploy.md).

  SMTP також можна задати з дашборду (**Налаштування → Пошта (SMTP)**, або
  `/api/settings/smtp`). Пароль зберігається **зашифрованим AES-256-GCM**
  і **лише на запис** — `GET` повертає `password_set`/`source`, але ніколи не сам
  секрет, а `PUT` зберігає наявний пароль, якщо його не вказано. Щоб зберегти
  пароль, потрібен `POTOK_SECRET_KEY` (32 байти у base64); без нього API повертає
  `400 set POTOK_SECRET_KEY to store secrets`, а змінні `SMTP_*` і далі працюють.
  Порядок вибору під час надсилання: **повні налаштування в базі → змінні `SMTP_*` → не
  налаштовано**. `POST /api/settings/smtp/test` лише з'єднується й автентифікується
  (нічого не надсилає).

```yaml
steps:
  - name: notify
    action: email
    with:
      to: "alerts@example.com"
      subject: "📈 EUR crossed 4.30"
      body: "The value is now {{ trigger.value }}"
```

**Перегляд** (`POST /api/preview`) **симулює обидва канали** — він формує
повідомлення (текст Telegram або отримувачів + тему + тіло листа) і показує, що
*було б* надіслано, не відкриваючи **жодного** з'єднання з Telegram чи SMTP.

### Як знайти `{base}`

- `docker compose up` → `http://localhost:8080`.
- Продакшн (Render / Koyeb / ваш реверс-проксі) → будь-яка публічна адреса, що
  обслуговує той самий маршрут `/api/meta`. `GET {base}/api/meta` завжди повертає 200 з
  `{ "app": "potok", "authRequired": … }` незалежно від автентифікації.

### Безпека

- Тримайте токени в секреті. Краще **один токен на інтеграцію** — тоді витік
  можна відкликати, не зачепивши інших.
- Використовуйте **HMAC** (`hmac_secret_env`) на будь-якому вебхуку, доступному з
  публічного інтернету — інакше будь-хто, хто дізнається шлях, зможе запустити ваш сценарій.
- Вихідні кроки `http`, опитувачі та перегляди проходять через **захист від SSRF**:
  loopback, RFC1918, link-local (зокрема ендпоінт метаданих хмари `169.254.169.254`)
  та IPv6 unique-local адреси відхиляються зі зрозумілою помилкою. Встановіть
  `POTOK_ALLOW_PRIVATE_URLS=true`, щоб вимкнути захист, коли ви свідомо хочете
  звертатися до внутрішніх сервісів. Перевіряється лише початкова адреса; ланцюжок
  редиректів повторно не перевіряється.
- Порівняння підпису вебхука та `X-API-Key` виконується за сталий час.
- Відповіді `http` (і rss-стрічки) з `Content-Encoding: gzip`/`deflate`
  **прозоро розпаковуються**, перш ніж тіло потрапить у шаблони, `extract`
  чи умови — сервер, який стискає відповіді, більше не дає «сміття».
  Для Brotli (`br`) кодека немає; Potok завалює крок зі зрозумілою помилкою, а не
  псує тіло. Potok не надсилає `Accept-Encoding`.
