import type { BodyPart } from "../exercise-library.js";
import { ExerciseLibrary } from "../exercise-library.js";
import { Weight } from "../weight.js";
import type { Measurement } from "../workout-model.js";
import type { BodyPartShare, ExerciseShare, PeriodSummary, RecordEvent, StatsPoint } from "../workout-stats.js";
import { WorkoutStats } from "../workout-stats.js";
import { WorkoutTime } from "../workout-time.js";
import { BodyMap } from "./body-map.js";
import { BarList, DonutChart, LineChart } from "./charts.js";
import type { BarItem, LineChartData } from "./charts.js";
import { Dom } from "./dom.js";
import { Icons } from "./icons.js";
import { Segmented } from "./segmented.js";
import type { ChartMode, WorkoutBoard } from "./workout-board.js";

/**
 * The statistics of the period: workouts, volume, sets and records beside
 * the period before, volume piling up over the period (or body weight) as a
 * line, the muscles trained on a body map, sets by body part as a donut, the
 * exercises that carried the most volume, and the records set.
 */
export class OverviewView {
    static readonly VOLUME_COLORS: [string, string] = ["#8b7cf6", "#ef6f8e"];

    static readonly BODYWEIGHT_COLORS: [string, string] = ["#2fbf9b", "#5aa9f0"];

    static readonly LIST_BAR_COLORS = ["#8b7cf6", "#5aa9f0", "#2fbf9b", "#ef6f8e", "#e36bd0", "#4cc3e0"];

    static readonly TOP_EXERCISES = 6;

    static readonly RECORDS_SHOWN = 6;

    /** Body weight shows at least this many days, so a short period still has a line. */
    static readonly BODYWEIGHT_MIN_DAYS = 56;

    static readonly MAP_METRIC_TITLES: Readonly<Record<string, string>> = {
        weight: "Heaviest",
        e1rm: "Est. 1RM",
        set_volume: "Best set",
        reps: "Most reps",
    };

    private readonly board: WorkoutBoard;
    private readonly host: HTMLElement;
    private readonly tiles = Dom.element("div", "stat-tiles");
    private readonly line = new LineChart({ is_compact: false });
    private readonly chart_title = Dom.element("h2", "card-title");
    private readonly chart_legend = Dom.element("div", "chart-legend");
    private readonly mode_control: Segmented;
    private readonly body_map = new BodyMap("overview-body");
    private readonly donut = new DonutChart();
    private readonly legend = Dom.element("div", "donut-legend");
    private readonly bars = new BarList();
    private readonly records = Dom.element("div", "record-list");
    private rendered_key = "";

    /**
     * @param board - the view's board
     * @param host - the scrolling element it fills
     */
    constructor(board: WorkoutBoard, host: HTMLElement) {
        this.board = board;
        this.host = host;
        this.mode_control = new Segmented({
            label: "Chart",
            list_choices: [{ key: "volume", label: "Volume" }, { key: "bodyweight", label: "Body weight" }],
            class_name: "segmented",
            on_select: (key: string) => {
                this.board.chart_mode = key === "bodyweight" ? "bodyweight" : "volume";
                this.board.changed();
            },
        });
        const chart_card = Dom.element("section", "card chart-card");
        const chart_header = Dom.element("div", "card-header");
        chart_header.append(this.chart_title, this.chart_legend, Dom.element("span", "rr-grow"), this.mode_control.element);
        this.line.element.classList.add("main-chart");
        chart_card.append(chart_header, this.line.element);
        const body_card = OverviewView.card("Muscles", "body-card");
        body_card.append(this.body_map.element, OverviewView.heat_scale());
        const donut_card = OverviewView.card("Sets by body part", "donut-card");
        const donut_body = Dom.element("div", "donut-body");
        donut_body.append(this.donut.element, this.legend);
        donut_card.append(donut_body);
        this.donut.on_hover((key: string | null) => {
            for (const row of this.legend.querySelectorAll<HTMLElement>(".legend-row")) {
                row.classList.toggle("is-hovered", row.dataset["key"] === key);
                row.classList.toggle("is-dimmed", key !== null && row.dataset["key"] !== key);
            }
        });
        const top_card = OverviewView.card("Top exercises", "bars-card");
        top_card.append(this.bars.element);
        const records_card = OverviewView.card("Records", "records-card");
        records_card.append(this.records);
        const body_grid = Dom.element("div", "overview-grid is-body");
        body_grid.append(body_card, donut_card);
        const lift_grid = Dom.element("div", "overview-grid");
        lift_grid.append(top_card, records_card);
        const content = Dom.element("div", "overview");
        content.append(this.tiles, chart_card, body_grid, lift_grid);
        this.host.append(content);
    }

