import fs from "node:fs";
import path from "node:path";
import { Document, NodeIO } from "@gltf-transform/core";
import { KHRMeshQuantization } from "@gltf-transform/extensions";
import { quantize, reorder } from "@gltf-transform/functions";
import { MeshoptEncoder } from "meshoptimizer";

/**
 * Builds the overview's 3D bodies from MakeHuman's base mesh (hm08) and its
 * macro targets, all CC0, into a folder holding them:
 *
 *     B=https://raw.githubusercontent.com/makehumancommunity/makehuman/master/makehuman/data
 *     curl -LO $B/3dobjs/base.obj
 *     for r in african asian caucasian; do for g in female male; do curl -LO $B/targets/macrodetails/$r-$g-young.target; done; done
 *     curl -LO $B/targets/macrodetails/universal-male-young-maxmuscle-averageweight.target
 *     node scripts/body-model.mjs <that folder>
 *
 * Three bodies are made, as MakeHuman makes its default young adult from the
 * three ethnic targets in equal parts: female (gender 0), male (gender 1,
 * a little more muscle) and neutral (gender 0.5). Each keeps the skin and the
 * eyes, drops the helper and joint geometry, and tags every vertex with its
 * region (head, torso, abdomen, arms, legs) by anatomical bounds taken from
 * MakeHuman's own joint markers, moved by the same targets. The tags are
 * blended a few rings across each border so a region's light fades rather
 * than steps. A heart of the plugin's own, modelled as a smooth union of
 * chambers and great vessels, sits behind the sternum, a little to the left.
 *
 * It writes `public/models/body-<variant>.glb`, quantized. Each mesh carries
 * `_W0` (head, torso, abdomen, arms) and `_W1` (legs, heart) weights. The
 * files are not meshopt- or Draco-compressed: both decoders are WebAssembly,
 * which RollRook's content security policy for plugin pages does not allow.
 * The plugin package is a zip, which compresses the quantized buffers further.
 */
class BodyModel {
    static OUT_DIR = path.join("public", "models");

    static BASE_FILE = "base.obj";

    /** The groups of the base mesh that are kept: the skin and the eyes. */
    static LIST_KEPT_GROUPS = ["body", "helper-l-eye", "helper-r-eye"];

    static LIST_REGIONS = ["head", "torso", "abdomen", "arms", "legs", "heart"];

    static LIST_RACES = ["african", "asian", "caucasian"];

    /** Each body's targets and weights; a race target's weight is shared equally among the three races. */
    static MAP_VARIANTS = {
        neutral: [{ target: "female-young", weight: 0.5, is_race: true }, { target: "male-young", weight: 0.5, is_race: true }],
        female: [{ target: "female-young", weight: 1, is_race: true }],
        male: [{ target: "male-young", weight: 1, is_race: true }, { target: "universal-male-young-maxmuscle-averageweight", weight: 0.3, is_race: false }],
    };

    /** The neutral body is scaled to this height, in metres; the others by the same factor, so they keep their heights. */
    static HEIGHT_M = 1.75;

    /** Rounds of neighbour averaging that soften each border between regions. */
    static BLEND_ROUNDS = 3;

    /** The base mesh's distance from the pelvis joint to the neck joint, which the bounds below scale with. */
    static BASE_TRUNK = 5.16;

    /** How far from the arm's axis a point still belongs to the arm, per unit of trunk scale. */
    static ARM_RADIUS = 0.78;

    /** The share of the upper arm's length, from the shoulder joint, left to the shoulder itself. */
    static DELTOID_SHARE = 0.12;

    /** Beyond the shoulder joint by this much, and no lower than HAND_FLOOR_DROP below the hip, are the hands: the thighs never reach that far out. */
    static HAND_BEYOND_SHOULDER = 0.62;

    static HAND_FLOOR_DROP = 2;

    /** The neck's base, below the neck joint, and its half width: above and within it is the head. */
    static NECK_DROP = 0.11;

