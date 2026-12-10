# Articulated (joint) pieces in the catalog

Source of truth: official LDraw part files (library.ldraw.org/library/official/parts/<id>.dat and its s/ subparts), read on 2026-12-10.
LDraw units: 20 LDU = 1 stud, 8 LDU = 1 plate. LDraw -z = "back" = our z=0 side; +x = right. LDraw y is down (the stud top is y=0, the plate bottom is y=8).
Our catalog rotation-0 convention is used below. "Sticks out" = how far the joint feature reaches past the 1-cell-deep / 2-cell-wide footprint, which the validator does not know about (same as the tooth plates). PR 2 adds the snapping rules.

## Added (17 parts)

| id | name | w x d x h (plates) | top studs | bottom | joint feature (rot 0) |
|---|---|---|---|---|---|
| 14417 | Plate 1x2 with ball on back side | 2x1x1 | 2 | all | ball on a neck, sticks out of the back (-z) by ~0.9 stud (centred on the plate) |
| 14418 | Plate 1x2 with socket on right end | 2x1x1 | 0 (smooth top) | all | ball socket at the right end (+x), sticks out ~0.75 stud |
| 14704 | Plate 1x2 with socket on back side | 2x1x1 | 2 | all | ball socket on the back side (-z), sticks out ~0.75 stud, centred |
| 22890 | Plate 1x2 with ball on right end | 2x1x1 | 2 | all | ball on the right end (+x), sticks out ~0.9 stud |
| 14419 | Plate 1x2 with socket (right end) and ball (left end) | 2x1x1 | 0 (smooth top) | all | ball at left end (-x) ~0.9 stud, socket at right end (+x) ~0.75 stud |
| 60470b | Plate 1x2 with 2 clips | 2x1x1 | 2 | all | two open clips, one at each end, both facing back (-z), stick out ~1.2 studs |
| 11476 | Plate 1x2 with clip on side | 2x1x1 | 2 | all | one clip facing back (-z), ~1.2 studs |
| 63868 | Plate 1x2 with clip on end | 2x1x1 | 2 | all | one clip at the right end (+x), ~1.2 studs |
| 61252 | Plate 1x1 with horizontal clip | 1x1x1 | 1 | all | clip facing back (-z), ~1.2 studs |
| 60897 | Plate 1x1 with vertical clip | 1x1x1 | 1 | all | clip facing back (-z), ~1.2 studs, clip ring lies flat |
| 44567b | Hinge plate 1x2 with 1 finger on side | 2x1x1 | 2 | all | one hinge finger on the back side (-z), ~1.3 studs |
| 50340 | Hinge plate 1x2 with 2 fingers on side (7 teeth) | 2x1x1 | 2 | all | two hinge fingers on the back side (-z), ~1.3 studs |
| 57909b (alias 57909, 57909a) | Brick 2x2 with ball joint | 2x2x3 | 4 | all | ball on a neck at the right side (+x), sticks out ~1.6 studs, at mid height |
| 48336 | Plate 1x2 with side handle (closed ends) | 2x1x1 | 2 | all | handle bar on the back side (-z), ~0.8 stud |
| 2540 | Plate 1x2 with side handle (free ends) | 2x1x1 | 2 | all | same footprint as 48336 |
| 60478 | Plate 1x2 with handle on end | 2x1x1 | 2 | all | handle at the right end (+x), ~0.8 stud |
| 65578 | Bar, angled, with 1x1 round plate on end | 1x1x3 | 1 | none | 1 stud on top (round plate), a bar hangs ~2.8 plates down inside the footprint column; nothing attaches below |

## Dropped (not modelled honestly with the current catalog fields)

| id | reason |
|---|---|
| 44861 Plate 1x2 with clip on top | the clip rises ~1.25 plates above the top surface on a cell with no stud; a plate placed above would physically hit it and the validator cannot block that yet |
| 79987 Plate 1x3 with 2 clips on top | same: clips rise above the top surface |
| 30383 Hinge plate 1x2 with finger on top | the finger rises ~1.4 plates above the top surface on one cell; same problem |
| 44301b Hinge plate 1x2 with finger on end | the finger (a subpart not fully resolved in the LDraw file) and the stud count at its end could not be confirmed |
| 67696 Brick 2x2 with wide ball socket and axle hole | top-stud layout and socket sub-geometry could not be confirmed; also has an axle hole |
| 48169 / 48171 Technic brick 2x2 with pin hole and rotation joint (socket / ball) | needs pin-hole modelling (Technic holes), which the catalog does not have |
| 98313 Mechanical arm with clip | no studs and no anti-studs: it can only connect through a clip or rod, which needs the PR 2 mating rules |

## Known limitation

The joint feature sticks out past the footprint and the validator ignores it (like the tooth plates). Nothing stops a model from putting another part into that space until PR 2 adds keep-out/mating rules. The prompt tells Claude to keep that side free.
