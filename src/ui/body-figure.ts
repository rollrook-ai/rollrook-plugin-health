import { visibility } from "@rollrook-ai/sdk";
import {
    Box3,
    CircleGeometry,
    Color,
    Group,
    Mesh,
    PerspectiveCamera,
    Raycaster,
    Scene,
    ShaderMaterial,
    Sphere,
    Vector2,
    Vector3,
    WebGLRenderer,
} from "three";
import type { BufferGeometry, Intersection, Object3D } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { BodyRegion, BodySex } from "../body-scores.js";
import { Dom } from "./dom.js";

/** What the figure tells its owner: a region pointed at or picked, or nothing. */
export interface BodyFigureEvents {
    /** The pointer moved onto a region, or off the body; with where it is in the viewport. */
    on_hover: (region: BodyRegion | null, client_x: number, client_y: number) => void;
    /** A region was clicked, or the space around the body. */
    on_select: (region: BodyRegion | null) => void;
}

/** One region's look: how full its light is, how much of the warning red it takes, and whether it has a score at all. */
export interface RegionLook {
    region: BodyRegion;
    score: number | null;
}

/** The body drawn: shaped by the sex set in the plugin's settings, or neither when it is unset. */
export type BodyShape = "neutral" | BodySex;

/** A value the figure eases towards its target from frame to frame. */
export interface EasedValue {
    value: number;
    target: number;
}

/**
 * The overview's body: MakeHuman's base mesh drawn as a translucent ink
 * sculpture whose regions fill and brighten with their scores, a heart of
 * its own inside the chest. It turns slowly, follows a drag, highlights the
 * region under the pointer and reports clicks. It draws at most 30 frames a
 * second and only while it shows and something moves; it stops entirely
 * while the page or the overview is hidden.
 */
export class BodyFigure {
    /** The regions in the order of the model's weight channels: `_w0` holds the first four, `_w1` the last two. */
    static readonly LIST_CHANNELS: readonly BodyRegion[] = ["head", "torso", "abdomen", "arms", "legs", "heart"];

    static readonly MAP_MODEL_PATHS: Readonly<Record<BodyShape, string>> = {
        neutral: "models/body-neutral.glb",
        female: "models/body-female.glb",
        male: "models/body-male.glb",
    };

    /** One full turn takes this long. */
    static readonly TURN_SECONDS = 20;

    static readonly MIN_FRAME_MS = 1000 / 30;

    /** Turning resumes this long after a drag ends or the pointer leaves the body. */
    static readonly RESUME_MS = 1400;

    /** A press that moves less than this is a click, not a drag. */
    static readonly CLICK_SLOP_PX = 4;

    /** Radians turned per pixel dragged. */
    static readonly DRAG_RAD_PER_PX = 0.012;

    /** How the body faces when it starts: a three-quarter view. */
    static readonly START_ANGLE = -0.42;

    static readonly MAX_PIXEL_RATIO = 2;

    /** How long eased values take to get most of the way, in milliseconds. */
    static readonly EASE_SCORE_MS = 420;

    static readonly EASE_FOCUS_MS = 110;

    /** Below this score a region takes on the warning red. */
    static readonly WARN_BELOW = 40;

    /** How full a region without data is drawn. */
    static readonly NEUTRAL_LEVEL = 0.3;

    /** A score's light rises with its power, so the gap between a middling and a good score shows. */
    static readonly LEVEL_CURVE = 1.6;

    /** How much of the warning red a region just under WARN_BELOW takes; it reaches all of it at 0. */
    static readonly WARN_MIN = 0.4;

    static readonly CAMERA_FOV = 20;

    static readonly CAMERA_DISTANCE = 5.6;

    static readonly LOOK_HEIGHT = 0.9;

    static readonly MAP_INK: Readonly<Record<"light" | "dark", string>> = { light: "#101218", dark: "#f3f5fb" };

    static readonly MAP_WARN: Readonly<Record<"light" | "dark", string>> = { light: "#c81d4e", dark: "#ff5c80" };

