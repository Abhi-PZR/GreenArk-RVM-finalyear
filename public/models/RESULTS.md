# GreenArk • Balanced model comparison

The validation rule chose **Balanced YOLO11n** among the two newly trained candidates before the held-out evaluation. The previous model provides a reference. No physical sorter was tested.

**Recommendation.** Keep the previous model available and run the new models in a dry trial. All three tied on raw accuracy. Balanced YOLO11n cleared seven additional photos compared with the previous model but made two more errors among passes. Balanced YOLO26n did best on uploaded top-1 accuracy and the glass challenge, with four glass bottles still passing incorrectly. No candidate met the 95% raw accuracy and 98% recyclable precision goals on the 110-image main test.

On the 35 uploaded images alone, the previous model correctly screened 27 of 27 passes and held 8. The new YOLO11n correctly screened 26 of 28 passes and held 7. The new YOLO26n correctly screened 25 of 28 passes and held 7. These samples are too small to justify replacing a working sorter on the basis of raw accuracy.

## Main result • 110 photos

| Model | Cutoff | Raw accuracy | Correct among passes | Held | Other accepted as recyclable | Recyclable precision |
|---|---:|---:|---:|---:|---:|---:|
| Previous YOLO11n | 0.8 | 99/110 (90.0%) | 83/85 (97.6%) | 25 | 2/48 (4.2%) | 48/50 (96.0%) |
| Balanced YOLO11n | 0.8 | 99/110 (90.0%) | 88/92 (95.7%) | 18 | 2/48 (4.2%) | 47/49 (95.9%) |
| Balanced YOLO26n | 0.8 | 99/110 (90.0%) | 84/88 (95.5%) | 22 | 2/48 (4.2%) | 42/44 (95.5%) |

The main test has 33 cans, 29 plastic bottles and 48 other items. A pass is a single image clearing the threshold. A recyclable must pass twice with the same label to be routed in the actual API. Holds are excluded from precision. None of the percentages measures physical sorting or reward accuracy.

| Model | Public top-1 | Uploaded top-1 | Approx. 95% interval for combined top-1 | Median CPU | p95 CPU |
|---|---:|---:|---:|---:|---:|
| Previous YOLO11n | 70/75 (93.3%) | 29/35 (82.9%) | 83.0%–94.3% | 60.9 ms | 154.8 ms |
| Balanced YOLO11n | 69/75 (92.0%) | 30/35 (85.7%) | 83.0%–94.3% | 38.4 ms | 110.6 ms |
| Balanced YOLO26n | 67/75 (89.3%) | 32/35 (91.4%) | 83.0%–94.3% | 58.2 ms | 96.3 ms |

## Single-frame screening at each model’s cutoff

| Model | Can precision | Bottle precision | Cans correct | Bottles correct | Coverage |
|---|---:|---:|---:|---:|---:|
| Previous YOLO11n | 24/25 (96.0%) | 24/25 (96.0%) | 24/33 | 24/29 | 85/110 (77.3%) |
| Balanced YOLO11n | 27/29 (93.1%) | 20/20 (100.0%) | 27/33 | 20/29 | 92/110 (83.6%) |
| Balanced YOLO26n | 21/23 (91.3%) | 21/21 (100.0%) | 21/33 | 21/29 | 88/110 (80.0%) |

Precision asks how many passes to that bin were correct. Cans and bottles correct use all true examples, so they count held items as missed. One wrong acceptance among 48 other items is already 2.1%. Even 0 of 48 cannot establish a real-world rate below 2%.

All three models use the same confidence cutoff of 0.80 and minimum gap of 0.15.

## Separate challenge • 48 glass and 63 plastic bottles

| Model | Raw accuracy | Glass incorrectly passed as recyclable | Plastic correctly passed | Held |
|---|---:|---:|---:|---:|
| Previous YOLO11n | 58/111 (52.3%) | 5/48 (10.4%) | 9/63 | 44 |
| Balanced YOLO11n | 70/111 (63.1%) | 6/48 (12.5%) | 24/63 | 22 |
| Balanced YOLO26n | 75/111 (67.6%) | 4/48 (8.3%) | 29/63 | 34 |

The challenge is separate from the 110-image test. It contains no cans. It was not used for fitting or selection. Glass and plastic can have similar outlines and highlights, so test this failure mode in actual chamber lighting before relying on camera-only sorting.

## Validation and training

| Model | Original photo weight multiplier | Best epoch | Correct on validation | Other accepted on validation | Held on validation |
|---|---:|---:|---:|---:|---:|
| Balanced YOLO11n | 5× | 9 | 69/75 (92.0%) | 0/38 (0.0%) | 14 |
| Balanced YOLO26n | 5× | 9 | 64/75 (85.3%) | 1/38 (2.6%) | 17 |

We trained new three-class output layers on frozen ImageNet backbones. Both saw the same 4,500 training photos and one augmented copy per image. The two weighting variants and screening cutoffs were chosen using 75 validation photos. The 110 main test images were also used in prior project evaluations. The 35 uploaded examples include only six plastic bottles. A matching checksum or group ID never crossed splits, but views of the same object may be present. The intervals assume independent images and may be optimistic.

## Paired raw predictions on the same 110 photos

| Model A | Model B | Only A correct | Only B correct | Both correct | Both wrong |
|---|---|---:|---:|---:|---:|
| Previous YOLO11n | Balanced YOLO11n | 7 | 7 | 92 | 4 |
| Previous YOLO11n | Balanced YOLO26n | 6 | 6 | 93 | 5 |
| Balanced YOLO11n | Balanced YOLO26n | 4 | 4 | 95 | 7 |

In the full comparison package, open Results.html for an offline, image-by-image review. See README.md for the test protocol and commands. reports/metrics.json includes confidence intervals, raw confusion matrices and outcomes after screening for every split. Test at the machine with fresh paired captures from distinct objects. Keep motors and rewards disabled during the trial.