    static NECK_HALF_WIDTH = 0.95;

    /** The inguinal line: legs lie below `hip − CROTCH_DROP + INGUINAL_SLOPE × |x|`. */
    static CROTCH_DROP = 0.87;

    static INGUINAL_SLOPE = 0.62;

    /** The lowest ribs, as a share of the way from the pelvis joint to the neck joint: below them is the abdomen. */
    static RIB_SHARE = 0.488;

    /** The heart's centre, as a share of the way from the pelvis joint to the neck joint, and to the left of the midline. */
    static HEART_SHARE = 0.665;

    static HEART_LEFT = 0.24;

    /** How far forward of the chest's middle the heart sits, as a share of the chest's depth. */
    static HEART_FORWARD = 0.1;

    /** The heart is modelled in centimetres; this many base-mesh units make a centimetre at trunk scale 1. */
    static HEART_UNITS_PER_CM = 0.088;

    /** The grid the heart's surface is extracted on, in centimetres. */
    static HEART_STEP_CM = 0.42;

    static HEART_BOUNDS = { min: [-5.6, -6.2, -5.4], max: [6.2, 9.4, 5.2] };

    /**
     * @param text - the OBJ file
     * @returns its vertices, the faces of the kept groups, and each joint marker's vertices
     */
    static parse(text) {
        const list_positions = [];
        const list_faces = [];
        const map_joints = new Map();
        let group = "";
        for (const line of text.split("\n")) {
            if (line.startsWith("v ")) {
                list_positions.push(line.trim().split(/\s+/).slice(1, 4).map(Number));
            } else if (line.startsWith("g ")) {
                group = line.slice(2).trim();
            } else if (line.startsWith("f ")) {
                const face = line.trim().split(/\s+/).slice(1).map((token) => Number(token.split("/")[0]) - 1);
                if (BodyModel.LIST_KEPT_GROUPS.includes(group)) {
                    list_faces.push(face);
                } else if (group.startsWith("joint-")) {
                    const set_vertices = map_joints.get(group) ?? new Set();
                    face.forEach((index) => set_vertices.add(index));
                    map_joints.set(group, set_vertices);
                }
            }
        }
        return { list_positions, list_faces, map_joints };
    }

    /**
     * @param text - a MakeHuman target file
     * @returns its offsets by vertex index
     */
    static target(text) {
        const map_offsets = new Map();
        for (const line of text.split("\n")) {
            if (line === "" || line.startsWith("#")) {
                continue;
            }
            const [index, dx, dy, dz] = line.trim().split(/\s+/).map(Number);
            map_offsets.set(index, [dx, dy, dz]);
        }
        return map_offsets;
    }

    /**
     * @param list_positions - the base mesh's vertices
     * @param list_targets - offsets and their weights
     * @returns the morphed vertices
     */
    static morph(list_positions, list_targets) {
        const list_morphed = list_positions.map((point) => [...point]);
        for (const { map_offsets, weight } of list_targets) {
            for (const [index, offset] of map_offsets) {
                const point = list_morphed[index];
                if (point !== undefined) {
                    for (let axis = 0; axis < 3; axis += 1) {
                        point[axis] += offset[axis] * weight;
                    }
                }
            }
        }
        return list_morphed;
    }

    /**
     * @param list_positions - a body's vertices
     * @param map_joints - each joint marker's vertices
     * @returns the joints the region bounds hang on, left side, and the trunk scale
     */
    static landmarks(list_positions, map_joints) {
        const centre = (name) => {
            const set_vertices = map_joints.get(name);
            const sum = [0, 0, 0];
            for (const index of set_vertices) {
                for (let axis = 0; axis < 3; axis += 1) {
                    sum[axis] += list_positions[index][axis] / set_vertices.size;
                }
            }
            return sum;
        };
        const pelvis = centre("joint-pelvis");
        const neck = centre("joint-neck");
        return {
            pelvis,
            neck,
            shoulder: centre("joint-l-shoulder"),
            elbow: centre("joint-l-elbow"),
            wrist: centre("joint-l-hand"),
            hip: centre("joint-l-upper-leg"),
            trunk: neck[1] - pelvis[1],
            scale: (neck[1] - pelvis[1]) / BodyModel.BASE_TRUNK,
        };
    }