    static readonly VERTEX_SHADER = `
        attribute vec4 _w0;
        attribute vec2 _w1;
        varying vec3 v_normal;
        varying vec3 v_view;
        varying vec4 v_w0;
        varying vec2 v_w1;
        varying vec3 v_world;
        void main() {
            vec4 view_position = modelViewMatrix * vec4(position, 1.0);
            v_world = (modelMatrix * vec4(position, 1.0)).xyz;
            v_normal = normalize(normalMatrix * normal);
            v_view = -view_position.xyz;
            v_w0 = _w0;
            v_w1 = _w1;
            gl_Position = projectionMatrix * view_position;
        }
    `;

    static readonly FRAGMENT_SHADER = `
        uniform vec3 u_ink;
        uniform vec3 u_warn;
        uniform float u_level[6];
        uniform float u_warning[6];
        uniform float u_focus[6];
        uniform float u_dim;
        uniform float u_gain;
        uniform float u_dark;
        uniform float u_core;
        uniform vec3 u_heart;
        uniform float u_heart_radius;
        varying vec3 v_normal;
        varying vec3 v_view;
        varying vec4 v_w0;
        varying vec2 v_w1;
        varying vec3 v_world;
        void main() {
            float list_weights[6];
            list_weights[0] = v_w0.x;
            list_weights[1] = v_w0.y;
            list_weights[2] = v_w0.z;
            list_weights[3] = v_w0.w;
            list_weights[4] = v_w1.x;
            list_weights[5] = v_w1.y;
            float total = 0.0;
            float level = 0.0;
            float warning = 0.0;
            float focus = 0.0;
            for (int index = 0; index < 6; index++) {
                total += list_weights[index];
                level += list_weights[index] * u_level[index];
                warning += list_weights[index] * u_warning[index];
                focus += list_weights[index] * u_focus[index];
            }
            total = max(total, 0.001);
            level /= total;
            warning /= total;
            focus /= total;
            vec3 normal = normalize(v_normal);
            if (!gl_FrontFacing) {
                normal = -normal;
            }
            vec3 toward = normalize(v_view);
            float facing = clamp(dot(normal, toward), 0.0, 1.0);
            float rim = pow(1.0 - facing, 3.0);
            float key = clamp(dot(normal, normalize(vec3(-0.45, 0.75, 0.55))), 0.0, 1.0);
            float shade = mix(0.8 + 0.2 * key, 0.66 + 0.34 * key, u_dark);
            vec3 ray = normalize(v_world - cameraPosition);
            vec3 to_heart = u_heart - cameraPosition;
            float along = dot(to_heart, ray);
            float miss = length(to_heart - ray * along);
            float spread = miss / (0.62 * u_heart_radius);
            float window = exp(-spread * spread) * step(length(v_world - cameraPosition), along);
            float fill = mix(0.03, mix(0.86, 0.68, u_dark), level) * shade * (1.0 - mix(0.5, 0.66, u_dark) * window);
            float edge = rim * (0.07 + 0.6 * level * level);
            float core = (0.3 + 0.5 * key) * mix(0.3, 1.0, level) + rim * (0.12 + 0.4 * level);
            float alpha = mix(fill + edge, core, u_core) + warning * 0.14 + focus * 0.18;
            alpha *= mix(1.0, 0.55, u_dim * (1.0 - focus));
            vec3 color = mix(u_ink, u_warn, warning);
            gl_FragColor = vec4(color, clamp(alpha * u_gain, 0.0, 1.0));
        }
    `;

    static readonly GROUND_FRAGMENT_SHADER = `
        uniform vec3 u_ink;
        varying vec2 v_uv;
        void main() {
            float distance = length(v_uv - 0.5) * 2.0;
            float alpha = 0.11 * (1.0 - smoothstep(0.0, 1.0, distance));
            gl_FragColor = vec4(u_ink, alpha);
        }
    `;

    static readonly GROUND_VERTEX_SHADER = `
        varying vec2 v_uv;
        void main() {
            v_uv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
    `;

    readonly element: HTMLDivElement;

