# Porsi evaluation

Run `node evaluation/report.js` from the project root to check the reference cases, rerun the benchmarks and regenerate this report. Run `npm run evaluate` for console output only.

All shifts and messages are synthetic. Coverage means proposed assignments that satisfy the modeled constraints. No real deliveries or volunteer decisions were observed.

## Dispatch plans

Efficient matched **13,192 more meals** than nearest-first across 1,000 shifts. Both policies received the same network on each shift.

| Policy | Offered | Matched | Unmatched |
| --- | --- | --- | --- |
| Efficient | 143,440 | 70,896 | 72,544 |
| Nearest-first | 143,440 | 57,704 | 85,736 |

Efficient matched more meals in 609 shifts, tied in 391 and lost in 0. It matched no meals in 61 shifts. The [verifier](../docs/core/verify.js) independently checked the route constraints. The benchmark also checks for excess driver minutes on ties and the disruption invariants below. There were 0 invariant failures.

The [generator](planner.js) uses Park–Miller seeds 1–1,000, fixed [travel tables](../docs/data/shift.js) and three minutes of loading. It varies each pickup's activity, meal count (10–80) and deadline (5–30 minutes from shift start). At least one pickup is active. Receiver limits range from 10 to 75 meals with deadlines 15–50 minutes after shift start. Drivers vary in availability and carry 15–70 meals. Every twentieth shift has no drivers. The showcase is excluded.

### Departure disruption

For each of the same shifts, every available driver leaves **5 minutes late**. Fixed routes retain each assignment, counting a load only when both deadlines still hold. Replanning permits reassignment after the delay.

| Assignment policy | On-time meals over all delayed shifts |
| --- | --- |
| Fixed Efficient | 40,794 |
| Fixed Resilient | 42,720 |
| Replanned Efficient or Stable | 53,914 |

Before the delay, Resilient increased the smallest deadline buffer on 134 shifts at unchanged meal coverage. After the delay, Stable changed fewer pickup assignments than Efficient on 69 shifts at the same maximum coverage. Both compare against the original Efficient assignments. A change means a driver or receiver changed at a pickup, including newly assigned and dropped pickups.

### Independent search checks

All **1,500 comparisons** passed. The [reference tests](../tests/reference.test.js) try every integer load and idle-driver option on 500 smaller networks for each of three strategies. Seeds 1–64 preserve the original cases. Seeds 65–500 delay one driver's readiness. Each strategy maximizes matched meals, then breaks ties as follows.

- Efficient minimizes travel and loading time.
- Resilient maximizes the minimum time remaining before any pickup or delivery deadline, then minimizes driver minutes.
- Stable minimizes changed pickup assignments relative to the original nearest-first routes in this test, then minimizes driver minutes.

### Optimizer timing

The median was **0.0565 ms** per call and the nearest-rank 95th percentile was **0.3910 ms**. Node v24.23.0 ran on win32 10.0.19045 x64, Intel(R) Core(TM) i7-8665U CPU @ 1.90GHz.

After a warm-up pass, each seed contributes the mean of 100 Efficient calls measured with `performance.now()`. These timings exclude data generation, nearest-first, disruption analysis, verification and rendering. Machine load affects the timings. Larger networks require separate evaluation.

## Bilingual intake

The [classifier](../docs/core/intake.js) got **109/120 correct (90.8%)**, counting abstentions in the denominator. The [training set](../docs/data/utterances.js), [development set and new held-out set](messages.js) contain 360, 60 and 120 messages respectively. Each balances six intents and two languages. The separate original regression set has 40 messages across five intents.

### Feature selection

The [development sweep](intake.js) combines word unigrams and bigrams with an optional weighted character channel. Each channel uses multinomial Naive Bayes with add-one smoothing. Registered names, numbers and times are masked before training and prediction. Only the development split selects settings.

| Character length | Weight | Selected gap | Correct on development |
| --- | --- | --- | --- |
| 3 | 0.25 | 0.25 | 59 |
| 4 | 0.25 | 0.75 | 59 |
| 3 | 0.1 | 0.75 | 58 |
| 4 | 0.1 | 0.5 | 58 |
| 3 | 0.5 | 1 | 59 |
| 4 | 0.5 | 1.5 | 59 |
| Words only | 0 | 0.25 | 57 |

The sweep tested log-score gaps of 0.15, 0.25, 0.5, 0.75, 1, 1.5, 2. The first listed feature set with the best score wins ties. Within that set the largest gap retaining the score wins. The selected character length is 3 with weight 0.25 and a gap of 0.25, scoring 59/60. The classifier abstains when the gap falls below that threshold or the vocabulary offers insufficient evidence. The gap is not a calibrated probability.

