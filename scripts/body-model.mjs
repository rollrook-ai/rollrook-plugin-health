import fs from "node:fs";
import path from "node:path";
import { Document, NodeIO } from "@gltf-transform/core";
import { KHRMeshQuantization } from "@gltf-transform/extensions";
import { quantize, reorder } from "@gltf-transform/functions";
import { MeshoptEncoder } from "meshoptimizer";

/**
 * Builds the overview's 3D body from MakeHuman's base mesh (hm08, CC0):
 *
 *     curl -Lo base.obj https://raw.githubusercontent.com/makehumancommunity/makehuman/master/makehuman/data/3dobjs/base.obj
 *     node scripts/body-model.mjs base.obj
 *
 * It keeps the skin and the eyes, drops the helper and joint geometry, tags
 * every vertex with the region it belongs to (head, torso, abdomen, arms,
 * legs) by anatomical bounds taken from MakeHuman's own joint markers, blends
 * the tags a few rings across each border so a region's light fades rather
 * than steps, adds a heart of its own shape inside the chest, and writes
 * `public/models/body.glb`, quantized. Each mesh
 * carries `_W0` (head, torso, abdomen, arms) and `_W1` (legs, heart) weights.
 *
 * The file is quantized (KHR_mesh_quantization) but not meshopt- or
 * Draco-compressed: both decoders are WebAssembly, which RollRook's content
 * security policy for plugin pages does not allow. The plugin package is a
 * zip, which compresses the quantized buffers further.
 */
class BodyModel {
    static OUT_PATH = path.join("public", "models", "body.glb");

    /** The groups of the base mesh that are kept: the skin and the eyes. */
    static LIST_KEPT_GROUPS = ["body", "helper-l-eye", "helper-r-eye"];

    static LIST_REGIONS = ["head", "torso", "abdomen", "arms", "legs", "heart"];

    /** The body is scaled to this height, in metres. */
    static HEIGHT_M = 1.75;

    /** Rounds of neighbour averaging that soften each border between regions. */
    static BLEND_ROUNDS = 3;

    /** MakeHuman's joint markers, left side, in its own units (x left, y up, z forward). */
    static SHOULDER = [1.68, 5.25];

    static ELBOW = [3.13, 3.49];

    static WRIST = [4.31, 2.45];

    /** How far from the arm's axis a point still belongs to the arm. */
    static ARM_RADIUS = 0.78;

    /** The share of the upper arm's length, from the shoulder joint, left to the shoulder itself. */
    static DELTOID_SHARE = 0.12;

    /** Below this height, and away from the trunk, are the hands. */
    static HAND_MIN_X = 2.3;

    /** The neck's base: above it, and within the neck's width, is the head. */
    static NECK_BASE_Y = 5.78;

    static NECK_HALF_WIDTH = 0.95;

    /** The inguinal line: legs lie below `CROTCH_Y + INGUINAL_SLOPE × |x|`. */
    static CROTCH_Y = -0.38;

    static INGUINAL_SLOPE = 0.62;

    /** The lowest ribs: below them is the abdomen. */
    static RIB_Y = 3.25;

    /** The heart, in MakeHuman's units: centre, size, and the tilt of its apex towards the left. */
    static HEART_CENTRE = [0.36, 4.2, 0.36];

    static HEART_RADIUS = 0.46;

    static HEART_TILT_RAD = -0.6;

    /**
     * @param text - the OBJ file
     * @returns its vertices and the faces of the kept groups
     */
    static parse(text) {
        const list_positions = [];
        const list_faces = [];
        let group = "";
        for (const line of text.split("\n")) {
            if (line.startsWith("v ")) {
                list_positions.push(line.trim().split(/\s+/).slice(1, 4).map(Number));
            } else if (line.startsWith("g ")) {
                group = line.slice(2).trim();
            } else if (line.startsWith("f ") && BodyModel.LIST_KEPT_GROUPS.includes(group)) {
                list_faces.push(line.trim().split(/\s+/).slice(1).map((token) => Number(token.split("/")[0]) - 1));
            }
        }
        return { list_positions, list_faces };
    }

