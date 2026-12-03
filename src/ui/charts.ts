import { Dom } from "./dom.js";

/** One coloured part of a capsule bar: its size and the class that colours it. */
export interface BarSegment {
    value: number;
    class_name: string;
}

/** One capsule bar: its key, its axis label, its parts and its tooltip lines. */
export interface CapsuleBar {
    key: string;
    label: string;
    list_segments: BarSegment[];
    list_tip: string[];
    is_selected: boolean;
}

/** One night of the sleep timeline. */
export interface TimelineNight {
    /** YYYY-MM-DD, the day woken up. */
    date: string;
    label: string;
    /** Minutes from 18:00 the evening before to bed and to waking, or null when not known. */
    bed_offset: number | null;
    wake_offset: number | null;
    duration_text: string;
    is_on_goal: boolean;
    is_selected: boolean;
    tip: string;
}

/** A progress ring: a figure in the middle of a ring that fills toward a goal. */
export class ProgressRing {
    static readonly SIZE = 112;

    static readonly STROKE = 10;

    static readonly RADIUS = (ProgressRing.SIZE - ProgressRing.STROKE) / 2;

    static readonly CIRCUMFERENCE = 2 * Math.PI * ProgressRing.RADIUS;

    private static count = 0;

    /** The ring and its words. */
    readonly element: HTMLElement;

    private readonly arc: SVGCircleElement;
    private readonly figure = Dom.element("span", "ring-figure");
    private readonly unit = Dom.element("span", "ring-unit");
    private readonly title = Dom.element("span", "ring-title");
    private readonly detail = Dom.element("span", "ring-detail");

    /**
     * @param domain - the domain whose colours it fills with: workout, sleep or food
     */
    constructor(domain: string) {
        this.element = Dom.element("div", `ring-card domain-${domain}`);
        const holder = Dom.element("div", "ring");
        const svg = ProgressRing.svg("svg");
        svg.setAttribute("viewBox", `0 0 ${ProgressRing.SIZE} ${ProgressRing.SIZE}`);
        svg.setAttribute("class", "ring-svg");
        ProgressRing.count += 1;
        const gradient_id = `ring-${domain}-${ProgressRing.count}`;
        const defs = ProgressRing.svg("defs");
        const gradient = ProgressRing.svg("linearGradient");
        gradient.setAttribute("id", gradient_id);
        gradient.setAttribute("x1", "0");
        gradient.setAttribute("y1", "0");
        gradient.setAttribute("x2", "1");
        gradient.setAttribute("y2", "1");
        for (const [offset, class_name] of [["0", "ring-stop-from"], ["1", "ring-stop-to"]]) {
            const stop = ProgressRing.svg("stop");
            stop.setAttribute("offset", offset ?? "0");
            stop.setAttribute("class", class_name ?? "");
            gradient.append(stop);
        }
        defs.append(gradient);
        const track = this.circle("ring-track");
        this.arc = this.circle("ring-arc");
        this.arc.setAttribute("stroke", `url(#${gradient_id})`);
        this.arc.style.strokeDasharray = String(ProgressRing.CIRCUMFERENCE);
        this.arc.style.strokeDashoffset = String(ProgressRing.CIRCUMFERENCE);
        svg.append(defs, track, this.arc);
        const middle = Dom.element("div", "ring-middle");
        middle.append(this.figure, this.unit);
        holder.append(svg, middle);
        const words = Dom.element("div", "ring-words");
        words.append(this.title, this.detail);
        this.element.append(holder, words);
    }

    /**
     * Show a value, the ring filling or emptying to it.
     *
     * @param options - the share of the goal reached (0 to 1, more is full), the
     * figure and its unit, the ring's title and the line under it
     */
    show(options: { fraction: number; figure: string; unit: string; title: string; detail: string }): void {
        this.figure.textContent = options.figure;
        this.unit.textContent = options.unit;
        this.title.textContent = options.title;
        this.detail.textContent = options.detail;
        const fraction = Math.max(0, Math.min(1, options.fraction));
        const offset = String(ProgressRing.CIRCUMFERENCE * (1 - fraction));
        this.element.classList.toggle("is-full", fraction >= 1);
        if (Dom.is_reduced_motion()) {
            this.arc.style.strokeDashoffset = offset;
            return;
        }
        requestAnimationFrame(() => requestAnimationFrame(() => {
            this.arc.style.strokeDashoffset = offset;
        }));
    }

