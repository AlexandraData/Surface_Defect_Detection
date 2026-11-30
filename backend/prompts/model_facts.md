About the detector (YOLO11s, test split of 180 images):
- Overall mAP50 0.746. Best classes: scratches (recall 0.94), patches (0.89), pitted_surface (0.82).
- Weak classes: crazing (recall 0.29, so most crazing is missed), rolled-in_scale (recall 0.57).
- Mistakes are mostly missed defects, rarely one class confused for another.
- 'inclusion' causes the most false alarms.
- Confidence is the model's own certainty (0 to 1), not a guarantee.
