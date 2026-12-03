import { HealthModel } from "../health-model.js";
import { HealthTime } from "../health-time.js";
import type { SleepEntry } from "../sleep-model.js";
import { SleepModel } from "../sleep-model.js";
import type { SleepPoint } from "../sleep-stats.js";
import { SleepStats } from "../sleep-stats.js";
import type { BoardControl } from "./board-controls.js";
import { BoardControls } from "./board-controls.js";
import type { TimelineNight } from "./charts.js";
import { ProgressRing, SleepTimeline } from "./charts.js";
import { Dom } from "./dom.js";
import { Fields } from "./fields.js";
import type { HealthBoard } from "./health-board.js";
import { Icons } from "./icons.js";
import { OverviewView } from "./overview-view.js";
import { Sheet } from "./sheet.js";

/**
 * The Sleep page: the chosen night against the goal and the period's
 * average, regularity and nights on goal; the nights as a timeline from
 * bed to waking; and the chosen night's log: bed and wake times, time
 * asleep, quality and a note.
 */
export class SleepView {
    static readonly DEFAULT_BED = "23:00";

    static readonly DEFAULT_WAKE = "07:00";

    static readonly LIST_QUALITIES = [1, 2, 3, 4, 5];

    static readonly MAP_QUALITY_TITLES: Readonly<Record<number, string>> = {
        1: "Poor",
        2: "Restless",
        3: "Fair",
        4: "Good",
        5: "Great",
    };

    private readonly board: HealthBoard;
    private readonly ring = new ProgressRing("sleep");
    private readonly average = Dom.element("div", "headline");
    private readonly regularity = Dom.element("div", "headline");
    private readonly on_goal = Dom.element("div", "headline");
    private readonly timeline: SleepTimeline;
    private readonly day: BoardControl;
    private readonly form = Dom.element("form", "night-form");
    private form_key = "";

    /**
     * @param board - the page's board
     * @param host - the element it draws in
     */
    constructor(board: HealthBoard, host: HTMLElement) {
        this.board = board;
        this.timeline = new SleepTimeline((date: string) => board.select_day(date));
        this.day = BoardControls.day(board);
        const figures = Dom.element("div", "figure-row");
        figures.append(
            this.ring.element,
            OverviewView.figure_card("sleep", "Average", this.average),
            OverviewView.figure_card("sleep", "Bedtime", this.regularity),
            OverviewView.figure_card("sleep", "On goal", this.on_goal),
        );
        const chart_card = Dom.element("section", "card chart-card domain-sleep is-wide");
        const chart_header = Dom.element("div", "card-header");
        const title = Dom.element("span", "card-title");
        title.append(Dom.icon(Icons.MOON, "domain-badge"), Dom.element("span", "", "Nights"));
        chart_header.append(title);
        chart_card.append(chart_header, this.timeline.element);
        const log_card = Dom.element("section", "card log-card domain-sleep");
        const log_header = Dom.element("div", "card-header");
        log_header.append(this.day.element);
        log_card.append(log_header, this.form);
        const grid = Dom.element("div", "split-grid");
        grid.append(chart_card, log_card);
        const page = Dom.element("div", "page-stack");
        page.append(figures, grid);
        host.append(page);
    }

    /** Draw the page from the board. */
    render(): void {
        const board = this.board;
        const goal_min = board.goals.sleep_min;
        const summary = board.sleep_summary;
        const night = HealthModel.sleep_on(board.document, board.day);
        this.ring.show({
            fraction: night === undefined ? 0 : night.duration_min / goal_min,
            figure: night === undefined ? "–" : HealthTime.duration_text(night.duration_min),
            unit: "",
            title: board.day === board.today ? "Last night" : `Night to ${HealthTime.short(board.day)}`,
            detail: `Goal ${HealthTime.duration_text(goal_min)}`,
        });
        OverviewView.headline(this.average, {
            figure: summary.avg_duration_min === null ? "–" : HealthTime.duration_text(summary.avg_duration_min),
            unit: "",
            caption: summary.previous_avg_duration_min === null ? `${summary.nights} nights` : `${HealthTime.duration_text(summary.previous_avg_duration_min)} the period before`,
        });
        OverviewView.headline(this.regularity, {
            figure: summary.avg_bed ?? "–",
            unit: "",
            caption: summary.bed_spread_min === null ? "No bedtimes" : `± ${summary.bed_spread_min} min · up at ${summary.avg_wake ?? "–"}`,
        });
        OverviewView.headline(this.on_goal, {
            figure: String(summary.nights_on_goal),
            unit: `of ${summary.nights}`,
            caption: `Goal ${HealthTime.duration_text(goal_min)}`,
        });
        this.timeline.show(this.nights(summary.list_points));
        this.day.render();
        const key = `${board.day}|${night?.updated_at ?? ""}|${night?.id ?? ""}`;
        if (key !== this.form_key) {
            this.form_key = key;
            this.render_form(night);
        }
    }