    /** Draw the statistics for what the board shows. */
    render(): void {
        const summary = this.board.summary;
        const key = `${this.board.client.document.revision}|${summary.period.start.getTime()}|${summary.period.unit}|${this.board.chart_mode}|${this.board.weight_unit}`;
        if (key === this.rendered_key) {
            return;
        }
        this.rendered_key = key;
        this.render_tiles(summary);
        this.render_chart(summary, this.board.chart_mode);
        this.body_map.heat(summary.map_muscle_sets);
        this.render_donut(summary);
        this.render_bars(summary);
        this.render_records(summary);
    }

    private render_tiles(summary: PeriodSummary): void {
        const unit = this.board.weight_unit;
        const previous_name = OverviewView.previous_name(summary);
        const list_tiles = [
            OverviewView.tile({
                label: "Workouts",
                value: String(summary.sessions),
                change: WorkoutStats.change(summary.sessions, summary.previous_sessions),
                tooltip: `${previous_name}: ${summary.previous_sessions}`,
                class_name: "is-primary",
                icon: Icons.CALENDAR,
            }),
            OverviewView.tile({
                label: "Volume",
                value: Weight.volume(summary.volume, unit),
                change: WorkoutStats.change(summary.volume, summary.previous_volume),
                tooltip: `${previous_name}: ${Weight.volume(summary.previous_volume, unit)}`,
                class_name: "",
                icon: Icons.LAYERS,
            }),
            OverviewView.tile({
                label: "Sets",
                value: String(summary.work_sets),
                change: WorkoutStats.change(summary.work_sets, summary.previous_work_sets),
                tooltip: `${previous_name}: ${summary.previous_work_sets}`,
                class_name: "",
                icon: Icons.DUMBBELL,
            }),
            OverviewView.tile({
                label: "Records",
                value: String(OverviewView.record_count(summary.list_records)),
                change: null,
                tooltip: "",
                class_name: summary.list_records.length > 0 ? "is-record" : "",
                icon: Icons.TROPHY,
            }),
        ];
        this.tiles.replaceChildren(...list_tiles);
    }

