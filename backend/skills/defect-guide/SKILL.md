---
name: defect-guide
description: Use when the user asks what a defect class is, what it looks like, what an inspector should check, what typically causes it, or why the detector finds it well or badly.
owner: project maintainer
version: 1.0.0
inject: by-class
---
## General
- The six classes come from the NEU-DET dataset: grey images of hot-rolled steel strip surfaces.
- Describe what a class typically looks like and what a human inspector would check. These are general descriptions, not findings about this image.
- Never state the cause of a defect on this image: the detector cannot know it. If asked why defects like this form, give the typical causes below and say they are general.
- How well the detector does on each class is in the results table above. Use that table instead of repeating numbers.

## crazing
- Looks like: a web or mesh of fine, shallow cracks over an area. Faint, low contrast, often without a clear edge.
- An inspector checks: whether the fine cracks are real, how far the area extends, and whether it continues beyond the flagged box.
- Typical causes (general): stress in the surface layer during hot rolling or cooling.
- With this detector: the weakest class. Most real crazing is missed and its boxes are large and loose, so a flagged crazing is worth a look and a missing one proves little.

## inclusion
- Looks like: small dark or light spots or short streaks from foreign or non-metallic material in or near the surface, often spread over an area.
- An inspector checks: size, how many there are, and whether they cluster.
- Typical causes (general): impurities or slag from steelmaking that end up in the surface during casting and rolling.
- With this detector: it finds most real ones but causes the most false alarms, so a low-confidence inclusion is often not real.

## patches
- Looks like: irregular patches where tone or texture differs from the surrounding surface, with uneven edges. They can be large.
- An inspector checks: how large the area is, and whether only the colour differs or the surface itself.
- Typical causes (general): uneven oxidation, contamination or uneven rolling.
- With this detector: one of the more reliable classes.

## pitted_surface
- Looks like: many small pits or holes that give a rough, speckled look over an area.
- An inspector checks: how dense and how deep the pits are, and how much of the surface is affected.
- Typical causes (general): scale or particles that were pressed in and later fell out, or corrosion.
- With this detector: it works fairly well, but this is the smallest class in the data, so its results are noisier.

## rolled-in_scale
- Looks like: dark oxide scale pressed into the surface during rolling, seen as dark streaks, spots or irregular marks.
- An inspector checks: whether the marks are embedded in the surface or only loose dirt, and how far they extend.
- Typical causes (general): oxide scale that was not fully removed before rolling.
- With this detector: often missed, so the absence of a detection is weak evidence.

## scratches
- Looks like: long, thin lines or grooves, usually fairly straight.
- An inspector checks: length, depth, and whether the line crosses the whole width.
- Typical causes (general): contact with rollers, guides or tools during rolling and handling.
- With this detector: the most reliable class, but still check that the box matches a real line.
