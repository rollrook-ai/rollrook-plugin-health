import body_paths from "../data/body-paths.json";
import { Charts } from "./charts.js";
import { Dom } from "./dom.js";

/** One muscle of a figure: its name and its outline on the left and right side. */
export interface BodyMapPart {
    slug: string;
    path: { left?: string[]; right?: string[]; common?: string[] };
}

/**
 * The body seen from the front and the back, each muscle shaded: by how many
 * sets it got in a period, from violet to rose, or as the muscles an exercise
 * works, its target strongest. Hovering a muscle names it.
 * Body outlines: react-native-body-highlighter (MIT), see body-paths.LICENSE.txt.
 */
export class BodyMap {
    /** The two figures side by side, cropped to where the paths are. */
    static readonly VIEW_BOX = "40 120 1368 1270";

    static readonly LOW_COLOR = "#8b7cf6";

    static readonly HIGH_COLOR = "#ef6f8e";

    /** The faintest shade a trained muscle gets, so one set still shows. */
    static readonly MIN_SHARE = 0.28;

    /** Parts drawn as the body itself and never shaded. */
    static readonly SET_PLAIN = new Set(["head", "hair", "hands", "feet", "ankles", "knees"]);

    static readonly MAP_TITLES: Readonly<Record<string, string>> = {
        chest: "Chest",
        obliques: "Obliques",
        abs: "Abs",
        biceps: "Biceps",
        triceps: "Triceps",
        neck: "Neck",
        trapezius: "Traps",
        deltoids: "Shoulders",
        adductors: "Adductors",
        quadriceps: "Quads",
        tibialis: "Shins",
        calves: "Calves",
        forearm: "Forearms",
        "upper-back": "Upper back",
        "lower-back": "Lower back",
        gluteal: "Glutes",
        hamstring: "Hamstrings",
    };

    /** The map. */
    readonly element: HTMLElement;

    private readonly svg = Charts.svg("svg", { viewBox: BodyMap.VIEW_BOX, class: "body-map-svg", role: "img" });
    private readonly tooltip = Dom.element("div", "chart-tooltip body-tooltip");
    private readonly map_groups = new Map<string, SVGGElement[]>();
    private map_labels = new Map<string, string>();

    /**
     * @param class_name - extra classes for the holder
     */
    constructor(class_name = "") {
        this.element = Dom.element("div", `body-map ${class_name}`.trim());
        this.svg.setAttribute("aria-label", "Muscles");
        for (const side of ["front", "back"] as const) {
            const figure = Charts.svg("g", { class: `body-figure is-${side}` });
            figure.append(Charts.svg("path", { d: body_paths.outline[side], class: "body-outline" }));
            const list_parts: readonly BodyMapPart[] = body_paths[side];
            for (const part of list_parts) {
                const group = Charts.svg("g", { class: BodyMap.SET_PLAIN.has(part.slug) ? "body-part is-plain" : "body-part" });
                group.dataset["slug"] = part.slug;
                for (const d of [...(part.path.left ?? []), ...(part.path.right ?? []), ...(part.path.common ?? [])]) {
                    group.append(Charts.svg("path", { d }));
                }
                if (!BodyMap.SET_PLAIN.has(part.slug)) {
                    group.addEventListener("pointerenter", (event: PointerEvent) => this.hover(part.slug, event));
                    group.addEventListener("pointermove", (event: PointerEvent) => this.place(event));
                    group.addEventListener("pointerleave", () => this.hover(null, undefined));
                }
                const list_groups = this.map_groups.get(part.slug) ?? [];
                list_groups.push(group);
                this.map_groups.set(part.slug, list_groups);
                figure.append(group);
            }
            this.svg.append(figure);
        }
        this.element.append(this.svg, this.tooltip);
    }

    /**
     * Shade each muscle by its sets.
     *
     * @param map_sets - sets by muscle
     */
    heat(map_sets: ReadonlyMap<string, number>): void {
        const maximum = Math.max(0, ...map_sets.values());
        const map_labels = new Map<string, string>();
        for (const [slug, list_groups] of this.map_groups) {
            const sets = map_sets.get(slug) ?? 0;
            const share = maximum <= 0 || sets <= 0 ? 0 : BodyMap.MIN_SHARE + (1 - BodyMap.MIN_SHARE) * (sets / maximum);
            for (const group of list_groups) {
                BodyMap.paint(group, share === 0 ? null : BodyMap.mix(share), share);
            }
            const sets_text = Number.isInteger(sets) ? String(sets) : sets.toFixed(1);
            map_labels.set(slug, sets <= 0 ? "No sets" : `${sets_text} ${sets === 1 ? "set" : "sets"}`);
        }
        this.map_labels = map_labels;
    }

    /**
     * Shade the muscles an exercise works.
     *
     * @param list_primary - its target
     * @param list_secondary - the muscles that help
     */
    highlight(list_primary: readonly string[], list_secondary: readonly string[]): void {
        const map_labels = new Map<string, string>();
        for (const [slug, list_groups] of this.map_groups) {
            const is_primary = list_primary.includes(slug);
            const is_secondary = list_secondary.includes(slug);
            for (const group of list_groups) {
                BodyMap.paint(group, is_primary ? BodyMap.HIGH_COLOR : is_secondary ? BodyMap.LOW_COLOR : null, is_primary ? 1 : is_secondary ? 0.6 : 0);
            }
            map_labels.set(slug, is_primary ? "Target" : is_secondary ? "Helps" : "");
        }
        this.map_labels = map_labels;
    }

    private hover(slug: string | null, event: PointerEvent | undefined): void {
        for (const [candidate, list_groups] of this.map_groups) {
            for (const group of list_groups) {
                group.classList.toggle("is-hovered", candidate === slug);
            }
        }
        if (slug === null || event === undefined) {
            this.tooltip.classList.remove("is-shown");
            return;
        }
        const label = this.map_labels.get(slug) ?? "";
        this.tooltip.replaceChildren(Dom.element("div", "tooltip-title", BodyMap.MAP_TITLES[slug] ?? slug));
        if (label !== "") {
            this.tooltip.append(Dom.element("div", "tooltip-value", label));
        }
        this.tooltip.classList.add("is-shown");
        this.place(event);
    }

    private place(event: PointerEvent): void {
        const bounds = this.element.getBoundingClientRect();
        const width = this.tooltip.offsetWidth;
        const left = Math.min(Math.max(event.clientX - bounds.left - width / 2, 0), bounds.width - width);
        const top = Math.max(event.clientY - bounds.top - this.tooltip.offsetHeight - 12, 0);
        this.tooltip.style.transform = `translate(${left}px, ${top}px)`;
    }

    private static paint(group: SVGGElement, color: string | null, share: number): void {
        group.classList.toggle("is-shaded", color !== null);
        if (color === null) {
            group.style.removeProperty("--muscle-color");
            group.style.removeProperty("--muscle-share");
            return;
        }
        group.style.setProperty("--muscle-color", color);
        group.style.setProperty("--muscle-share", share.toFixed(3));
    }

    private static mix(share: number): string {
        const low = BodyMap.rgb(BodyMap.LOW_COLOR);
        const high = BodyMap.rgb(BodyMap.HIGH_COLOR);
        const channel = (index: number): string => Math.round((low[index] ?? 0) + ((high[index] ?? 0) - (low[index] ?? 0)) * share).toString(16).padStart(2, "0");
        return `#${channel(0)}${channel(1)}${channel(2)}`;
    }

    private static rgb(hex: string): number[] {
        return [1, 3, 5].map((start: number) => Number.parseInt(hex.slice(start, start + 2), 16));
    }
}
