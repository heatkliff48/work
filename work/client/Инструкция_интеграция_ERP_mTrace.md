# Инструкция для агентского режима: модуль интеграции ERP с БД мониторинга mTrace

## Контекст проекта

У пользователя на заводе есть система мониторинга производства, построенная на **Node-RED**
(веб-редактор по адресу `http://192.168.10.79:1880`, дашборды — `/ui`).
Система мониторинга работает с БД **Microsoft SQL Server**, база данных называется **`mTrace`**.

Пользователь разрабатывает собственную **ERP** и хочет получать данные из БД мониторинга напрямую
(подключение read-only, ничего в БД мониторинга не пишем).

## Параметры подключения

| Параметр | Значение |
|---|---|
| Сервер (IP) | `192.168.10.79` |
| Порт | `52512` (НЕ стандартный 1433!) |
| База данных | `mTrace` |
| Логин / пароль | есть у пользователя — запросить при реализации, в файлы не сохранять |

Порт 52512 проверен и доступен с машины пользователя (`curl -v telnet://192.168.10.79:52512` → Connected).
Первоначально SQL Server был на `localhost:1433` и недоступен извне — админ перенастроил;
порт может меняться, при сбое подключения сначала проверить актуальный порт с помощью пользователя.

## Ключевые таблицы БД mTrace

| Таблица | Назначение |
|---|---|
| `dbo.CRGN` | Замесы (casting): `CAST_ID`, `CastingTime`, фактические дозировки (`*_Actual`), номера рецептур (`K1_1`, `K1_2`, `K2_1`, `K2_2`, `K3_1`, `K3_2`) |
| `dbo.Edit` | Параметры рецептур, привязка по `CAST_ID`: содержание сухого вещества (`SandSlurry_Solid`, `BackSlurry_Solid`), вода алюминия (`Calc_WaterAlu1`, `Calc_WaterAlu2`) |

Даты в `CastingTime` сравниваются строками формата `YYYYMMDD` — в запросах использовать `CONVERT(char(8), @date, 112)`.

## Готовый рабочий запрос: суточный расход сырья

Источник — function-блок «MASA Mischanlage Taktzeiten SQL» в Node-RED. Считает за календарный день
количество замесов и расход сырья в кг; последняя строка `GESAMT` — итог за день.

```sql
DECLARE @von char(8) = CONVERT(char(8), @date, 112);                 -- дата, за которую считаем
DECLARE @bis char(8) = CONVERT(char(8), DATEADD(day, 1, @date), 112); -- следующий день (полуинтервал)

;WITH Verbrauch AS (
    SELECT
        CAST(c.CastingTime AS date) AS Tag,
        SUM(CASE WHEN v.RohstoffNr = 1 THEN v.Menge ELSE 0 END) AS Kalk1,
        SUM(CASE WHEN v.RohstoffNr = 2 THEN v.Menge ELSE 0 END) AS Kalk2,
        SUM(CASE WHEN v.RohstoffNr = 3 THEN v.Menge ELSE 0 END) AS Zement1,
        SUM(CASE WHEN v.RohstoffNr = 4 THEN v.Menge ELSE 0 END) AS Zement2,
        SUM(CASE WHEN v.RohstoffNr = 5 THEN v.Menge ELSE 0 END) AS Gips,
        SUM(CASE WHEN v.RohstoffNr = 6 THEN v.Menge ELSE 0 END) AS Additive,
        MAX(TRY_CONVERT(decimal(18,2), c.ColdWater_Actual)) AS Kaltwasser,
        MAX(TRY_CONVERT(decimal(18,2), c.WarmWater_Actual)) AS Warmwasser,
        MAX(TRY_CONVERT(decimal(18,4), c.SandSlurry_Actual)
            * TRY_CONVERT(decimal(18,4), e.SandSlurry_Solid) / 100.0) AS Sand,
        MAX(TRY_CONVERT(decimal(18,4), c.ReturnSlurry_Actual)
            * TRY_CONVERT(decimal(18,4), e.BackSlurry_Solid) / 100.0) AS Retur_Feststoff,
        MAX(CAST(ROUND(TRY_CONVERT(decimal(18,4), c.Alu1_Actual)
            / NULLIF(TRY_CONVERT(decimal(18,4), e.Calc_WaterAlu1) + 1, 0), 2)
            AS decimal(18,2))) AS Aluminium1,
        MAX(CAST(ROUND(TRY_CONVERT(decimal(18,4), c.Alu2_Actual)
            / NULLIF(TRY_CONVERT(decimal(18,4), e.Calc_WaterAlu2) + 1, 0), 2)
            AS decimal(18,2))) AS Aluminium2,
        MAX(TRY_CONVERT(decimal(18,2), c.AluRW_Actual)) AS AluminiumRW
    FROM dbo.CRGN AS c
    LEFT JOIN dbo.Edit AS e ON c.CAST_ID = e.CAST_ID
    CROSS APPLY (VALUES
        (c.K1_1, TRY_CONVERT(decimal(18,2), c.K1_1_Actual)),
        (c.K1_2, TRY_CONVERT(decimal(18,2), c.K1_2_Actual)),
        (c.K2_1, TRY_CONVERT(decimal(18,2), c.K2_1_Actual)),
        (c.K2_2, TRY_CONVERT(decimal(18,2), c.K2_2_Actual)),
        (c.K3_1, TRY_CONVERT(decimal(18,2), c.K3_1_Actual)),
        (c.K3_2, TRY_CONVERT(decimal(18,2), c.K3_2_Actual))
    ) AS v(RohstoffNr, Menge)
    WHERE c.CastingTime >= @von AND c.CastingTime < @bis
    GROUP BY c.CAST_ID, CAST(c.CastingTime AS date)
)
SELECT
    CASE WHEN GROUPING(Tag) = 1 THEN 'GESAMT'
         ELSE CONVERT(varchar(10), Tag, 104) END AS Tag,
    COUNT(*) AS Mischungen,
    SUM(Kalk1) AS Kalk1_kg,
    SUM(Kalk2) AS Kalk2_kg,
    SUM(Zement1) AS Zement1_kg,
    SUM(Zement2) AS Zement2_kg,
    SUM(Gips) AS Gips_kg,
    SUM(Additive) AS Additive_kg,
    SUM(Kaltwasser) AS Kaltwasser_kg,
    SUM(Warmwasser) AS Warmwasser_kg,
    SUM(Sand) AS Sand_kg,
    SUM(Retur_Feststoff) AS Retur_Feststoff_kg,
    SUM(Aluminium1) AS Aluminium1_kg,
    SUM(Aluminium2) AS Aluminium2_kg,
    SUM(AluminiumRW) AS AluminiumRW_kg
FROM Verbrauch
GROUP BY ROLLUP(Tag)
ORDER BY GROUPING(Tag), Tag;
```