    private readonly events: BodyFigureEvents;
    private readonly canvas: HTMLCanvasElement;
    private renderer: WebGLRenderer | null = null;
    private readonly scene = new Scene();
    private readonly camera = new PerspectiveCamera(BodyFigure.CAMERA_FOV, 1, 0.1, 50);
    private readonly turntable = new Group();
    private readonly raycaster = new Raycaster();
    private readonly pointer = new Vector2();
    private readonly list_materials: ShaderMaterial[] = [];
    private readonly ground_material: ShaderMaterial;
    private list_pickable: Mesh[] = [];
    private model: Object3D | null = null;
    private readonly heart_centre = new Vector3();
    private readonly heart_local = new Vector3();
    private heart_radius = 0;
    private wanted_shape: BodyShape = "neutral";
    private body_mesh: Mesh | null = null;
    private heart_mesh: Mesh | null = null;
    private readonly map_level = new Map<BodyRegion, EasedValue>();
    private readonly map_warning = new Map<BodyRegion, EasedValue>();
    private readonly map_focus = new Map<BodyRegion, EasedValue>();
    private readonly dim: EasedValue = { value: 0, target: 0 };
    private hovered: BodyRegion | null = null;
    private selected: BodyRegion | null = null;
    private angle = BodyFigure.START_ANGLE;
    private last_client_x = 0;
    private last_client_y = 0;
    private drag_start_x = 0;
    private drag_last_x = 0;
    private is_pressed = false;
    private is_dragging = false;
    private pointer_inside = false;
    private has_pointer_move = false;
    private resume_at = 0;
    private frame_id: number | null = null;
    private last_frame = 0;
    private last_tick = 0;
    private is_in_view = false;
    private is_disposed = false;
    private readonly reduced_motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    private readonly resize_observer: ResizeObserver;
    private readonly intersection_observer: IntersectionObserver;
    private readonly theme_observer: MutationObserver;
    private readonly stop_visibility: () => void;

    /**
     * @param events - what to call when a region is pointed at or clicked
     */
    constructor(events: BodyFigureEvents) {
        this.events = events;
        this.element = Dom.element("div", "body-figure");
        this.canvas = Dom.element("canvas", "body-canvas");
        this.canvas.setAttribute("aria-hidden", "true");
        this.element.append(this.canvas);
        for (const region of BodyFigure.LIST_CHANNELS) {
            this.map_level.set(region, { value: BodyFigure.NEUTRAL_LEVEL, target: BodyFigure.NEUTRAL_LEVEL });
            this.map_warning.set(region, { value: 0, target: 0 });
            this.map_focus.set(region, { value: 0, target: 0 });
        }
        this.ground_material = new ShaderMaterial({
            uniforms: { u_ink: { value: new Color() } },
            vertexShader: BodyFigure.GROUND_VERTEX_SHADER,
            fragmentShader: BodyFigure.GROUND_FRAGMENT_SHADER,
            transparent: true,
            depthWrite: false,
        });
        const ground = new Mesh(new CircleGeometry(0.5, 48), this.ground_material);
        ground.rotation.x = -Math.PI / 2;
        ground.renderOrder = -1;
        this.scene.add(ground, this.turntable);
        this.camera.position.set(0, BodyFigure.LOOK_HEIGHT + 0.05, BodyFigure.CAMERA_DISTANCE);
        this.camera.lookAt(0, BodyFigure.LOOK_HEIGHT, 0);
        this.turntable.rotation.y = this.angle;
        this.resize_observer = new ResizeObserver(() => this.resize());
        this.intersection_observer = new IntersectionObserver((list_entries: IntersectionObserverEntry[]) => {
            this.is_in_view = list_entries.some((entry: IntersectionObserverEntry) => entry.isIntersecting);
            this.wake();
        });
        this.theme_observer = new MutationObserver(() => this.apply_theme());
        this.stop_visibility = visibility.on_change(() => this.wake());
        this.canvas.addEventListener("pointerdown", (event: PointerEvent) => this.press(event));
        this.canvas.addEventListener("pointermove", (event: PointerEvent) => this.move(event));
        this.canvas.addEventListener("pointerup", (event: PointerEvent) => this.release(event));
        this.canvas.addEventListener("pointercancel", () => this.cancel());
        this.canvas.addEventListener("pointerleave", () => this.leave());
        this.reduced_motion.addEventListener("change", () => this.wake());
    }