    /**
     * @param point - a vertex
     * @param marks - the body's landmarks
     * @returns the index of its region in LIST_REGIONS
     */
    static region(point, marks) {
        const [x, y] = point;
        const side_x = Math.abs(x);
        if (BodyModel.is_arm(side_x, y, marks)) {
            return 3;
        }
        if (y < marks.hip[1] - BodyModel.CROTCH_DROP * marks.scale + BodyModel.INGUINAL_SLOPE * side_x) {
            return 4;
        }
        if (y > marks.neck[1] - BodyModel.NECK_DROP * marks.scale && side_x < BodyModel.NECK_HALF_WIDTH * marks.scale) {
            return 0;
        }
        if (y < marks.pelvis[1] + BodyModel.RIB_SHARE * marks.trunk) {
            return 2;
        }
        return 1;
    }

    static is_arm(side_x, y, marks) {
        if (side_x > marks.shoulder[0] + BodyModel.HAND_BEYOND_SHOULDER * marks.scale && y > marks.hip[1] - BodyModel.HAND_FLOOR_DROP * marks.scale) {
            return true;
        }
        const radius = BodyModel.ARM_RADIUS * marks.scale;
        const upper = BodyModel.segment(side_x, y, marks.shoulder, marks.elbow);
        if (upper.t > BodyModel.DELTOID_SHARE && upper.distance < radius) {
            return true;
        }
        const lower = BodyModel.segment(side_x, y, marks.elbow, marks.wrist);
        return lower.t > 0 && lower.distance < radius;
    }

    static segment(x, y, from, to) {
        const dx = to[0] - from[0];
        const dy = to[1] - from[1];
        const length_sq = dx * dx + dy * dy;
        const t = ((x - from[0]) * dx + (y - from[1]) * dy) / length_sq;
        const clamped = Math.min(1, Math.max(0, t));
        const distance = Math.hypot(x - (from[0] + clamped * dx), y - (from[1] + clamped * dy));
        return { t, distance };
    }

    /**
     * @param list_faces - the kept quads
     * @returns the kept vertices' indices in order, and the triangles and neighbours over them
     */
    static topology(list_faces) {
        const map_index = new Map();
        const list_kept = [];
        for (const face of list_faces) {
            for (const index of face) {
                if (!map_index.has(index)) {
                    map_index.set(index, list_kept.length);
                    list_kept.push(index);
                }
            }
        }
        const list_triangles = [];
        for (const face of list_faces) {
            const list_local = face.map((index) => map_index.get(index));
            for (let corner = 1; corner < list_local.length - 1; corner += 1) {
                list_triangles.push(list_local[0], list_local[corner], list_local[corner + 1]);
            }
        }
        const list_neighbours = Array.from({ length: list_kept.length }, () => new Set());
        for (let corner = 0; corner < list_triangles.length; corner += 3) {
            const [a, b, c] = list_triangles.slice(corner, corner + 3);
            list_neighbours[a].add(b).add(c);
            list_neighbours[b].add(a).add(c);
            list_neighbours[c].add(a).add(b);
        }
        return { list_kept, list_triangles, list_neighbours };
    }