    private circle(class_name: string): SVGCircleElement {
        const circle = ProgressRing.svg("circle");
        const middle = String(ProgressRing.SIZE / 2);
        circle.setAttribute("cx", middle);
        circle.setAttribute("cy", middle);
        circle.setAttribute("r", String(ProgressRing.RADIUS));
        circle.setAttribute("class", class_name);
        return circle;
    }

    private static svg<K extends keyof SVGElementTagNameMap>(tag: K): SVGElementTagNameMap[K] {
        return document.createElementNS("http://www.w3.org/2000/svg", tag);
    }
}

/**
 * Rounded capsule bars, stacked where a bar has several parts, with a goal
 * drawn as a dashed line, a tooltip on hover, and bars that grow in when
 * the chart first shows.
 */
export class CapsuleBars {
    /** The share of the plot's height the tallest bar or the goal reaches. */
    static readonly HEADROOM = 0.88;

    /** How long after the bar before it each bar starts growing. */
    static readonly STAGGER_MS = 18;

    /** How close to the chart's edges the tooltip's middle may come. */
    static readonly TIP_MARGIN = 60;

    /** The chart. */
    readonly element: HTMLElement;

    private readonly plot = Dom.element("div", "bars-plot");
    private readonly axis = Dom.element("div", "bars-axis");
    private readonly goal = Dom.element("div", "bars-goal");
    private readonly goal_label = Dom.element("span", "bars-goal-label");
    private readonly tip = Dom.element("div", "chart-tip");
    private readonly on_select: (key: string) => void;
    private shown_key = "";

    /**
     * @param on_select - called with a bar's key when it is clicked
     */
    constructor(on_select: (key: string) => void) {
        this.on_select = on_select;
        this.element = Dom.element("div", "bars");
        this.goal.append(this.goal_label);
        this.element.append(this.plot, this.axis, this.tip);
    }

    /**
     * Draw the bars.
     *
     * @param list_bars - the bars, left to right
     * @param goal - the goal line's value and label, or null for none
     */
    show(list_bars: readonly CapsuleBar[], goal: { value: number; label: string } | null): void {
        const tallest = Math.max(
            goal?.value ?? 0,
            ...list_bars.map((bar: CapsuleBar) => bar.list_segments.reduce((sum: number, segment: BarSegment) => sum + segment.value, 0)),
        );
        const scale = tallest > 0 ? CapsuleBars.HEADROOM / tallest : 0;
        const key = list_bars.map((bar: CapsuleBar) => bar.key).join(",");
        const is_new = key !== this.shown_key;
        this.shown_key = key;
        this.element.style.setProperty("--bar-count", String(list_bars.length));
        this.plot.replaceChildren(...list_bars.map((bar: CapsuleBar, index: number) => this.bar(bar, scale, index, is_new)));
        this.axis.replaceChildren(...list_bars.map((bar: CapsuleBar) => Dom.element("span", bar.is_selected ? "bars-tick is-selected" : "bars-tick", bar.label)));
        if (goal === null || goal.value <= 0) {
            this.goal.remove();
        } else {
            this.goal.style.bottom = `${goal.value * scale * 100}%`;
            this.goal_label.textContent = goal.label;
            this.plot.append(this.goal);
        }
    }

    private bar(bar: CapsuleBar, scale: number, index: number, is_new: boolean): HTMLElement {
        const column = Dom.element("button", "bars-column");
        column.type = "button";
        column.classList.toggle("is-selected", bar.is_selected);
        column.setAttribute("aria-label", bar.list_tip.join(", "));
        const stack = Dom.element("span", "bars-stack");
        const total = bar.list_segments.reduce((sum: number, segment: BarSegment) => sum + segment.value, 0);
        stack.style.height = `${total * scale * 100}%`;
        if (is_new && !Dom.is_reduced_motion()) {
            stack.classList.add("is-growing");
            stack.style.animationDelay = `${index * CapsuleBars.STAGGER_MS}ms`;
        }
        for (const segment of bar.list_segments) {
            if (segment.value <= 0) {
                continue;
            }
            const part = Dom.element("span", `bars-part ${segment.class_name}`);
            part.style.flexGrow = String(segment.value);
            stack.append(part);
        }
        column.classList.toggle("is-empty", total <= 0);
        column.append(stack);
        column.addEventListener("click", () => this.on_select(bar.key));
        column.addEventListener("pointerenter", () => this.show_tip(column, bar.list_tip));
        column.addEventListener("pointerleave", () => this.tip.classList.remove("is-shown"));
        return column;
    }