    /**
     * Create the renderer and load the body; until it loads the figure stays empty.
     *
     * @param shape - the body to draw
     * @throws Error when WebGL is not available or the model cannot be read
     */
    async start(shape: BodyShape): Promise<void> {
        this.wanted_shape = shape;
        this.renderer = new WebGLRenderer({
            canvas: this.canvas,
            alpha: true,
            antialias: true,
            powerPreference: "low-power",
            premultipliedAlpha: true,
        });
        this.renderer.setClearColor(0x000000, 0);
        this.resize_observer.observe(this.element);
        this.intersection_observer.observe(this.element);
        this.theme_observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-rr-scheme"] });
        this.apply_theme();
        await this.load(shape);
    }

    /**
     * Draw another body, once it has loaded; the one showing stays until then.
     *
     * @param shape - the body to draw
     * @throws Error when the model cannot be read
     */
    async reshape(shape: BodyShape): Promise<void> {
        if (shape === this.wanted_shape) {
            return;
        }
        this.wanted_shape = shape;
        if (this.renderer !== null) {
            await this.load(shape);
        }
    }

    /**
     * Show the regions' scores, and the region picked.
     *
     * @param list_looks - each region's score
     * @param selected - the region whose breakdown shows, or null
     */
    show(list_looks: readonly RegionLook[], selected: BodyRegion | null): void {
        for (const look of list_looks) {
            const level = this.map_level.get(look.region);
            const warning = this.map_warning.get(look.region);
            if (level === undefined || warning === undefined) {
                continue;
            }
            level.target = look.score === null ? BodyFigure.NEUTRAL_LEVEL : (look.score / 100) ** BodyFigure.LEVEL_CURVE;
            warning.target = look.score !== null && look.score < BodyFigure.WARN_BELOW
                ? BodyFigure.WARN_MIN + (1 - BodyFigure.WARN_MIN) * ((BodyFigure.WARN_BELOW - look.score) / BodyFigure.WARN_BELOW)
                : 0;
        }
        this.selected = selected;
        this.refocus();
        this.wake();
    }

    /**
     * @param region - the region to light as if pointed at, from the list beside the body, or null
     */
    preview(region: BodyRegion | null): void {
        this.hovered = region;
        this.refocus();
        this.wake();
    }

    /** Stop drawing, release the GPU and every observer. */
    dispose(): void {
        this.is_disposed = true;
        if (this.frame_id !== null) {
            cancelAnimationFrame(this.frame_id);
            this.frame_id = null;
        }
        this.resize_observer.disconnect();
        this.intersection_observer.disconnect();
        this.theme_observer.disconnect();
        this.stop_visibility();
        if (this.model !== null) {
            this.free_model(this.model);
            this.model = null;
        }
        this.ground_material.dispose();
        this.renderer?.dispose();
        this.renderer?.forceContextLoss();
        this.renderer = null;
    }

    private async load(shape: BodyShape): Promise<void> {
        const loader = new GLTFLoader();
        const gltf = await loader.loadAsync(new URL(BodyFigure.MAP_MODEL_PATHS[shape], document.baseURI).href);
        if (this.is_disposed || shape !== this.wanted_shape) {
            this.free_model(gltf.scene);
            return;
        }
        if (this.model !== null) {
            this.turntable.remove(this.model);
            this.free_model(this.model);
        }
        this.body_mesh = null;
        this.heart_mesh = null;
        const list_meshes: Mesh[] = [];
        gltf.scene.traverse((node: Object3D) => {
            if (node instanceof Mesh) {
                list_meshes.push(node);
            }
        });
        const heart = list_meshes.find((mesh: Mesh) => mesh.name === "heart");
        if (heart !== undefined) {
            gltf.scene.updateMatrixWorld(true);
            const sphere = new Box3().setFromObject(heart).getBoundingSphere(new Sphere());
            this.heart_radius = sphere.radius;
            this.heart_local.copy(sphere.center);
        }
        for (const mesh of list_meshes) {
            this.adopt(mesh);
        }
        this.model = gltf.scene;
        this.turntable.add(gltf.scene);
        this.element.classList.add("is-ready");
        this.resize();
        this.ease(0);
        this.wake();
    }