    private nights(list_points: readonly SleepPoint[]): TimelineNight[] {
        const board = this.board;
        const goal_min = board.goals.sleep_min;
        return list_points
            .filter((point: SleepPoint) => point.start <= board.today)
            .map((point: SleepPoint) => {
                const date = HealthTime.day_start(point.start);
                const label = board.unit === "week"
                    ? date.toLocaleDateString("en-GB", { weekday: "short", day: "numeric" })
                    : String(date.getDate());
                return {
                    date: point.start,
                    label,
                    bed_offset: point.bed_offset,
                    wake_offset: point.wake_offset,
                    duration_text: point.duration_min === null ? "" : HealthTime.duration_text(point.duration_min),
                    is_on_goal: point.duration_min !== null && point.duration_min >= goal_min,
                    is_selected: point.start === board.day,
                    tip: point.duration_min === null
                        ? HealthTime.day_title(point.start, new Date())
                        : `${point.bed_offset === null ? "" : SleepStats.offset_clock(point.bed_offset)} – ${point.wake_offset === null ? "" : SleepStats.offset_clock(point.wake_offset)} · ${HealthTime.duration_text(point.duration_min)} asleep`,
                };
            });
    }

    private render_form(night: SleepEntry | undefined): void {
        const board = this.board;
        const bed = Fields.input(night?.bed_at?.slice(11, 16) ?? SleepView.DEFAULT_BED, "", "time");
        const wake = Fields.input(night?.wake_at?.slice(11, 16) ?? SleepView.DEFAULT_WAKE, "", "time");
        const window = (): number | null => {
            if (bed.value === "" || wake.value === "") {
                return null;
            }
            return SleepModel.window_min(SleepModel.night(board.day, bed.value, wake.value));
        };
        const asleep_minutes = night?.duration_min ?? window() ?? 0;
        const hours = Fields.number(Math.floor(asleep_minutes / HealthTime.MINUTES_PER_HOUR), "1");
        const minutes = Fields.number(asleep_minutes % HealthTime.MINUTES_PER_HOUR, "5");
        hours.min = "0";
        minutes.min = "0";
        minutes.max = "59";
        let is_asleep_edited = night !== undefined;
        for (const field of [hours, minutes]) {
            field.addEventListener("input", () => {
                is_asleep_edited = true;
            });
        }
        for (const field of [bed, wake]) {
            field.addEventListener("input", () => {
                const in_bed = window();
                if (!is_asleep_edited && in_bed !== null) {
                    hours.value = String(Math.floor(in_bed / HealthTime.MINUTES_PER_HOUR));
                    minutes.value = String(in_bed % HealthTime.MINUTES_PER_HOUR);
                }
            });
        }
        const asleep = Dom.element("div", "duration-field");
        asleep.append(hours, Dom.element("span", "field-unit", "h"), minutes, Dom.element("span", "field-unit", "m"));
        let quality = night?.quality ?? null;
        const stars = Dom.element("div", "quality-row");
        const render_quality = (): void => {
            stars.replaceChildren(...SleepView.LIST_QUALITIES.map((value: number) => {
                const dot = Dom.element("button", "quality-dot", String(value));
                dot.type = "button";
                dot.title = SleepView.MAP_QUALITY_TITLES[value] ?? "";
                dot.classList.toggle("is-selected", quality === value);
                dot.setAttribute("aria-pressed", String(quality === value));
                dot.addEventListener("click", () => {
                    quality = quality === value ? null : value;
                    render_quality();
                });
                return dot;
            }));
        };
        render_quality();
        const note = Dom.element("textarea", "form-input note-input");
        note.rows = 2;
        note.placeholder = "Note";
        note.value = night?.note ?? "";
        const times = Dom.element("div", "form-pair");
        times.append(Fields.row("Bedtime", bed), Fields.row("Woke up", wake));
        const buttons = Dom.element("div", "form-buttons");
        if (night !== undefined) {
            const remove = Dom.element("button", "rr-plain is-destructive", "Delete");
            remove.type = "button";
            remove.addEventListener("click", () => {
                this.delete(night).catch((err: unknown) => console.error(err));
            });
            buttons.append(remove);
        }
        buttons.append(Dom.element("span", "rr-grow"));
        const save = Dom.element("button", "rr-primary", night === undefined ? "Log night" : "Save");
        save.type = "submit";
        buttons.append(save);
        this.form.replaceChildren(times, Fields.row("Asleep", asleep), Fields.row("Quality", stars), note, buttons);
        this.form.onsubmit = (event: SubmitEvent) => {
            event.preventDefault();
            if (bed.value === "" || wake.value === "") {
                Fields.shake(bed.value === "" ? bed : wake);
                return;
            }
            const duration = (Fields.read_number(hours) ?? 0) * HealthTime.MINUTES_PER_HOUR + (Fields.read_number(minutes) ?? 0);
            if (duration <= 0) {
                Fields.shake(hours);
                return;
            }
            const times_at = SleepModel.night(board.day, bed.value, wake.value);
            if (night !== undefined) {
                board.send({
                    kind: "update_sleep",
                    id: night.id,
                    changes: { ...times_at, date: board.day, duration_min: duration, quality, note: note.value },
                });
                return;
            }
            const stamp = new Date().toISOString();
            board.send({
                kind: "add_sleep",
                entry: {
                    id: HealthModel.new_id("sleep"),
                    date: board.day,
                    ...times_at,
                    duration_min: duration,
                    quality,
                    note: note.value,
                    source: "manual",
                    created_at: stamp,
                    updated_at: stamp,
                },
            });
        };
    }

    private async delete(night: SleepEntry): Promise<void> {
        const is_confirmed = await Sheet.confirm({
            title: "Delete this night?",
            message: `${HealthTime.day_title(night.date, new Date())}, ${HealthTime.duration_text(night.duration_min)} asleep.`,
            confirm_label: "Delete",
            is_destructive: true,
        });
        if (is_confirmed) {
            this.board.send({ kind: "delete_sleep", id: night.id, trash_id: HealthModel.new_id("trash") });
        }
    }
}