    private render_chart(summary: PeriodSummary, mode: ChartMode): void {
        this.mode_control.show(mode);
        const unit = this.board.weight_unit;
        const now = new Date();
        const period_name = WorkoutTime.title(summary.period, now);
        if (mode === "bodyweight") {
            this.chart_title.textContent = "Body weight";
            const list_measurements = this.bodyweights(summary);
            this.chart_legend.replaceChildren(OverviewView.legend_item(unit, OverviewView.BODYWEIGHT_COLORS, false));
            this.line.render({
                list_values: list_measurements.map((measurement: Measurement) => measurement.weight_kg ?? 0),
                list_compare: [],
                list_labels: list_measurements.map((measurement: Measurement) => WorkoutTime.day_start(measurement.date).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })),
                list_ticks: OverviewView.date_ticks(list_measurements.map((measurement: Measurement) => measurement.date)),
                last_index: null,
                format_value: (value: number) => Weight.format(value, unit),
                format_axis: (value: number) => Weight.number(Weight.from_kg(value, unit)),
                value_label: "Body weight",
                compare_label: "",
                list_colors: OverviewView.BODYWEIGHT_COLORS,
                is_fitted: true,
            });
            return;
        }
        const previous_name = OverviewView.previous_name(summary);
        this.chart_title.textContent = "Volume";
        this.chart_legend.replaceChildren(
            OverviewView.legend_item(period_name, OverviewView.VOLUME_COLORS, false),
            OverviewView.legend_item(previous_name, OverviewView.VOLUME_COLORS, true),
        );
        const today = WorkoutTime.date_key(now);
        let last_index: number | null = null;
        if (this.board.is_current_period) {
            const index = summary.list_points.findIndex((point: StatsPoint, position: number) => {
                const next = summary.list_points[position + 1];
                return point.start <= today && (next === undefined || next.start > today);
            });
            last_index = index < 0 ? null : index;
        }
        const data: LineChartData = {
            list_values: summary.list_points.map((point: StatsPoint) => point.cumulative),
            list_compare: summary.list_previous_cumulative.slice(0, summary.list_points.length),
            list_labels: summary.list_points.map((point: StatsPoint) => OverviewView.point_label(point, summary)),
            list_ticks: OverviewView.ticks(summary),
            last_index,
            format_value: (value: number) => Weight.volume(value, unit),
            format_axis: (value: number) => Weight.compact(value, unit),
            value_label: period_name,
            compare_label: previous_name,
            list_colors: OverviewView.VOLUME_COLORS,
        };
        this.line.render(data);
    }

    private render_donut(summary: PeriodSummary): void {
        const list_shares = summary.list_body_parts;
        const total = list_shares.reduce((sum: number, share: BodyPartShare) => sum + share.sets, 0);
        this.donut.render(
            list_shares.map((share: BodyPartShare) => ({
                key: share.body_part,
                label: ExerciseLibrary.MAP_BODY_PART_TITLES[share.body_part],
                value: share.sets,
                color: ExerciseLibrary.MAP_BODY_PART_COLORS[share.body_part],
            })),
            String(total),
            total === 1 ? "Set" : "Sets",
            (value: number) => `${value} ${value === 1 ? "set" : "sets"}`,
        );
        this.legend.replaceChildren(...list_shares.map((share: BodyPartShare) => {
            const row = Dom.element("button", "legend-row");
            row.type = "button";
            row.dataset["key"] = share.body_part;
            const dot = Dom.element("span", "legend-dot");
            dot.style.background = ExerciseLibrary.MAP_BODY_PART_COLORS[share.body_part];
            row.append(
                dot,
                Dom.element("span", "legend-name", ExerciseLibrary.MAP_BODY_PART_TITLES[share.body_part]),
                Dom.element("span", "legend-share", `${total <= 0 ? 0 : Math.round((share.sets / total) * 100)}%`),
                Dom.element("span", "legend-value", String(share.sets)),
            );
            row.addEventListener("pointerenter", () => this.donut.highlight(share.body_part));
            row.addEventListener("pointerleave", () => this.donut.highlight(null));
            row.addEventListener("click", () => this.show_body_part(share.body_part));
            return row;
        }));
        if (list_shares.length === 0) {
            this.legend.append(Dom.element("div", "legend-empty", "No sets"));
        }
    }

    private render_bars(summary: PeriodSummary): void {
        const document = this.board.client.document;
        const unit = this.board.weight_unit;
        const list_items: BarItem[] = summary.list_exercises.slice(0, OverviewView.TOP_EXERCISES).map((share: ExerciseShare, index: number) => {
            const exercise = ExerciseLibrary.find(document.list_exercises, share.exercise_id);
            return {
                key: share.exercise_id,
                label: exercise === undefined ? share.exercise_id : ExerciseLibrary.title(exercise),
                value: share.volume,
                color: OverviewView.LIST_BAR_COLORS[index % OverviewView.LIST_BAR_COLORS.length] ?? "#8b7cf6",
            };
        });
        this.bars.render(list_items, (value: number) => Weight.volume(value, unit), (key: string) => this.board.select({ kind: "exercise", id: key }));
        if (list_items.length === 0) {
            this.bars.element.replaceChildren(Dom.element("div", "legend-empty", "No volume"));
        }
    }

    private render_records(summary: PeriodSummary): void {
        const document = this.board.client.document;
        const unit = this.board.weight_unit;
        const map_best = new Map<string, RecordEvent>();
        for (const event of summary.list_records) {
            const key = `${event.exercise_id}|${event.session_id}`;
            const kept = map_best.get(key);
            if (kept === undefined || OverviewView.metric_rank(event) < OverviewView.metric_rank(kept)) {
                map_best.set(key, event);
            }
        }
        const list_events = [...map_best.values()].sort((first: RecordEvent, second: RecordEvent) => second.date.localeCompare(first.date)).slice(0, OverviewView.RECORDS_SHOWN);
        this.records.replaceChildren(...list_events.map((event: RecordEvent, index: number) => {
            const exercise = ExerciseLibrary.find(document.list_exercises, event.exercise_id);
            const row = Dom.element("button", "record-row");
            row.type = "button";
            row.style.animationDelay = Dom.is_reduced_motion() ? "0ms" : `${index * 40}ms`;
            const value = event.metric === "reps" ? `${event.value} reps` : Weight.format(event.value, unit);
            const previous = event.previous === null ? "" : event.metric === "reps" ? `${event.previous}` : Weight.format(event.previous, unit);
            const body = Dom.element("span", "record-body");
            body.append(
                Dom.element("span", "record-name", exercise === undefined ? event.exercise_id : ExerciseLibrary.title(exercise)),
                Dom.element("span", "record-meta", `${OverviewView.MAP_METRIC_TITLES[event.metric] ?? event.metric} · ${WorkoutTime.short(event.date)}`),
            );
            const figures = Dom.element("span", "record-figures");
            figures.append(Dom.element("span", "record-value", value));
            if (previous !== "") {
                figures.append(Dom.element("span", "record-previous", previous));
            }
            row.append(Dom.icon(Icons.TROPHY, "record-icon"), body, figures);
            row.addEventListener("click", () => this.board.select({ kind: "session", id: event.session_id }));
            return row;
        }));
        if (list_events.length === 0) {
            this.records.append(Dom.element("div", "legend-empty", "No records"));
        }
    }

    private show_body_part(body_part: BodyPart): void {
        this.board.body_part = body_part;
        this.board.search_text = "";
        this.board.select_tab("exercises");
    }

    private bodyweights(summary: PeriodSummary): Measurement[] {
        const list_all = WorkoutStats.bodyweights(this.board.client.document);
        const end = WorkoutTime.date_key(summary.period.end);
        const period_start = WorkoutTime.date_key(summary.period.start);
        const earliest = WorkoutTime.shift_key(end, -OverviewView.BODYWEIGHT_MIN_DAYS);
        const start = period_start < earliest ? period_start : earliest;
        return list_all.filter((measurement: Measurement) => measurement.date >= start && measurement.date < end);
    }

    /**
     * @param list_records - records set
     * @returns how many exercises set one, counting each workout's exercise once
     */
    static record_count(list_records: readonly RecordEvent[]): number {
        return new Set(list_records.map((event: RecordEvent) => `${event.session_id}|${event.exercise_id}`)).size;
    }

    private static metric_rank(event: RecordEvent): number {
        return ["weight", "e1rm", "reps", "set_volume"].indexOf(event.metric);
    }

    private static card(title: string, class_name: string): HTMLElement {
        const card = Dom.element("section", `card ${class_name}`);
        const header = Dom.element("div", "card-header");
        header.append(Dom.element("h2", "card-title", title));
        card.append(header);
        return card;
    }

    private static heat_scale(): HTMLElement {
        const scale = Dom.element("div", "heat-scale");
        scale.append(Dom.element("span", "", "Fewer sets"), Dom.element("span", "heat-bar"), Dom.element("span", "", "More"));
        return scale;
    }

    private static tile(options: {
        label: string;
        value: string;
        change: number | null;
        tooltip: string;
        class_name: string;
        icon: string;
    }): HTMLElement {
        const tile = Dom.element("div", `stat-tile ${options.class_name}`.trim());
        const top = Dom.element("div", "stat-top");
        top.append(Dom.element("div", "stat-label", options.label), Dom.icon(options.icon, "stat-icon"));
        tile.append(top);
        const row = Dom.element("div", "stat-value-row");
        row.append(Dom.element("div", "stat-value", options.value));
        const change = options.change;
        const percent = change === null ? 0 : Math.round(Math.abs(change) * 100);
        if (change !== null && Number.isFinite(change) && percent > 0) {
            const is_up = change > 0;
            const chip = Dom.element("span", `change-chip ${is_up ? "is-better" : "is-worse"}`);
            chip.append(Dom.icon(is_up ? Icons.TREND_UP : Icons.TREND_DOWN, "change-icon"), Dom.element("span", "", `${percent}%`));
            chip.title = options.tooltip;
            row.append(chip);
        }
        tile.append(row);
        return tile;
    }

    private static legend_item(label: string, list_colors: [string, string], is_compare: boolean): HTMLElement {
        const item = Dom.element("span", "legend-item");
        const swatch = Dom.element("span", is_compare ? "legend-line is-compare" : "legend-line");
        if (!is_compare) {
            swatch.style.background = `linear-gradient(90deg, ${list_colors[0]}, ${list_colors[1]})`;
        }
        item.append(swatch, Dom.element("span", "", label));
        return item;
    }

    /**
     * @param summary - a period's statistics
     * @returns what the period before is called
     */
    static previous_name(summary: PeriodSummary): string {
        if (summary.period.unit === "week") {
            return "Week before";
        }
        if (summary.period.unit === "month") {
            return summary.previous.start.toLocaleDateString("en-GB", { month: "long" });
        }
        return String(summary.previous.start.getFullYear());
    }

    private static point_label(point: StatsPoint, summary: PeriodSummary): string {
        const date = WorkoutTime.day_start(point.start);
        if (summary.period.unit === "year") {
            return `Week of ${date.toLocaleDateString("en-GB", { day: "numeric", month: "short" })}`;
        }
        return date.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
    }

    private static ticks(summary: PeriodSummary): { index: number; label: string }[] {
        const list_points = summary.list_points;
        if (summary.period.unit === "week") {
            return list_points.map((point: StatsPoint, index: number) => ({ index, label: WorkoutTime.day_start(point.start).toLocaleDateString("en-GB", { weekday: "short" }) }));
        }
        if (summary.period.unit === "year") {
            const list_ticks: { index: number; label: string }[] = [];
            let shown_month = -1;
            list_points.forEach((point: StatsPoint, index: number) => {
                const month = WorkoutTime.day_start(point.start).getMonth();
                if (month !== shown_month && month % 2 === 0) {
                    list_ticks.push({ index, label: WorkoutTime.day_start(point.start).toLocaleDateString("en-GB", { month: "short" }) });
                }
                shown_month = month;
            });
            return list_ticks;
        }
        return OverviewView.date_ticks(list_points.map((point: StatsPoint) => point.start));
    }

    private static date_ticks(list_dates: readonly string[]): { index: number; label: string }[] {
        const count = list_dates.length;
        if (count === 0) {
            return [];
        }
        const step = Math.max(1, Math.round((count - 1) / 4));
        const list_ticks: { index: number; label: string }[] = [];
        for (let index = 0; index < count; index += step) {
            list_ticks.push({ index, label: WorkoutTime.short(list_dates[index] ?? "") });
        }
        const last = list_ticks[list_ticks.length - 1];
        if (last !== undefined && count - 1 - last.index >= step / 2) {
            list_ticks.push({ index: count - 1, label: WorkoutTime.short(list_dates[count - 1] ?? "") });
        }
        return list_ticks;
    }
}