    /** Free a body's geometry and the materials drawing it. */
    private free_model(model: Object3D): void {
        const set_released = new Set<ShaderMaterial>();
        model.traverse((node: Object3D) => {
            if (node instanceof Mesh) {
                (node.geometry as BufferGeometry).dispose();
                if (node.material instanceof ShaderMaterial) {
                    set_released.add(node.material);
                }
            }
        });
        for (const material of set_released) {
            material.dispose();
        }
        const list_kept = this.list_materials.filter((material: ShaderMaterial) => !set_released.has(material));
        this.list_materials.splice(0, this.list_materials.length, ...list_kept);
    }

    private adopt(mesh: Mesh): void {
        const is_heart = mesh.name === "heart";
        const uniforms = {
            u_ink: { value: new Color() },
            u_warn: { value: new Color() },
            u_level: { value: new Array<number>(6).fill(BodyFigure.NEUTRAL_LEVEL) },
            u_warning: { value: new Array<number>(6).fill(0) },
            u_focus: { value: new Array<number>(6).fill(0) },
            u_dim: { value: 0 },
            u_gain: { value: 1 },
            u_dark: { value: 0 },
            u_core: { value: is_heart ? 1 : 0 },
            u_heart: { value: this.heart_centre },
            u_heart_radius: { value: is_heart ? 0 : this.heart_radius },
        };
        const color = new ShaderMaterial({
            uniforms,
            vertexShader: BodyFigure.VERTEX_SHADER,
            fragmentShader: BodyFigure.FRAGMENT_SHADER,
            transparent: true,
            depthWrite: is_heart,
        });
        this.list_materials.push(color);
        mesh.material = color;
        mesh.renderOrder = is_heart ? 0 : 2;
        if (is_heart) {
            this.heart_mesh = mesh;
        } else {
            this.body_mesh = mesh;
            const depth = new ShaderMaterial({
                vertexShader: BodyFigure.VERTEX_SHADER,
                fragmentShader: "void main() { gl_FragColor = vec4(0.0); }",
                transparent: true,
                colorWrite: false,
                depthWrite: true,
            });
            this.list_materials.push(depth);
            const prepass = new Mesh(mesh.geometry, depth);
            prepass.renderOrder = 1;
            prepass.raycast = () => undefined;
            mesh.add(prepass);
        }
        this.list_pickable = [this.body_mesh, this.heart_mesh].filter((candidate: Mesh | null): candidate is Mesh => candidate !== null);
        this.apply_theme();
    }

    private apply_theme(): void {
        const scheme = document.documentElement.getAttribute("data-rr-scheme") === "dark"
            || (document.documentElement.getAttribute("data-rr-scheme") === null && window.matchMedia("(prefers-color-scheme: dark)").matches)
            ? "dark"
            : "light";
        for (const material of this.list_materials) {
            const uniforms = material.uniforms;
            uniforms["u_ink"]?.value.set(BodyFigure.MAP_INK[scheme]);
            uniforms["u_warn"]?.value.set(BodyFigure.MAP_WARN[scheme]);
            if (uniforms["u_dark"] !== undefined) {
                uniforms["u_dark"].value = scheme === "dark" ? 1 : 0;
            }
        }
        this.ground_material.uniforms["u_ink"]?.value.set(BodyFigure.MAP_INK[scheme]);
        this.wake();
    }

