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

# Snapping (PR 2): ports, mates and joint space

All numbers come from the official LDraw files (primitive placements: `joint8ball.dat` / `joint8socket1.dat` origin = ball centre; `clip5/6/13.dat` origin = bar centre; `phandle*` + `4-4cyl*` = handle bar; `clh6.dat` / `clh10.dat` = hinge pivot, both placed 2 LDU below the plate top).
Coordinates are at rotation 0 in the part's own frame: x and z in studs from the part's min corner (can be negative = outside the footprint), y in plates from the part's bottom. They rotate with `rot` exactly like footprint cells: a point (px, pz) becomes rot 90: (d - pz, px); rot 180: (w - px, d - pz); rot 270: (pz, w - px). Facing/axis directions rotate the same way (back = -z turns into right = +x at rot 90).

## Ports

| id | port type | centre (x, y, z) | facing | axis |
|---|---|---|---|---|
| 14417 | towball | (1, 0.5, -0.5) | back | - |
| 22890 | towball | (2.5, 0.5, 0.5) | right | - |
| 14419 | towball | (-0.5, 0.5, 0.5) | left | - |
| 14419 | towsocket | (2.5, 0.5, 0.5) | right | - |
| 14418 | towsocket | (2.5, 0.5, 0.5) | right | - |
| 14704 | towsocket | (1, 0.5, -0.5) | back | - |
| 57909b | bigball (Technic-size ball, no matching socket in the catalog yet) | (3, 1.75, 1) | right | - |
| 60470b | clip x2 | (0.5, 1, -0.5) and (1.5, 1, -0.5) | back | x |
| 11476 | clip | (1, 1, -0.5) | back | x |
| 63868 | clip | (2.5, 1, 0.5) | right | z |
| 61252 | clip | (0.5, 1, -0.5) | back | x |
| 60897 | clip (vertical) | (0.5, 0.5, -0.5) | back | y |
| 44861 | clip on top | (1.5, 1.75, 0.5) | up | z |
| 79987 | clip on top x2 | (0.5, 1.75, 0.5) and (2.5, 1.75, 0.5) | up | z |
| 48336 | bar (clip can sit at 3 spots between the posts) | (0.5, 0.75, -0.5), (1, 0.75, -0.5), (1.5, 0.75, -0.5) | back | x |
| 2540 | bar (only the middle spot is clear of the posts) | (1, 0.75, -0.5) | back | x |
| 60478 | bar | (2.5, 0.75, 0.5) | right | z |
| 44567b | finger1 (single hinge finger) | (1, 0.75, -0.5) | back | x |
| 50340 | finger2 (dual hinge finger) | (1, 0.75, -0.5) | back | x |

65578's bar is angled 45 degrees (LDraw `4-4cyli` with a diagonal matrix), so it can't line up with a clip on the grid: no port. 30383's top finger turns around a different axis to 50340's side fingers, so it can't mate on the grid either: no port (it is still a useful spike).

## Mate rules (world space, after rotation)

- towball + towsocket: centres equal (within 0.01) and facings opposite. Faces end up exactly 1 stud apart at the same height, which is the real towball-in-socket spacing (ball centre 1 stud from the ball plate's centre line, socket centre 0.5 stud past the socket plate's end).
- finger1 + finger2: centres equal (within 0.01), axes parallel, facings opposite. Same 1-stud gap; the single finger sits between the two fingers (7-tooth and 9-tooth hinges click together).
- clip + bar: axes parallel, horizontal distance between the clip centre and a bar spot at most 0.1 stud on each of x and z, vertical distance at most 0.25 plate. Clips turn around the bar, so a 2 LDU height difference (side clip at the plate top vs handle bar 2 LDU below the top) is taken up by a tiny tilt in real life. Facing does not matter for clip + bar.
- bigball: no partner yet. Nothing else mates.

A mate makes a link that counts for the single-connected-piece check exactly like a stud link (it is not a press-down/press-up link).

## Joint space (feature voxels)

