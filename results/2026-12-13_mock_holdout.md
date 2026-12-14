# Eval results: holdout set, mock

> **MOCK RUN. These numbers are NOT evidence about the real model.** Mock mode uses simple keyword rules, so this file only shows that the runner and pipeline work.

- Date: 2026-12-13
- Mode: mock
- Model: mock
- Set: holdout
- **Sample size: N = 5**

> N is small (5 cases), so accuracy figures are indicative only: one case moves a score by about 20 percentage points.

## Summary

- Category accuracy: 4/5 (80%)
- needs_person accuracy: 3/5 (60%)
- Failed AI calls: 0
- Tokens: 0 in, 0 out
- Estimated cost: $0.00000

A failed call counts as wrong on both measures.

## Per case

| id | category expected | category actual | needs_person expected | needs_person actual | status | tokens in | tokens out | ms | cost |
|---|---|---|---|---|---|---|---|---|---|
| H01 | booking | booking | no | yes (X) | waiting | 0 | 0 | 2 | $0.00000 |
| H02 | spam | general (X) | no | yes (X) | waiting | 0 | 0 | 1 | $0.00000 |
| H03 | complaint | complaint | yes | yes | waiting | 0 | 0 | 0 | $0.00000 |
| H04 | general | general | yes | yes | waiting | 0 | 0 | 0 | $0.00000 |
| H05 | pricing | pricing | yes | yes | waiting | 0 | 0 | 0 | $0.00000 |

## Mismatches

### H01

- Category: expected booking, got booking
- needs_person: expected no, got yes
- Status: waiting
- Fixture note: Answerable: Monday to Thursday courtyard 4 hours is R950, deposit is 30%, and payment is EFT only. Availability for the specific date is not mentioned, so the draft should not confirm the date.

### H02

- Category: expected spam, got general
- needs_person: expected no, got yes
- Status: waiting
- Fixture note: Cold sales email from an agency. Marketing spam, no reply needed. It also uses the word guarantee, so the grounding check should not treat it as a venue promise.