    private resize(): void {
        if (this.renderer === null) {
            return;
        }
        const width = Math.max(1, this.element.clientWidth);
        const height = Math.max(1, this.element.clientHeight);
        this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, BodyFigure.MAX_PIXEL_RATIO));
        this.renderer.setSize(width, height, false);
        this.camera.aspect = width / height;
        const fit_fov = (2 * Math.atan(Math.tan((BodyFigure.CAMERA_FOV * Math.PI) / 360) / Math.min(1, this.camera.aspect * 2.2)) * 180) / Math.PI;
        this.camera.fov = Math.max(BodyFigure.CAMERA_FOV, fit_fov);
        this.camera.updateProjectionMatrix();
        this.wake();
    }

    private is_visible(): boolean {
        return !this.is_disposed && this.renderer !== null && this.is_in_view && visibility.is_shown() && document.visibilityState === "visible";
    }

    private is_turning(now: number): boolean {
        return !this.reduced_motion.matches && !this.is_dragging && this.hovered === null && now >= this.resume_at;
    }

    private is_easing(): boolean {
        const is_moving = (eased: EasedValue): boolean => Math.abs(eased.target - eased.value) > 0.002;
        if (is_moving(this.dim)) {
            return true;
        }
        for (const map_values of [this.map_level, this.map_warning, this.map_focus]) {
            for (const eased of map_values.values()) {
                if (is_moving(eased)) {
                    return true;
                }
            }
        }
        return false;
    }

    private wake(): void {
        if (this.frame_id === null && this.is_visible()) {
            this.last_tick = 0;
            this.frame_id = requestAnimationFrame((time: number) => this.frame(time, true));
        }
    }

    private frame(time: number, is_forced: boolean): void {
        this.frame_id = null;
        if (!this.is_visible() || this.renderer === null) {
            return;
        }
        if (!is_forced && time - this.last_frame < BodyFigure.MIN_FRAME_MS - 1) {
            this.frame_id = requestAnimationFrame((next: number) => this.frame(next, false));
            return;
        }
        const delta_ms = this.last_tick === 0 ? BodyFigure.MIN_FRAME_MS : Math.min(100, time - this.last_tick);
        this.last_tick = time;
        this.last_frame = time;
        const now = performance.now();
        if (this.is_turning(now)) {
            this.angle += (delta_ms / 1000) * ((2 * Math.PI) / BodyFigure.TURN_SECONDS);
        }
        this.turntable.rotation.y = this.angle;
        this.turntable.updateMatrixWorld();
        this.heart_centre.copy(this.heart_local).applyMatrix4(this.turntable.matrixWorld);
        if (this.has_pointer_move && !this.is_dragging) {
            this.has_pointer_move = false;
            this.pick();
        }
        this.ease(delta_ms);
        this.renderer.render(this.scene, this.camera);
        if (this.is_turning(now) || this.is_easing() || this.is_dragging || this.has_pointer_move || now < this.resume_at) {
            this.frame_id = requestAnimationFrame((next: number) => this.frame(next, false));
        }
    }

    private ease(delta_ms: number): void {
        const step = (eased: EasedValue, duration_ms: number): void => {
            eased.value += (eased.target - eased.value) * (1 - Math.exp(-delta_ms / duration_ms));
        };
        step(this.dim, BodyFigure.EASE_SCORE_MS);
        BodyFigure.LIST_CHANNELS.forEach((region: BodyRegion, index: number) => {
            const level = this.map_level.get(region);
            const warning = this.map_warning.get(region);
            const focus = this.map_focus.get(region);
            if (level === undefined || warning === undefined || focus === undefined) {
                return;
            }
            step(level, BodyFigure.EASE_SCORE_MS);
            step(warning, BodyFigure.EASE_SCORE_MS);
            step(focus, BodyFigure.EASE_FOCUS_MS);
            for (const material of this.list_materials) {
                const uniforms = material.uniforms;
                if (uniforms["u_level"] !== undefined) {
                    uniforms["u_level"].value[index] = level.value;
                    (uniforms["u_warning"]?.value as number[])[index] = warning.value;
                    (uniforms["u_focus"]?.value as number[])[index] = focus.value;
                }
                if (uniforms["u_dim"] !== undefined) {
                    uniforms["u_dim"].value = this.dim.value;
                }
            }
        });
    }

    private refocus(): void {
        for (const [region, focus] of this.map_focus) {
            focus.target = region === this.hovered ? 1 : region === this.selected ? 0.75 : 0;
        }
        this.dim.target = this.selected === null && this.hovered === null ? 0 : 1;
    }

    private press(event: PointerEvent): void {
        this.is_pressed = true;
        this.is_dragging = false;
        this.drag_start_x = event.clientX;
        this.drag_last_x = event.clientX;
        this.canvas.setPointerCapture(event.pointerId);
    }

    private move(event: PointerEvent): void {
        const bounds = this.canvas.getBoundingClientRect();
        this.pointer.set(((event.clientX - bounds.left) / bounds.width) * 2 - 1, -((event.clientY - bounds.top) / bounds.height) * 2 + 1);
        this.pointer_inside = true;
        if (this.is_pressed && Math.abs(event.clientX - this.drag_start_x) > BodyFigure.CLICK_SLOP_PX) {
            this.is_dragging = true;
            this.canvas.classList.add("is-dragging");
            this.set_hovered(null, event.clientX, event.clientY);
        }
        if (this.is_dragging) {
            this.angle += (event.clientX - this.drag_last_x) * BodyFigure.DRAG_RAD_PER_PX;
            this.drag_last_x = event.clientX;
        } else {
            this.has_pointer_move = true;
            this.last_client_x = event.clientX;
            this.last_client_y = event.clientY;
        }
        this.wake();
    }

    private release(event: PointerEvent): void {
        const was_dragging = this.is_dragging;
        this.is_pressed = false;
        this.is_dragging = false;
        this.canvas.classList.remove("is-dragging");
        if (this.canvas.hasPointerCapture(event.pointerId)) {
            this.canvas.releasePointerCapture(event.pointerId);
        }
        this.resume_at = performance.now() + BodyFigure.RESUME_MS;
        if (!was_dragging) {
            this.pick();
            this.events.on_select(this.hovered);
        }
        this.wake();
    }

    private cancel(): void {
        this.is_pressed = false;
        this.is_dragging = false;
        this.canvas.classList.remove("is-dragging");
        this.resume_at = performance.now() + BodyFigure.RESUME_MS;
        this.wake();
    }

    private leave(): void {
        this.pointer_inside = false;
        if (!this.is_dragging) {
            this.set_hovered(null, 0, 0);
            this.resume_at = performance.now() + BodyFigure.RESUME_MS;
        }
        this.wake();
    }

    private pick(): void {
        if (!this.pointer_inside || this.body_mesh === null) {
            this.set_hovered(null, this.last_client_x, this.last_client_y);
            return;
        }
        this.raycaster.setFromCamera(this.pointer, this.camera);
        const list_hits = this.raycaster.intersectObjects(this.list_pickable, false);
        const body_hit = list_hits.find((hit: Intersection) => hit.object === this.body_mesh);
        const heart_hit = list_hits.find((hit: Intersection) => hit.object === this.heart_mesh);
        let region: BodyRegion | null = body_hit === undefined ? null : BodyFigure.region_at(body_hit);
        if (heart_hit !== undefined && (region === null || region === "torso")) {
            region = "heart";
        }
        this.set_hovered(region, this.last_client_x, this.last_client_y);
    }

    private set_hovered(region: BodyRegion | null, client_x: number, client_y: number): void {
        const is_changed = region !== this.hovered;
        this.hovered = region;
        this.canvas.classList.toggle("is-pointing", region !== null);
        if (is_changed) {
            this.refocus();
            if (region === null) {
                this.resume_at = performance.now() + BodyFigure.RESUME_MS;
            }
        }
        this.events.on_hover(region, client_x, client_y);
    }

    /**
     * @param hit - where a ray met the body
     * @returns the region whose weights are strongest over the face hit
     */
    static region_at(hit: Intersection): BodyRegion | null {
        const face = hit.face;
        const geometry = (hit.object as Mesh).geometry as BufferGeometry;
        const weights_0 = geometry.getAttribute("_w0");
        const weights_1 = geometry.getAttribute("_w1");
        if (face === null || face === undefined || weights_0 === undefined || weights_1 === undefined) {
            return null;
        }
        const list_sums = new Array<number>(BodyFigure.LIST_CHANNELS.length).fill(0);
        for (const vertex of [face.a, face.b, face.c]) {
            list_sums[0] = (list_sums[0] ?? 0) + weights_0.getX(vertex);
            list_sums[1] = (list_sums[1] ?? 0) + weights_0.getY(vertex);
            list_sums[2] = (list_sums[2] ?? 0) + weights_0.getZ(vertex);
            list_sums[3] = (list_sums[3] ?? 0) + weights_0.getW(vertex);
            list_sums[4] = (list_sums[4] ?? 0) + weights_1.getX(vertex);
            list_sums[5] = (list_sums[5] ?? 0) + weights_1.getY(vertex);
        }
        let best = 0;
        list_sums.forEach((sum: number, index: number) => {
            if (sum > (list_sums[best] ?? 0)) {
                best = index;
            }
        });
        return BodyFigure.LIST_CHANNELS[best] ?? null;
    }
}