    private show_tip(column: HTMLElement, list_tip: readonly string[]): void {
        if (list_tip.length === 0) {
            return;
        }
        const [first, ...list_rest] = list_tip;
        this.tip.replaceChildren(Dom.element("strong", "", first ?? ""), ...list_rest.map((line: string) => Dom.element("span", "", line)));
        const chart = this.element.getBoundingClientRect();
        const box = column.getBoundingClientRect();
        const centre = box.left + box.width / 2 - chart.left;
        this.tip.style.left = `${Math.max(CapsuleBars.TIP_MARGIN, Math.min(chart.width - CapsuleBars.TIP_MARGIN, centre))}px`;
        this.tip.classList.add("is-shown");
    }
}

/**
 * The sleep timeline: one row per night, a bar from bedtime to waking on
 * an axis from 20:00 to noon, the time asleep at the end of the row.
 */
export class SleepTimeline {
    /** Minutes after 18:00 the axis starts and ends: 20:00 and 12:00. */
    static readonly AXIS_START = 120;

    static readonly AXIS_END = 1080;

    /** How long after the row above each night's bar starts growing. */
    static readonly STAGGER_MS = 22;

    /** A timeline with more nights than this draws its rows thinner. */
    static readonly DENSE_NIGHTS = 10;

    static readonly LIST_TICKS: readonly { offset: number; label: string }[] = [
        { offset: 120, label: "20:00" },
        { offset: 360, label: "00:00" },
        { offset: 600, label: "04:00" },
        { offset: 840, label: "08:00" },
        { offset: 1080, label: "12:00" },
    ];

    /** The chart. */
    readonly element: HTMLElement;

    private readonly rows = Dom.element("div", "timeline-rows");
    private readonly on_select: (date: string) => void;
    private shown_key = "";

    /**
     * @param on_select - called with a night's day when its row is clicked
     */
    constructor(on_select: (date: string) => void) {
        this.on_select = on_select;
        this.element = Dom.element("div", "timeline");
        const axis = Dom.element("div", "timeline-axis");
        const ticks = Dom.element("div", "timeline-ticks");
        for (const tick of SleepTimeline.LIST_TICKS) {
            const label = Dom.element("span", "timeline-tick", tick.label);
            label.style.left = `${SleepTimeline.position(tick.offset) * 100}%`;
            ticks.append(label);
        }
        axis.append(Dom.element("span", "timeline-gutter"), ticks, Dom.element("span", "timeline-gutter is-end"));
        this.element.append(axis, this.rows);
    }

    /**
     * Draw the nights.
     *
     * @param list_nights - the nights, earliest first
     */
    show(list_nights: readonly TimelineNight[]): void {
        const key = list_nights.map((night: TimelineNight) => night.date).join(",");
        const is_new = key !== this.shown_key;
        this.shown_key = key;
        this.element.classList.toggle("is-dense", list_nights.length > SleepTimeline.DENSE_NIGHTS);
        this.rows.replaceChildren(...list_nights.map((night: TimelineNight, index: number) => this.row(night, index, is_new)));
    }

    private row(night: TimelineNight, index: number, is_new: boolean): HTMLElement {
        const row = Dom.element("button", "timeline-row");
        row.type = "button";
        row.title = night.tip;
        row.classList.toggle("is-selected", night.is_selected);
        const track = Dom.element("span", "timeline-track");
        for (const tick of SleepTimeline.LIST_TICKS) {
            const line = Dom.element("span", "timeline-grid");
            line.style.left = `${SleepTimeline.position(tick.offset) * 100}%`;
            track.append(line);
        }
        if (night.bed_offset !== null && night.wake_offset !== null) {
            const start = SleepTimeline.position(night.bed_offset);
            const end = SleepTimeline.position(night.wake_offset);
            const bar = Dom.element("span", night.is_on_goal ? "timeline-bar is-on-goal" : "timeline-bar");
            bar.style.left = `${start * 100}%`;
            bar.style.width = `${Math.max(0.01, end - start) * 100}%`;
            if (is_new && !Dom.is_reduced_motion()) {
                bar.classList.add("is-growing");
                bar.style.animationDelay = `${index * SleepTimeline.STAGGER_MS}ms`;
            }
            track.append(bar);
        }
        row.append(
            Dom.element("span", "timeline-label", night.label),
            track,
            Dom.element("span", "timeline-duration", night.duration_text),
        );
        row.addEventListener("click", () => this.on_select(night.date));
        return row;
    }

    private static position(offset: number): number {
        const span = SleepTimeline.AXIS_END - SleepTimeline.AXIS_START;
        return Math.max(0, Math.min(1, (offset - SleepTimeline.AXIS_START) / span));
    }
}