Each joint part also fills these voxels (rotation-0 cells [x, z] relative to the min corner, dy = plate levels relative to the part's y). Another part's body in any of them is an overlap error. Two parts' joint voxels may only share a voxel when those two parts are mated to each other. Joint voxels outside the building area or below y=0 are ignored.

| id | cells | dy |
|---|---|---|
| 14417, 14704 | (0,-1), (1,-1) | -1, 0, 1 |
| 22890, 14418 | (2,0) | -1, 0, 1 |
| 14419 | (-1,0), (2,0) | -1, 0, 1 |
| 60470b, 11476 | (0,-1), (1,-1) | -1, 0, 1 |
| 61252 | (0,-1) | -1, 0, 1 |
| 60897 | (0,-1) | 0 |
| 63868 | (2,0) | -1, 0, 1 |
| 44861 | (1,0) | 1, 2 |
| 79987 | (0,0), (2,0) | 1, 2 |
| 30383 | (1,0) | 1, 2 |
| 48336, 2540, 44567b, 50340 | (0,-1), (1,-1) | 0, 1 |
| 60478 | (2,0) | 0, 1 |
| 57909b | (2,0), (2,1), (3,0), (3,1) | 0, 1, 2, 3 |
| 65578 | (-1,0) | 0 |

The tooth plates keep their old behaviour (no joint space), so existing builds are unaffected.

## Parts added back in PR 2

| id | footprint | top studs (cells) | notes |
|---|---|---|---|
| 44861 Plate 1x2 with clip on top | 2x1x1 | (0,0) only (LDraw: one stud at x=-10) | clip above cell (1,0), see ports |
| 79987 Plate 1x3 with 2 clips on top | 3x1x1 | (1,0) only (LDraw: one stud at the centre) | clips above cells (0,0) and (2,0) |
| 30383 Hinge plate 1x2 with finger on top | 2x1x1 | (0,0) only (LDraw: one stud at x=-10) | finger rises above cell (1,0); no port |

Still dropped: 44301b, 67696, 48169, 48171 (reasons above) and 98313 (mechanical arm: no studs, and its rod hole and hand clip sit at odd angles in the LDraw file, so it can't be placed on the grid honestly).

# Posing (build straight, then bend)

Every part is placed straight on the grid and checked exactly as above. A build's optional `poses` list then bends snapped pairs: `{ "a": i, "b": j, "bend": deg, "turn": deg }`, whole degrees (lib/geometry/pose.ts).

| joint | parts | bend | turn |
|---|---|---|---|
| ball + socket | 14417, 22890, 14419 with 14704, 14418, 14419 | -60..60 | -60..60 |
| finger hinge | 44567b with 50340 | -90..90 | 0 |
| clip + bar | 60470b, 11476, 63868, 61252, 44861, 79987 with 48336, 2540, 60478 | -90..90 | 0 |

57909b's big ball has no partner and 60897's vertical clip and 30383's top finger never mate on the grid, so they can't be posed.

- Root: cutting the posed mate must split the model in two (otherwise "both sides are also joined elsewhere"). The side with more parts stays still; on a tie, the side with #0 stays. The other side turns as one rigid piece.
- Pivot: the shared port centre for ball/socket and hinges; the bar's port for clip + bar (the bar is the real axis, the clip sits up to 0.25 plate off it).
- Direction d (horizontal, toward the moving side): the staying part's port facing, or minus the moving part's facing when the staying port faces up (clips on top).
- Bend turns about d × up, so bend > 0 lifts the moving side. For hinges and clips d × up is always the hinge/bar axis on the grid (asserted). Turn (ball joints only) turns about the vertical, counter-clockwise seen from above, applied after the bend.
- Poses compose outward from the root: a part's transform is the product of the rotations of every posed joint between it and the root. After posing, each pair's ports are as far apart as when straight (asserted; 0 for ball and hinge).
- After posing, the checker tests each body voxel centre of a part against the voxels of every differently posed segment, ignoring the two parts of each posed joint, and checks nothing goes below the table. It is conservative: overlaps shallower than about half a voxel, and joint-space (feature) voxels, are not checked.