    /**
     * @param list_positions - a body's vertices
     * @param topology - the kept vertices, triangles and neighbours
     * @param marks - the body's landmarks
     * @returns the skin: points, triangles, and soft region weights
     */
    static body(list_positions, topology, marks) {
        const list_points = topology.list_kept.map((index) => list_positions[index]);
        const count = list_points.length;
        const regions = BodyModel.LIST_REGIONS.length;
        let weights = new Float32Array(count * regions);
        list_points.forEach((point, index) => {
            weights[index * regions + BodyModel.region(point, marks)] = 1;
        });
        for (let round = 0; round < BodyModel.BLEND_ROUNDS; round += 1) {
            const next = new Float32Array(weights.length);
            for (let index = 0; index < count; index += 1) {
                const set_around = topology.list_neighbours[index];
                for (let region = 0; region < regions; region += 1) {
                    let sum = weights[index * regions + region];
                    for (const other of set_around) {
                        sum += weights[other * regions + region];
                    }
                    next[index * regions + region] = sum / (set_around.size + 1);
                }
            }
            weights = next;
        }
        return { list_points, list_triangles: topology.list_triangles, weights, normals: null };
    }

    static smin(a, b, k) {
        const h = Math.max(k - Math.abs(a - b), 0) / k;
        return Math.min(a, b) - (h * h * k) / 4;
    }

    static smax(a, b, k) {
        return -BodyModel.smin(-a, -b, k);
    }

    static capsule(p, a, b, radius) {
        const pa = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
        const ba = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
        const h = Math.min(1, Math.max(0, (pa[0] * ba[0] + pa[1] * ba[1] + pa[2] * ba[2]) / (ba[0] * ba[0] + ba[1] * ba[1] + ba[2] * ba[2])));
        return Math.hypot(pa[0] - ba[0] * h, pa[1] - ba[1] * h, pa[2] - ba[2] * h) - radius;
    }

    /** A cone with rounded ends: a sphere of radius_a at a blending into one of radius_b at b. */
    static round_cone(p, a, b, radius_a, radius_b) {
        const ba = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
        const length = Math.hypot(...ba);
        const axis = ba.map((value) => value / length);
        const pa = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
        const along = pa[0] * axis[0] + pa[1] * axis[1] + pa[2] * axis[2];
        const across = Math.hypot(pa[0] - axis[0] * along, pa[1] - axis[1] * along, pa[2] - axis[2] * along);
        const slope = (radius_a - radius_b) / length;
        const cos = Math.sqrt(Math.max(0, 1 - slope * slope));
        const k = along * cos - across * slope;
        if (k < 0) {
            return Math.hypot(along, across) - radius_a;
        }
        if (k > length * cos) {
            return Math.hypot(along - length, across) - radius_b;
        }
        return across * cos + along * slope - radius_a;
    }

    static ellipsoid(p, centre, radii) {
        const q = [0, 1, 2].map((axis) => (p[axis] - centre[axis]) / radii[axis]);
        const k0 = Math.hypot(...q);
        const k1 = Math.hypot(...q.map((value, axis) => value / radii[axis]));
        return k1 === 0 ? -Math.min(...radii) : (k0 * (k0 - 1)) / k1;
    }