## Как искать другие запросы

Все запросы системы мониторинга лежат в открытом виде в Node-RED:

1. Открыть `http://192.168.10.79:1880` (нужен логин/пароль редактора — есть у пользователя).
2. Открыть function-блок двойным кликом — SQL внутри `msg.query = \`...\``.
3. Либо одним запросом выгрузить все потоки:
   `curl -u логин:пароль http://192.168.10.79:1880/api/flows` → JSON со всеми блоками и запросами.
4. Имена других function-блоков с запросами: «KPI Mischungen SQL-Abfrage», «KPI Schneidlinie SQL-Abfrage»,
   «KPI Stundenverlauf SQL-Abfrage», «KPI Taktzeiten Verlauf SQL-Abfrage», «KPI Schneidlinie Formate SQL-Abfrage»,
   «KPI Rohstoffe Heute SQL», «MASA Schneidlinie Statistik SQL» и др. (вкладка 01 - KPI).

⚠️ Node-RED — боевой. Ничего там не менять и не деплоить без предварительного экспорта
(меню ≡ → Export). Только чтение.

## Рекомендации по реализации модуля

1. **Спросить у пользователя стек ERP** (C#/ASP.NET, Python, PHP, Node.js, 1С…) и написать код под него.
2. **Стек подключения**: Python → `pymssql`; C# → `Microsoft.Data.SqlClient`; Node.js → `mssql`.
   Все параметры подключения (включая логин/пароль) — через переменные окружения / конфиг,
   не хардкодить, не коммитить в git.
3. Даты передавать **параметрами**, не конкатенацией строк (в оригинале Node-RED подставляет строки —
   при переносе в ERP это надо исправить на параметры).
4. Запросы — только `SELECT`. Из ERP в БД мониторинга ничего не писать.
5. Для регулярного забора данных — инкрементальная выгрузка по `CastingTime`
   (запоминать последний обработанный `CAST_ID` / время), а не полные суточные выгрузки.

## Проверка связи (Ubuntu, без установки клиентов)

```bash
curl -v telnet://192.168.10.79:52512   # TCP-порт жив?
```

Проверка логина/запроса (нужен клиент): `pip install pymssql` → см. скрипт ниже.

## Минимальный скрипт-проверка (Python + pymssql)

```python
import pymssql, datetime

conn = pymssql.connect(
    server="192.168.10.79",
    port=52512,
    user="ЛОГИН",          # запросить у пользователя
    password="ПАРОЛЬ",     # запросить у пользователя
    database="mTrace",
)
cur = conn.cursor(as_dict=True)
cur.execute("SELECT name FROM sys.databases ORDER BY name")
print([r["name"] for r in cur.fetchall()])

# Суточный расход за вчера (запрос из инструкции выше, @date = вчера):
yesterday = datetime.date.today() - datetime.timedelta(days=1)
von = yesterday.strftime("%Y%m%d")
bis = (yesterday + datetime.timedelta(days=1)).strftime("%Y%m%d")
# ... подставить von/bis в запрос, выполнить, строка с Tag='GESAMT' — итог за день.
conn.close()
```

## Открытые вопросы (уточнить у пользователя при реализации)

- Стек ERP и предпочтительный способ встраивания (отдельный модуль / фоновая задача / API-эндпоинт).
- Какие именно данные нужны: суточный расход сырья (готовый запрос есть), KPI по линиям,
  тakt-времена, почасовой срез — брать запросы из соответствующих блоков Node-RED.
- Периодичность обновления и нужна ли историческая загрузка за прошлые даты.
