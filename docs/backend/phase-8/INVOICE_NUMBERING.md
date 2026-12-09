# Invoice numbering

New invoices use the team/sales prefix followed by a 2-digit year and a 4-digit annual sequence.

## Prefix

- Team: `D` = Don, `H` = 雄, `T` = 圖
- Sales:
  - 文文 = 1
  - 桐 = 3
  - Karen = 4
  - Nicole / Nicolelam = 5
  - 珊 = 6
  - 飛 = 8
  - 紅 = 9
  - Jason = 01
  - Lo = 02
  - Elsa = 03
  - Milo = 04

## Format

`{Team}{SalesCode}{YY}{4-digit sequence}`

Examples:

- Karen + Don + 2026, first invoice: `D4260001`
- 珊 + 雄 + 2026, next invoice: `H6260002`
- Jason + 圖 + 2026, next invoice: `T01260003`
- 2027 first invoice: sequence restarts at `0001`

## Scope

One annual sequence is shared by every team/sales prefix. Existing `DINV...` invoice numbers are not changed. Missing or unknown sales/supervisor names reject invoice creation with `INVOICE_NUMBERING_ERROR` instead of silently using the old format.