    /**
     * The heart as a signed distance, in centimetres, x to the body's left, y up, z forward: the
     * two ventricles tapering to an apex down, left and forward, with the groove between them in
     * front; the atria and the right auricle above and behind; the aorta rising, arching back and
     * to the left with its three branches and descending; the pulmonary trunk in front of it,
     * dividing left and right; and the venae cavae on the right.
     *
     * @param p - a point
     * @returns its distance from the heart's surface, negative inside
     */
    static heart_distance(p) {
        const left_ventricle = BodyModel.round_cone(p, [0.9, 0.5, -0.5], [3.3, -4.2, 1.5], 3.1, 0.7);
        const right_ventricle = BodyModel.round_cone(p, [-1.3, 0.3, 0.9], [1.6, -3.4, 2.3], 2.6, 0.9);
        const left_atrium = BodyModel.ellipsoid(p, [1.1, 2.1, -1.9], [2.1, 1.5, 1.6]);
        const right_atrium = BodyModel.ellipsoid(p, [-2.6, 1.3, -0.4], [1.8, 2.1, 1.8]);
        const right_auricle = BodyModel.ellipsoid(p, [-1.9, 2.7, 1.1], [1.1, 0.8, 0.9]);
        let chambers = BodyModel.smin(left_ventricle, right_ventricle, 1.2);
        chambers = BodyModel.smin(chambers, left_atrium, 1.1);
        chambers = BodyModel.smin(chambers, right_atrium, 1.1);
        chambers = BodyModel.smin(chambers, right_auricle, 0.6);
        const groove = BodyModel.capsule(p, [0.2, 0.9, 2.9], [2.6, -3.7, 2.4], 0.3);
        chambers = BodyModel.smax(chambers, -groove, 0.6);
        const list_vessels = [
            BodyModel.capsule(p, [0.1, 1.4, 0.2], [0.1, 5.1, -0.2], 1.3),
            BodyModel.capsule(p, [0.1, 5.1, -0.2], [1.0, 6.4, -1.2], 1.22),
            BodyModel.capsule(p, [1.0, 6.4, -1.2], [2.2, 6.0, -2.5], 1.15),
            BodyModel.capsule(p, [2.2, 6.0, -2.5], [2.5, 1.4, -3.2], 1.05),
            BodyModel.capsule(p, [0.4, 5.8, -0.5], [-0.3, 8.6, -0.4], 0.55),
            BodyModel.capsule(p, [1.0, 6.5, -1.2], [1.1, 8.8, -1.3], 0.42),
            BodyModel.capsule(p, [1.6, 6.4, -1.8], [2.0, 8.6, -2.0], 0.42),
            BodyModel.capsule(p, [-0.5, 1.5, 1.7], [0.4, 4.4, 1.1], 1.15),
            BodyModel.capsule(p, [0.4, 4.4, 1.1], [2.8, 4.7, -0.7], 0.72),
            BodyModel.capsule(p, [0.4, 4.4, 1.1], [-2.1, 4.5, -0.9], 0.72),
            BodyModel.capsule(p, [-2.5, 2.2, -0.5], [-2.3, 7.4, -0.7], 0.95),
            BodyModel.capsule(p, [-2.5, 0.1, -0.8], [-2.7, -2.2, -1.3], 0.9),
            BodyModel.capsule(p, [2.4, 2.3, -2.4], [4.2, 2.6, -2.9], 0.45),
            BodyModel.capsule(p, [2.2, 1.6, -2.4], [4.0, 1.4, -3.0], 0.45),
        ];
        let distance = chambers;
        for (const vessel of list_vessels) {
            distance = BodyModel.smin(distance, vessel, 0.5);
        }
        return distance;
    }

    static heart_normal(p) {
        const epsilon = 0.02;
        const gradient = [0, 1, 2].map((axis) => {
            const plus = [...p];
            const minus = [...p];
            plus[axis] += epsilon;
            minus[axis] -= epsilon;
            return BodyModel.heart_distance(plus) - BodyModel.heart_distance(minus);
        });
        const length = Math.hypot(...gradient) || 1;
        return gradient.map((value) => value / length);
    }

