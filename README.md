# CradlePath

CradlePath reads the doses on a child's vaccine card. It tells what is given, due, late and next, and why.

**This is not medical advice.** The card and the health worker are always right. The schedule data comes from a draft
guide and is not confirmed. Do not use it to decide about a child.

## What it does now

`planDoses({ child, schedule, today })` gives a plan: each dose with a status, a date, the reason, the source of the rule,
and the next visit.

```
npm ci
npm run example     # an invented child
npm run typecheck && npm run coverage
```

It needs Node.js 22.18 or later. It has no packages at run time.

| Status | Meaning |
|---|---|
| `given` | The dose is on the card. The app never changes it. |
| `due` / `late` | Its day is here. After 7 days it is late (our choice, `lateAfterDays`). |
| `upcoming` | The first day on which it is due. |
| `ask-clinic` | There is no safe date to show. The reason tells why. |

## The rules

- The schedule is data, in `schedules/ng-routine.json`. Each age and gap names its source. A mistake in the data stops the load.
- A late series continues. No dose is repeated.
- The next dose is due at its age, or after the gap from the dose before it. The later date wins.
- A child who starts some series after 12 months can need another number of doses. The app then says: ask the health worker.
- Two live injected vaccines are given on the same day, or 4 weeks apart.
- A dose that was given too early stays on the record, with a note for the health worker.
- `confirmed` is true only when each source of the rule is official.

## Limits

- Ages come from the NPHCDA immunization FHIR guide 0.9.0, a community draft. Gaps come from WHO Table 3 (December 2026).
- Vitamin A is not in the data, because no source for its gap was read.
- The live vaccine gap uses doses that were given. It does not compare two doses that are both in the future.
- A state can give other vaccines. The clinic knows.

## Test data

Each child in the tests and the example is invented. Never put the data of a real child in this repository.

## Licence

MIT. See `LICENSE`.
