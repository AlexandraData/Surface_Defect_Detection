---
name: metrics-explainer
description: Use when the user asks what precision, recall, mAP, confidence, IoU or the test results mean, or how to read them.
owner: project maintainer
version: 1.0.0
inject: always
---
Explain in plain language, with one concrete example taken from the per-class results table above.
- precision: of the boxes the detector draws, the share that are real defects.
- recall: of the real defects, the share the detector finds.
- confidence: the detector's own certainty for one box. It is not a guarantee, and not a measured chance of being right.
- IoU: how much a drawn box overlaps the true box (1 means identical, 0.5 means about half overlapping).
- mAP50: one summary score that combines precision and recall, counting a box as correct when its IoU is at least 0.5. mAP50-95 is a stricter version, averaged over tougher overlap limits.

Use only the numbers in the results table. The test set is small (180 images), so per-class numbers are noisy: say so when comparing classes.