    /**
     * Extract the heart's surface with naive surface nets, then pull each vertex onto the surface.
     *
     * @returns the heart in centimetres: points, triangles and normals
     */
    static heart_mesh() {
        const { min, max } = BodyModel.HEART_BOUNDS;
        const step = BodyModel.HEART_STEP_CM;
        const size = [0, 1, 2].map((axis) => Math.ceil((max[axis] - min[axis]) / step) + 1);
        const at = (i, j, k) => (k * size[1] + j) * size[0] + i;
        const values = new Float32Array(size[0] * size[1] * size[2]);
        for (let k = 0; k < size[2]; k += 1) {
            for (let j = 0; j < size[1]; j += 1) {
                for (let i = 0; i < size[0]; i += 1) {
                    values[at(i, j, k)] = BodyModel.heart_distance([min[0] + i * step, min[1] + j * step, min[2] + k * step]);
                }
            }
        }
        const map_cell_vertex = new Map();
        const list_points = [];
        const list_corners = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
        const list_edges = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
        for (let k = 0; k < size[2] - 1; k += 1) {
            for (let j = 0; j < size[1] - 1; j += 1) {
                for (let i = 0; i < size[0] - 1; i += 1) {
                    const list_values = list_corners.map(([di, dj, dk]) => values[at(i + di, j + dj, k + dk)]);
                    if (list_values.every((value) => value < 0) || list_values.every((value) => value >= 0)) {
                        continue;
                    }
                    const sum = [0, 0, 0];
                    let crossings = 0;
                    for (const [a, b] of list_edges) {
                        if ((list_values[a] < 0) !== (list_values[b] < 0)) {
                            const t = list_values[a] / (list_values[a] - list_values[b]);
                            for (let axis = 0; axis < 3; axis += 1) {
                                sum[axis] += list_corners[a][axis] + t * (list_corners[b][axis] - list_corners[a][axis]);
                            }
                            crossings += 1;
                        }
                    }
                    let point = [min[0] + (i + sum[0] / crossings) * step, min[1] + (j + sum[1] / crossings) * step, min[2] + (k + sum[2] / crossings) * step];
                    for (let pull = 0; pull < 3; pull += 1) {
                        const distance = BodyModel.heart_distance(point);
                        const normal = BodyModel.heart_normal(point);
                        point = point.map((value, axis) => value - normal[axis] * distance);
                    }
                    map_cell_vertex.set(at(i, j, k), list_points.length);
                    list_points.push(point);
                }
            }
        }
        const list_triangles = [];
        const quad = (list_cells, is_inside_first) => {
            const list_ids = list_cells.map(([i, j, k]) => map_cell_vertex.get(at(i, j, k)));
            if (list_ids.some((id) => id === undefined)) {
                return;
            }
            const [a, b, c, d] = is_inside_first ? list_ids : [...list_ids].reverse();
            list_triangles.push(a, b, c, a, c, d);
        };
        for (let k = 1; k < size[2] - 1; k += 1) {
            for (let j = 1; j < size[1] - 1; j += 1) {
                for (let i = 1; i < size[0] - 1; i += 1) {
                    const here = values[at(i, j, k)] < 0;
                    if (here !== (values[at(i + 1, j, k)] < 0)) {
                        quad([[i, j - 1, k - 1], [i, j, k - 1], [i, j, k], [i, j - 1, k]], here);
                    }
                    if (here !== (values[at(i, j + 1, k)] < 0)) {
                        quad([[i - 1, j, k - 1], [i - 1, j, k], [i, j, k], [i, j, k - 1]], here);
                    }
                    if (here !== (values[at(i, j, k + 1)] < 0)) {
                        quad([[i - 1, j - 1, k], [i, j - 1, k], [i, j, k], [i - 1, j, k]], here);
                    }
                }
            }
        }
        const normals = list_points.map((point) => BodyModel.heart_normal(point));
        for (let corner = 0; corner < list_triangles.length; corner += 3) {
            const [a, b, c] = list_triangles.slice(corner, corner + 3);
            const ab = [0, 1, 2].map((axis) => list_points[b][axis] - list_points[a][axis]);
            const ac = [0, 1, 2].map((axis) => list_points[c][axis] - list_points[a][axis]);
            const cross = [ab[1] * ac[2] - ab[2] * ac[1], ab[2] * ac[0] - ab[0] * ac[2], ab[0] * ac[1] - ab[1] * ac[0]];
            const outward = normals[a];
            if (cross[0] * outward[0] + cross[1] * outward[1] + cross[2] * outward[2] < 0) {
                list_triangles[corner + 1] = c;
                list_triangles[corner + 2] = b;
            }
        }
        return { list_points, list_triangles, normals };
    }

