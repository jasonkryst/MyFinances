# Dashboards and home automation

Show your balance, next bill or days to payday in **Home Assistant**, **Homepage** or **Glance**. They
read one small document from your own server, `GET /api/summary`, with a read-only token.

## Before you start: your figures leave the app

Whatever you show is copied into the other system, and anyone who can open that dashboard can read it.
**Home Assistant's recorder also keeps the history** in its own database and backups.

- Ask only for what you show, with `?fields=`.
- [Leave the sensors out of the recorder](#keep-them-out-of-the-history).
- Create **a separate token for each dashboard**, so you can revoke one without touching the others.
  **A token can read nearly everything in your account, not only the summary**, so keep it as private as a password.
- Use HTTPS unless both run on the same machine or private Docker network.

## 1. Create a token

In MyFinances, open **Settings → Security → API tokens**, name it after the dashboard and copy it. It starts with
`mft_` and is shown only once. Changing or resetting your password revokes every token.

Check it (replace the address with yours):

```bash
curl -H "Authorization: Bearer mft_YOUR_TOKEN" "https://myfinances.example.com/api/summary?fields=liquid,nextBill"
```

## 2. Choose the fields

| Field | What it is |
|---|---|
| `asOf` | Today, in the server's time zone |
| `netWorth` | Net worth, as in Reports → Net Worth |
| `liquid` | Today's total of your checking, savings, cash and other accounts |
| `totalDebt` | What you owe, without archived debts and 401(k) loans |
| `debtFreeDate` | The month your last debt is paid off, such as `2029-04` |
| `nextBill` | `name`, `date` and `amount` of the next bill you have not marked Cleared |
| `nextPayday` | `date` and take-home `amount`, adding up every income paid that day |
| `projectedLowBalance` | `account`, `date` and `amount`: the lowest balance one of the `liquid` accounts reaches in the next 30 days |
| `unreadNotifications` | The number on the bell |
| `accounts` | `id`, `name`, `type` and today's `balance` of every account that is not archived |

- Without `fields` you get all of them. An unknown name is answered with a `400` that lists the choices.
- **A figure with nothing to show is `null`**: no bill coming up, no debt, or a debt that never pays off at its current payment.
- Figures can be up to a minute old, so asking more than once a minute gains nothing.

**Why a figure can differ from a page in the app**

- **Balances are today's.** The cards on the Accounts page show the projected balance at the end of the month, and `netWorth`
  uses those too, so it is not exactly today's balances minus your debt.
- **`debtFreeDate` follows your committed plan**, or each debt's planned payment when there is none, like Plan → Scenarios. The payoff
  date on the Health page follows the strategy and payment on the Plan page instead.
- **"Reconciliation adjusts balance" is not applied**, so with that setting on the Ledger can show another balance after a reconciliation.
- **`projectedLowBalance` skips accounts with nothing coming in or out** in those 30 days.
- **The day changes in the server's time zone**, which is UTC unless you set `TZ` ([Deployment](../DEPLOYMENT.md)).

## Home Assistant

In `secrets.yaml` (the word `Bearer` is part of the value):

```yaml
myfinances_auth: "Bearer mft_YOUR_TOKEN"
```

In `configuration.yaml`. One request fills every sensor; change `USD` to your currency code:

```yaml
rest:
  - resource: "https://myfinances.example.com/api/summary?fields=asOf,liquid,nextBill,nextPayday"
    scan_interval: 900
    headers:
      Authorization: !secret myfinances_auth
    sensor:
      - name: "MyFinances liquid"
        unique_id: myfinances_liquid
        value_template: "{{ value_json.liquid }}"
        device_class: monetary
        unit_of_measurement: "USD"
      - name: "MyFinances next bill"
        unique_id: myfinances_next_bill
        availability: "{{ value_json.nextBill is not none }}"
        value_template: "{{ value_json.nextBill.amount }}"
        device_class: monetary
        unit_of_measurement: "USD"
        json_attributes_path: "$.nextBill"
        json_attributes:
          - name
          - date
      - name: "MyFinances days to payday"
        unique_id: myfinances_days_to_payday
        availability: "{{ value_json.nextPayday is not none }}"
        value_template: "{{ (as_datetime(value_json.nextPayday.date) - as_datetime(value_json.asOf)).days }}"
        unit_of_measurement: "d"
```

Restart Home Assistant after the first change. Don't add `state_class: measurement` to a `monetary` sensor: Home Assistant accepts only
`total` there, and any state class also keeps long-term statistics. A sensor with nothing to show is *unavailable*.

### Keep them out of the history

```yaml
recorder:
  exclude:
    entity_globs:
      - sensor.myfinances_*
```

If you already have a `recorder:` section, add the line to it. This stops new history; it does not remove what was already recorded.

## Homepage

Give the container the token as an environment variable, `HOMEPAGE_VAR_MYFINANCES_TOKEN=mft_YOUR_TOKEN`, then in `services.yaml`:

```yaml
- Finance:
    - MyFinances:
        href: https://myfinances.example.com
        widget:
          type: customapi
          url: https://myfinances.example.com/api/summary?fields=liquid,nextBill,nextPayday
          refreshInterval: 900000
          headers:
            Authorization: "Bearer {{HOMEPAGE_VAR_MYFINANCES_TOKEN}}"
          mappings:
            - field: liquid
              label: Liquid
              format: float
              prefix: "$"
            - field: nextBill.name
              label: Next bill
            - field: nextBill.amount
              label: Amount
              format: float
              prefix: "$"
            - field: nextPayday.date
              label: Payday
```

`refreshInterval` is in milliseconds. Left out, Homepage asks every 10 seconds. A figure with nothing to show is a dash.

## Glance

Give the container the token as an environment variable, `MYFINANCES_TOKEN=mft_YOUR_TOKEN`, then add the widget to a column in `glance.yml`:

```yaml
- type: custom-api
  title: MyFinances
  cache: 15m
  url: https://myfinances.example.com/api/summary?fields=liquid,nextBill,nextPayday
  headers:
    Authorization: Bearer ${MYFINANCES_TOKEN}
  template: |
    <ul class="list list-gap-10">
      <li>Liquid: <span class="color-highlight">${{ .JSON.Float "liquid" | printf "%.2f" }}</span></li>
      {{ if .JSON.Exists "nextBill.name" }}
      <li>{{ .JSON.String "nextBill.name" }}, {{ .JSON.String "nextBill.date" }}: <span class="color-highlight">${{ .JSON.Float "nextBill.amount" | printf "%.2f" }}</span></li>
      {{ end }}
      {{ if .JSON.Exists "nextPayday.date" }}
      <li>Payday: <span class="color-highlight">{{ .JSON.String "nextPayday.date" }}</span></li>
      {{ end }}
    </ul>
```

## Anything else

The endpoint is plain JSON, so any tool that can send an `Authorization` header can read it. `GET /api/openapi.json` describes every
endpoint, and each account may make 600 requests a minute ([Deployment](../DEPLOYMENT.md)).

| Answer | Meaning |
|---|---|
| `401` | The token is wrong or revoked, or a reverse proxy removed the `Authorization` header |
| `400` | A name in `fields` is not in the list above |
| `429` | Too many requests; wait a minute |