    /**
     * @param point - a vertex, in MakeHuman's units
     * @returns the index of its region in LIST_REGIONS
     */
    static region(point) {
        const [x, y] = point;
        const side_x = Math.abs(x);
        if (BodyModel.is_arm(side_x, y)) {
            return 3;
        }
        if (y < BodyModel.CROTCH_Y + BodyModel.INGUINAL_SLOPE * side_x) {
            return 4;
        }
        if (y > BodyModel.NECK_BASE_Y && side_x < BodyModel.NECK_HALF_WIDTH) {
            return 0;
        }
        if (y < BodyModel.RIB_Y) {
            return 2;
        }
        return 1;
    }

    static is_arm(side_x, y) {
        if (side_x > BodyModel.HAND_MIN_X && y > 0.8) {
            return true;
        }
        const upper = BodyModel.segment(side_x, y, BodyModel.SHOULDER, BodyModel.ELBOW);
        if (upper.t > BodyModel.DELTOID_SHARE && upper.distance < BodyModel.ARM_RADIUS) {
            return true;
        }
        const lower = BodyModel.segment(side_x, y, BodyModel.ELBOW, BodyModel.WRIST);
        return lower.t > 0 && lower.distance < BodyModel.ARM_RADIUS;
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
     * @param list_positions - every vertex of the OBJ
     * @param list_faces - the kept quads
     * @returns the skin: positions, triangles, and soft region weights
     */
    static body(list_positions, list_faces) {
        const map_index = new Map();
        const list_kept = [];
        for (const face of list_faces) {
            for (const index of face) {
                if (!map_index.has(index)) {
                    map_index.set(index, list_kept.length);
                    list_kept.push(list_positions[index]);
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
        const count = list_kept.length;
        const regions = BodyModel.LIST_REGIONS.length;
        let weights = new Float32Array(count * regions);
        list_kept.forEach((point, index) => {
            weights[index * regions + BodyModel.region(point)] = 1;
        });
        const list_neighbours = Array.from({ length: count }, () => new Set());
        for (let corner = 0; corner < list_triangles.length; corner += 3) {
            const [a, b, c] = list_triangles.slice(corner, corner + 3);
            list_neighbours[a].add(b).add(c);
            list_neighbours[b].add(a).add(c);
            list_neighbours[c].add(a).add(b);
        }
        for (let round = 0; round < BodyModel.BLEND_ROUNDS; round += 1) {
            const next = new Float32Array(weights.length);
            for (let index = 0; index < count; index += 1) {
                const set_around = list_neighbours[index];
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
        return { list_points: list_kept, list_triangles, weights };
    }

    /**
     * @returns a heart of its own shape: rounded atria above, tapering to an apex tilted to the left
     */
    static heart() {
        const rings = 40;
        const segments = 56;
        const list_points = [];
        const list_triangles = [];
        const cos_tilt = Math.cos(BodyModel.HEART_TILT_RAD);
        const sin_tilt = Math.sin(BodyModel.HEART_TILT_RAD);
        for (let ring = 0; ring <= rings; ring += 1) {
            const theta = (ring / rings) * Math.PI;
            for (let segment = 0; segment <= segments; segment += 1) {
                const phi = (segment / segments) * Math.PI * 2;
                let x = Math.sin(theta) * Math.cos(phi);
                let y = Math.cos(theta);
                let z = Math.sin(theta) * Math.sin(phi) * 0.78;
                const taper = y < 0 ? 1 + 0.62 * y : 1 + 0.08 * y;
                const lobes = y > 0.2 ? 1 + 0.16 * (y - 0.2) * Math.cos(phi) ** 2 : 1;
                x *= taper * lobes;
                z *= taper;
                y = y < 0 ? y * 1.32 : y * 0.9 - 0.12 * Math.sin(phi) ** 2 * y * y;
                const radius = BodyModel.HEART_RADIUS;
                const tilted_x = x * cos_tilt - y * sin_tilt;
                const tilted_y = x * sin_tilt + y * cos_tilt;
                list_points.push([
                    BodyModel.HEART_CENTRE[0] + tilted_x * radius,
                    BodyModel.HEART_CENTRE[1] + tilted_y * radius,
                    BodyModel.HEART_CENTRE[2] + z * radius,
                ]);
            }
        }
        for (let ring = 0; ring < rings; ring += 1) {
            for (let segment = 0; segment < segments; segment += 1) {
                const a = ring * (segments + 1) + segment;
                const b = a + segments + 1;
                list_triangles.push(a, a + 1, b, a + 1, b + 1, b);
            }
        }
        const regions = BodyModel.LIST_REGIONS.length;
        const weights = new Float32Array(list_points.length * regions);
        for (let index = 0; index < list_points.length; index += 1) {
            weights[index * regions + 5] = 1;
        }
        return { list_points, list_triangles, weights };
    }

    /**
     * @param list_points - vertices in MakeHuman's units
     * @param bounds - the skin's lowest y and its height
     * @returns positions in metres, the feet on the ground and the body centred
     */
    static place(list_points, bounds) {
        const scale = BodyModel.HEIGHT_M / bounds.height;
        const positions = new Float32Array(list_points.length * 3);
        list_points.forEach((point, index) => {
            positions[index * 3] = point[0] * scale;
            positions[index * 3 + 1] = (point[1] - bounds.min_y) * scale;
            positions[index * 3 + 2] = (point[2] - bounds.mid_z) * scale;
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
     * @param part - its points, triangles and weights
     * @param bounds - where the body stands
     * @returns a node holding the mesh
     */
    static node(document, name, part, bounds) {
        const buffer = document.getRoot().listBuffers()[0];
        const positions = BodyModel.place(part.list_points, bounds);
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
        const accessor = (type, array, is_normalized = false) => document.createAccessor().setType(type).setArray(array).setNormalized(is_normalized).setBuffer(buffer);
        const primitive = document.createPrimitive()
            .setAttribute("POSITION", accessor("VEC3", positions))
            .setAttribute("NORMAL", accessor("VEC3", BodyModel.normals(positions, part.list_triangles)))
            .setAttribute("_W0", accessor("VEC4", weights_0, true))
            .setAttribute("_W1", accessor("VEC2", weights_1, true))
            .setIndices(accessor("SCALAR", part.list_points.length < 65536 ? new Uint16Array(part.list_triangles) : new Uint32Array(part.list_triangles)));
        return document.createNode(name).setMesh(document.createMesh(name).addPrimitive(primitive));
    }
}

async function main() {
    const source = process.argv[2];
    if (source === undefined) {
        throw new Error("usage: node scripts/body-model.mjs base.obj");
    }
    const { list_positions, list_faces } = BodyModel.parse(fs.readFileSync(source, "utf8"));
    const body = BodyModel.body(list_positions, list_faces);
    const list_y = body.list_points.map((point) => point[1]);
    const list_z = body.list_points.map((point) => point[2]);
    const bounds = {
        min_y: Math.min(...list_y),
        height: Math.max(...list_y) - Math.min(...list_y),
        mid_z: (Math.min(...list_z) + Math.max(...list_z)) / 2,
    };
    const document = new Document();
    document.createBuffer();
    const scene = document.createScene("body");
    scene.addChild(BodyModel.node(document, "body", body, bounds));
    scene.addChild(BodyModel.node(document, "heart", BodyModel.heart(), bounds));
    document.getRoot().setDefaultScene(scene);
    await MeshoptEncoder.ready;
    await document.transform(
        reorder({ encoder: MeshoptEncoder }),
        quantize({ quantizePosition: 14, quantizeNormal: 8 }),
    );
    fs.mkdirSync(path.dirname(BodyModel.OUT_PATH), { recursive: true });
    const io = new NodeIO().registerExtensions([KHRMeshQuantization]);
    await io.write(BodyModel.OUT_PATH, document);
    console.log(`${BodyModel.OUT_PATH}: ${fs.statSync(BodyModel.OUT_PATH).size} bytes, ${body.list_points.length} body vertices`);
}

main().catch((err) => {
    console.error(err);
    process.exit(1);
});