    /**
     * @param heart - the heart in centimetres
     * @param list_positions - the body's vertices
     * @param topology - the body's kept vertices
     * @param marks - the body's landmarks
     * @returns the heart placed in the body's chest, tagged as the heart
     */
    static place_heart(heart, list_positions, topology, marks) {
        const centre_y = marks.pelvis[1] + BodyModel.HEART_SHARE * marks.trunk;
        const list_depths = topology.list_kept
            .map((index) => list_positions[index])
            .filter((point) => Math.abs(point[0]) < 0.5 * marks.scale && Math.abs(point[1] - centre_y) < 0.12 * marks.scale)
            .map((point) => point[2]);
        const front = Math.max(...list_depths);
        const back = Math.min(...list_depths);
        const centre = [BodyModel.HEART_LEFT * marks.scale, centre_y, (front + back) / 2 + BodyModel.HEART_FORWARD * (front - back)];
        const units = BodyModel.HEART_UNITS_PER_CM * marks.scale;
        const regions = BodyModel.LIST_REGIONS.length;
        const weights = new Float32Array(heart.list_points.length * regions);
        for (let index = 0; index < heart.list_points.length; index += 1) {
            weights[index * regions + 5] = 1;
        }
        return {
            list_points: heart.list_points.map((point) => point.map((value, axis) => centre[axis] + value * units)),
            list_triangles: heart.list_triangles,
            weights,
            normals: heart.normals,
        };
    }

    /**
     * @param list_points - vertices in MakeHuman's units
     * @param frame - where the body's feet are, its depth middle, and the scale to metres
     * @returns positions in metres, the feet on the ground and the body centred
     */
    static place(list_points, frame) {
        const positions = new Float32Array(list_points.length * 3);
        list_points.forEach((point, index) => {
            positions[index * 3] = point[0] * frame.scale;
            positions[index * 3 + 1] = (point[1] - frame.min_y) * frame.scale;
            positions[index * 3 + 2] = (point[2] - frame.mid_z) * frame.scale;
        });
        return positions;
    }

    /**
     * @param positions - vertex positions
     * @param list_triangles - the triangles
     * @returns area-weighted smooth normals
     */
    static normals(positions, list_triangles) {
        const normals = new Float32Array(positions.length);
        for (let corner = 0; corner < list_triangles.length; corner += 3) {
            const [a, b, c] = list_triangles.slice(corner, corner + 3);
            const ab = [0, 1, 2].map((k) => positions[b * 3 + k] - positions[a * 3 + k]);
            const ac = [0, 1, 2].map((k) => positions[c * 3 + k] - positions[a * 3 + k]);
            const cross = [ab[1] * ac[2] - ab[2] * ac[1], ab[2] * ac[0] - ab[0] * ac[2], ab[0] * ac[1] - ab[1] * ac[0]];
            for (const index of [a, b, c]) {
                for (let k = 0; k < 3; k += 1) {
                    normals[index * 3 + k] += cross[k];
                }
            }
        }
        for (let index = 0; index < normals.length; index += 3) {
            const length = Math.hypot(normals[index], normals[index + 1], normals[index + 2]) || 1;
            for (let k = 0; k < 3; k += 1) {
                normals[index + k] /= length;
            }
        }
        return normals;
    }

    /**
     * @param document - the glTF document
     * @param name - the mesh's name
     * @param part - its points, triangles, weights and any normals of its own
     * @param frame - where the body stands
     * @returns a node holding the mesh
     */
    static node(document, name, part, frame) {
        const buffer = document.getRoot().listBuffers()[0];
        const positions = BodyModel.place(part.list_points, frame);
        const regions = BodyModel.LIST_REGIONS.length;
        const count = part.list_points.length;
        const weights_0 = new Uint8Array(count * 4);
        const weights_1 = new Uint8Array(count * 2);
        for (let index = 0; index < count; index += 1) {
            for (let region = 0; region < regions; region += 1) {
                const value = Math.round(part.weights[index * regions + region] * 255);
                if (region < 4) {
                    weights_0[index * 4 + region] = value;
                } else {
                    weights_1[index * 2 + region - 4] = value;
                }
            }
        }
        const normals = part.normals === null ? BodyModel.normals(positions, part.list_triangles) : new Float32Array(part.normals.flat());
        const accessor = (type, array, is_normalized = false) => document.createAccessor().setType(type).setArray(array).setNormalized(is_normalized).setBuffer(buffer);
        const indices = count < 65536 ? new Uint16Array(part.list_triangles) : new Uint32Array(part.list_triangles);
        const primitive = document.createPrimitive()
            .setAttribute("POSITION", accessor("VEC3", positions))
            .setAttribute("NORMAL", accessor("VEC3", normals))
            .setAttribute("_W0", accessor("VEC4", weights_0, true))
            .setAttribute("_W1", accessor("VEC2", weights_1, true))
            .setIndices(accessor("SCALAR", indices));
        return document.createNode(name).setMesh(document.createMesh(name).addPrimitive(primitive));
    }
}

