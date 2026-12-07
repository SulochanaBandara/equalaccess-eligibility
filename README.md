# EqualAccess Eligibility

Rule-based eligibility checks for educational opportunities. Compare a student's grade, residence, citizenship, languages or age with the published requirements for a competition, scholarship or similar programme.

This standalone component comes from EqualAccess, an education platform being developed through Ceylon Olympiad Academy. It runs locally in Node.js with no package installation, database, network access or API key.

## Run the example

Use Node.js 22 or later. From this directory, run:

```sh
node examples/olympiad.js
node --test
```

The example uses fictional programme rules and synthetic attributes. It shows a qualifying student, a student with missing information and a student outside the permitted grade range.

## Use the evaluator

Use `evaluateEligibility(rules, registry, attributes, context)` from `src/index.js`. Each invocation checks one opportunity. TypeScript declarations in `src/index.d.ts` describe the inputs and outputs.

- `rules` contains at most one rule per rule type. Supply one value group per rule and put `null` in unused value fields.
- `registry` maps each rule type to a supported student attribute, its allowed operators, an active flag and an age reference where applicable. Registered inactive rules are skipped. A missing registration, unsupported operator or invalid active rule raises a `TypeError`.
- `attributes` contains the student's values. Use `null` for an unknown grade, birth date or academic score. An empty citizenship list or residence string means unknown. An empty language list means the student has recorded no languages at the required proficiency.
- `context` supplies the deadline and programme start date, as ISO calendar dates or timestamps with an explicit offset. Age is measured in complete years using UTC dates. A programme-start rule uses the deadline if the programme start date is absent. An unusable date makes the age check indeterminate.

| Result | Meaning |
| --- | --- |
| `eligible` | All active rules passed. |
| `ineligible` | At least one active rule failed. |
| `indeterminate` | No active rule failed, and information needed for a decision is missing. |

Failed rules report expected and observed values. The result also includes passed rules, missing attributes and a SHA-256 digest of the rule conditions. The digest tracks rule conditions, including the supplied rows for inactive rules. It excludes the registry, student attributes, context and row IDs. Review the official rules before relying on a decision.

## Licence

Distributed under the [MIT Licence](LICENSE).
