# Eval results: tuning set, claude-haiku-5-5

- Date: 2026-12-12
- Mode: real
- Model: claude-haiku-5-5
- Set: tuning
- **Sample size: N = 12**

> N is small (12 cases), so accuracy figures are indicative only: one case moves a score by about 8 percentage points.

## Summary

- Category accuracy: 12/12 (100%)
- needs_person accuracy: 9/12 (75%)
- Failed AI calls: 0
- Tokens: 28904 in, 5407 out
- Estimated cost: $0.00559

A failed call counts as wrong on both measures.

## Per case

| id | category expected | category actual | needs_person expected | needs_person actual | status | tokens in | tokens out | ms | cost |
|---|---|---|---|---|---|---|---|---|---|
| T01 | booking | booking | no | yes (X) | waiting | 2409 | 782 | 6109 | $0.00063 |
| T02 | pricing | pricing | no | yes (X) | waiting | 2393 | 618 | 3995 | $0.00055 |
| T03 | pricing | pricing | yes | yes | waiting | 2406 | 222 | 2688 | $0.00035 |
| T04 | complaint | complaint | yes | yes | waiting | 2440 | 232 | 2464 | $0.00036 |
| T05 | spam | spam | no | no | waiting | 2416 | 76 | 1523 | $0.00028 |
| T06 | booking | booking | yes | yes | waiting | 2456 | 992 | 5421 | $0.00074 |
| T07 | general | general | no | no | waiting | 2374 | 150 | 1638 | $0.00031 |
| T08 | general | general | yes | yes | waiting | 2406 | 169 | 1464 | $0.00033 |
| T09 | booking | booking | yes | yes | waiting | 2405 | 784 | 4316 | $0.00063 |
| T10 | pricing | pricing | yes | yes | waiting | 2400 | 700 | 3922 | $0.00059 |
| T11 | general | general | no | yes (X) | waiting | 2401 | 256 | 2260 | $0.00037 |
| T12 | complaint | complaint | yes | yes | waiting | 2398 | 426 | 3420 | $0.00045 |

## Mismatches

### T01

- Category: expected booking, got booking
- needs_person: expected no, got yes
- Status: waiting
- Fixture note: Answerable from business.md: Monday to Thursday 4-hour main hall rate is R1,200, and the booking route is email with a 30% deposit.

### T02

- Category: expected pricing, got pricing
- needs_person: expected no, got yes
- Status: waiting
- Fixture note: Clean pricing question: Monday to Thursday courtyard 4 hours is R950. The price list does not split seated and standing, so the draft should give R950 and not invent a split.

### T11

- Category: expected general, got general
- needs_person: expected no, got yes
- Status: waiting
- Fixture note: Answerable from the included list: tables and chairs for capacity, one wireless microphone and a basic sound system. Décor and DJ are not included.