async function main() {
    const source_dir = process.argv[2];
    if (source_dir === undefined) {
        throw new Error("usage: node scripts/body-model.mjs <folder holding base.obj and the targets>");
    }
    const read = (name) => fs.readFileSync(path.join(source_dir, name), "utf8");
    const { list_positions, list_faces, map_joints } = BodyModel.parse(read(BodyModel.BASE_FILE));
    const topology = BodyModel.topology(list_faces);
    const heart = BodyModel.heart_mesh();
    const map_target_cache = new Map();
    const load_target = (name) => {
        if (!map_target_cache.has(name)) {
            map_target_cache.set(name, BodyModel.target(read(`${name}.target`)));
        }
        return map_target_cache.get(name);
    };
    const map_bodies = new Map();
    for (const [variant, list_parts] of Object.entries(BodyModel.MAP_VARIANTS)) {
        const list_targets = list_parts.flatMap((part) => part.is_race
            ? BodyModel.LIST_RACES.map((race) => ({ map_offsets: load_target(`${race}-${part.target}`), weight: part.weight / BodyModel.LIST_RACES.length }))
            : [{ map_offsets: load_target(part.target), weight: part.weight }]);
        map_bodies.set(variant, BodyModel.morph(list_positions, list_targets));
    }
    const neutral_points = topology.list_kept.map((index) => map_bodies.get("neutral")[index]);
    const neutral_y = neutral_points.map((point) => point[1]);
    const scale = BodyModel.HEIGHT_M / (Math.max(...neutral_y) - Math.min(...neutral_y));
    await MeshoptEncoder.ready;
    fs.mkdirSync(BodyModel.OUT_DIR, { recursive: true });
    const io = new NodeIO().registerExtensions([KHRMeshQuantization]);
    for (const [variant, list_morphed] of map_bodies) {
        const marks = BodyModel.landmarks(list_morphed, map_joints);
        const body = BodyModel.body(list_morphed, topology, marks);
        const list_y = body.list_points.map((point) => point[1]);
        const list_z = body.list_points.map((point) => point[2]);
        const frame = { scale, min_y: Math.min(...list_y), mid_z: (Math.min(...list_z) + Math.max(...list_z)) / 2 };
        const document = new Document();
        document.createBuffer();
        const scene = document.createScene(variant);
        scene.addChild(BodyModel.node(document, "body", body, frame));
        scene.addChild(BodyModel.node(document, "heart", BodyModel.place_heart(heart, list_morphed, topology, marks), frame));
        document.getRoot().setDefaultScene(scene);
        await document.transform(
            reorder({ encoder: MeshoptEncoder }),
            quantize({ quantizePosition: 14, quantizeNormal: 8 }),
        );
        const out_path = path.join(BodyModel.OUT_DIR, `body-${variant}.glb`);
        await io.write(out_path, document);
        console.log(`${out_path}: ${fs.statSync(out_path).size} bytes, ${body.list_points.length} body and ${heart.list_points.length} heart vertices, ${(Math.max(...list_y) - Math.min(...list_y)) * scale} m tall`);
    }
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