### Held-out intent results

| Intent or group | Count | Correct | Wrong | Abstained | Accuracy |
| --- | --- | --- | --- | --- | --- |
| offer | 20 | 19 | 1 | 0 | 95.0% |
| request | 20 | 19 | 0 | 1 | 95.0% |
| cancel | 20 | 18 | 2 | 0 | 90.0% |
| available | 20 | 18 | 2 | 0 | 90.0% |
| delay | 20 | 19 | 1 | 0 | 95.0% |
| other | 20 | 16 | 4 | 0 | 80.0% |
| Total | 120 | 109 | 10 | 1 | 90.8% |
| Indonesian | 60 | 55 | 4 | 1 | 91.7% |
| English | 60 | 54 | 6 | 0 | 90.0% |

| Expected ↓ / predicted → | offer | request | cancel | available | delay | other | abstain |
| --- | --- | --- | --- | --- | --- | --- | --- |
| offer | 19 | 1 | 0 | 0 | 0 | 0 | 0 |
| request | 0 | 19 | 0 | 0 | 0 | 0 | 1 |
| cancel | 0 | 1 | 18 | 1 | 0 | 0 | 0 |
| available | 0 | 0 | 2 | 18 | 0 | 0 | 0 |
| delay | 0 | 0 | 0 | 1 | 19 | 0 | 0 |
| other | 1 | 1 | 0 | 0 | 2 | 16 | 0 |

### Structured proposals and confirmation

The new held-out set includes 100 actionable messages annotated with the expected entity type, registered target and complete field values. The other 20 messages are unrelated. Exact matching checks the proposed update even if review rules require manual correction.

- **93/100** actionable messages produced exactly the annotated proposal (93.0%).
- **86/100** produced an exact proposal ready for human confirmation (86.0%).
- Of 86 total messages ready for human confirmation, 0 had incorrect fields and 0 were unrelated.

A person must still confirm every update. The manual review rules account for ambiguous names, quantities, times and status changes. These synthetic examples cannot establish accuracy in real volunteer chats.

### Every held-out error and abstention

| Message | Expected | Predicted | Ready to confirm |
| --- | --- | --- | --- |
| Kafe Cikini menyisihkan 38 bungkus, tolong ambil maksimal 16.26. | offer | request | No |
| Pos Pelita membutuhkan 22 paket makan sebelum 16:33 ya. | request | abstained | No |
| Sari can't cover her route this afternoon. | cancel | available | No |
| Unfortunately Bimo cannot deliver the lunches. | cancel | request | No |
| Sari bersedia ambil giliran hari ini. | available | cancel | No |
| Dewi can join in today, sorted out my ride. | available | cancel | No |
| Earliest I can leave is 16:23. This is Bimo. | delay | available | No |
| Pintu samping Aula TIM masih dikunci. | other | offer | No |
| Raka, aku terlambat 10 menit ke rapat panitia. | other | delay | No |
| Please bring 20 chairs to Bale Harapan by 16:33. | other | request | No |
| The bus is running 12 minutes late, Raka. | other | delay | No |

### Original regression set

The original five-intent set scored **33/40 (82.5%)**, with 5 wrong and 2 abstentions. 28 reached the human confirmation step, including 0 unrelated messages. This set has no departure-delay class or structured proposal annotations. Its results are separate from the new held-out evaluation.

| Expected ↓ / predicted → | offer | request | cancel | available | delay | other | abstain |
| --- | --- | --- | --- | --- | --- | --- | --- |
| offer | 8 | 0 | 0 | 0 | 0 | 0 | 0 |
| request | 2 | 6 | 0 | 0 | 0 | 0 | 0 |
| cancel | 0 | 0 | 8 | 0 | 0 | 0 | 0 |
| available | 0 | 0 | 1 | 7 | 0 | 0 | 0 |
| other | 1 | 1 | 0 | 0 | 0 | 4 | 2 |

| Message | Expected | Predicted | Ready to confirm |
| --- | --- | --- | --- |
| Dapur Kita muat 52 kotak aja ya, paling lambat 16.46. | request | offer | No |
| Bale Harapan can recieve 28 meals before 16:53. | request | offer | No |
| Sari bersedia jadi pengemudi sore ini. | available | cancel | No |
| Sip makasih. | other | abstained | No |
| Ada 14 kursi rusak di Aula TIM, tolong dicatat sebelum 16:30. | other | offer | No |
| Which gate should I use at Senen Market? | other | abstained | No |
| Please print 20 name badges for Pos Pelita by 16:45. | other | request | No |
