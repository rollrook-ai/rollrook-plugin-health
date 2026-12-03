import { ExerciseLibrary } from "../exercise-library.js";
import { Weight } from "../weight.js";
import type { Measurement, Session, Template } from "../workout-model.js";
import { WorkoutModel } from "../workout-model.js";
import { WorkoutStats } from "../workout-stats.js";
import { WorkoutTime } from "../workout-time.js";
import { LineChart } from "./charts.js";
import { Dom } from "./dom.js";
import { Icons } from "./icons.js";
import { MeasurementDialog } from "./measurement-dialog.js";
import type { WorkoutBoard } from "./workout-board.js";

/**
 * The page's left column: this week as a card of daily bars with the streak
 * of weeks trained, the month as a calendar marking the days trained in the
 * color of what was trained, body weight with its curve, and the templates
 * to start a workout from.
 */
export class SideColumn {
    static readonly BODYWEIGHT_COLORS: [string, string] = ["#2fbf9b", "#5aa9f0"];

    static readonly BODYWEIGHT_DAYS = 90;

    static readonly CHANGE_DAYS = 30;

    static readonly LIST_WEEKDAYS = ["M", "T", "W", "T", "F", "S", "S"];

    private readonly board: WorkoutBoard;
    private readonly on_start: (template: Template) => void;
    private readonly week = Dom.element("section", "week-hero");
    private readonly calendar = Dom.element("section", "side-card calendar-card");
    private readonly weight = Dom.element("section", "side-card weight-card");
    private readonly starts = Dom.element("section", "side-starts");
    private readonly spark = new LineChart({ is_compact: true });
    private rendered_key = "";

    /**
     * @param board - the view's board
     * @param host - the column
     * @param on_start - what starting a workout from a template does
     */
    constructor(board: WorkoutBoard, host: HTMLElement, on_start: (template: Template) => void) {
        this.board = board;
        this.on_start = on_start;
        host.classList.add("side-column");
        const scroller = Dom.element("div", "side-scroller");
        scroller.append(this.week, this.calendar, this.weight, this.starts);
        host.append(scroller);
        this.spark.element.classList.add("weight-spark");
    }

    /** Draw the column. */
    render(): void {
        const document = this.board.client.document;
        const today = WorkoutTime.date_key(new Date());
        const key = `${document.revision}|${today}|${this.board.weight_unit}|${this.board.selection?.kind === "session" ? this.board.selection.id : ""}`;
        if (key === this.rendered_key) {
            return;
        }
        this.rendered_key = key;
        this.render_week(today);
        this.render_calendar(today);
        this.render_weight(today);
        this.render_starts();
    }

    private render_week(today: string): void {
        const document = this.board.client.document;
        const period = WorkoutTime.period("week", WorkoutTime.day_start(today));
        const list_days = WorkoutTime.days(period);
        const list_volumes = list_days.map((day: string) => document.list_sessions
            .filter((session: Session) => session.date === day)
            .reduce((sum: number, session: Session) => sum + WorkoutStats.session_volume(session), 0));
        const list_counts = list_days.map((day: string) => document.list_sessions.filter((session: Session) => session.date === day).length);
        const count = list_counts.reduce((sum: number, value: number) => sum + value, 0);
        const volume = list_volumes.reduce((sum: number, value: number) => sum + value, 0);
        const maximum = Math.max(...list_volumes, 1);
        const streak = WorkoutStats.week_streak(document, new Date());
        const top = Dom.element("div", "week-top");
        top.append(Dom.element("span", "week-label", "This week"));
        if (streak > 1) {
            const badge = Dom.element("span", "streak-badge");
            badge.append(Dom.icon(Icons.FLAME, "streak-icon"), Dom.element("span", "", `${streak} weeks`));
            badge.title = `${streak} weeks in a row with a workout`;
            top.append(badge);
        }
        const figures = Dom.element("div", "week-figures");
        figures.append(
            Dom.element("span", "week-count", String(count)),
            Dom.element("span", "week-unit", count === 1 ? "workout" : "workouts"),
        );
        const volume_line = Dom.element("div", "week-volume", Weight.volume(volume, this.board.weight_unit));
        const bars = Dom.element("div", "week-bars");
        list_days.forEach((day: string, index: number) => {
            const column = Dom.element("div", day === today ? "week-day is-today" : day > today ? "week-day is-future" : "week-day");
            const track = Dom.element("div", "week-track");
            const fill = Dom.element("div", list_counts[index] === 0 ? "week-fill is-empty" : "week-fill");
            const share = (list_volumes[index] ?? 0) / maximum;
            fill.style.setProperty("--fill", list_counts[index] === 0 ? "0" : String(Math.max(0.16, share)));
            fill.style.transitionDelay = Dom.is_reduced_motion() ? "0ms" : `${index * 45}ms`;
            track.append(fill);
            column.title = `${WorkoutTime.day_title(day, new Date())}: ${Weight.volume(list_volumes[index] ?? 0, this.board.weight_unit)}`;
            column.append(track, Dom.element("span", "week-letter", SideColumn.LIST_WEEKDAYS[index] ?? ""));
            bars.append(column);
        });
        this.week.replaceChildren(top, figures, volume_line, bars);
        requestAnimationFrame(() => requestAnimationFrame(() => this.week.classList.add("is-drawn")));
    }

    private render_calendar(today: string): void {
        const document = this.board.client.document;
        const month = WorkoutTime.period("month", WorkoutTime.day_start(today));
        const header = Dom.element("div", "card-header");
        header.append(Dom.element("h2", "card-title", month.start.toLocaleDateString("en-GB", { month: "long" })));
        const list_month = document.list_sessions.filter((session: Session) => WorkoutTime.contains(month, session.date));
        header.append(Dom.element("span", "side-card-value", `${list_month.length} ${list_month.length === 1 ? "workout" : "workouts"}`));
        const grid = Dom.element("div", "calendar-grid");
        for (const letter of SideColumn.LIST_WEEKDAYS) {
            grid.append(Dom.element("span", "calendar-weekday", letter));
        }
        const lead = (month.start.getDay() + 6) % 7;
        for (let index = 0; index < lead; index += 1) {
            grid.append(Dom.element("span", "calendar-blank"));
        }
        const selected = this.board.selection?.kind === "session" ? this.board.selection.id : "";
        for (const day of WorkoutTime.days(month)) {
            const list_day = list_month.filter((session: Session) => session.date === day);
            const first = list_day[0];
            const cell = Dom.element("button", "calendar-day", String(Number(day.slice(8))));
            cell.type = "button";
            cell.classList.toggle("is-today", day === today);
            cell.classList.toggle("is-future", day > today);
            if (first !== undefined) {
                const body_part = WorkoutModel.main_body_part(document, first);
                cell.classList.add("is-trained");
                cell.classList.toggle("is-selected", list_day.some((session: Session) => session.id === selected));
                cell.style.setProperty("--tag-color", body_part === undefined ? "#8b7cf6" : ExerciseLibrary.MAP_BODY_PART_COLORS[body_part]);
                cell.title = list_day.map((session: Session) => WorkoutModel.session_title(document, session)).join(", ");
                cell.addEventListener("click", () => this.board.select({ kind: "session", id: first.id }));
            } else {
                cell.tabIndex = -1;
            }
            grid.append(cell);
        }
        this.calendar.replaceChildren(header, grid);
    }

    private render_weight(today: string): void {
        const list_all = WorkoutStats.bodyweights(this.board.client.document);
        const unit = this.board.weight_unit;
        const header = Dom.element("div", "card-header");
        header.append(Dom.element("h2", "card-title", "Body weight"), Dom.element("span", "rr-grow"));
        const log = Dom.icon_button(Icons.PLUS, "Log body measurements", "icon-button small");
        log.addEventListener("click", () => MeasurementDialog.open(this.board));
        header.append(log);
        const latest = list_all.at(-1);
        if (latest === undefined || latest.weight_kg === null) {
            const empty = Dom.element("button", "weight-empty");
            empty.type = "button";
            empty.append(Dom.icon(Icons.SCALE, "weight-empty-icon"), Dom.element("span", "", "Log your weight"));
            empty.addEventListener("click", () => MeasurementDialog.open(this.board));
            this.weight.replaceChildren(header, empty);
            return;
        }
        const since = WorkoutTime.shift_key(today, -SideColumn.CHANGE_DAYS);
        const base = list_all.find((measurement: Measurement) => measurement.date >= since);
        const row = Dom.element("div", "weight-row");
        row.append(Dom.element("span", "weight-value", Weight.format(latest.weight_kg, unit)));
        if (base !== undefined && base !== latest && base.weight_kg !== null) {
            const change = Weight.from_kg(latest.weight_kg - base.weight_kg, unit);
            if (change !== 0) {
                const chip = Dom.element("span", "weight-change", `${change > 0 ? "+" : "−"}${Weight.number(Math.abs(change))}`);
                chip.title = `Since ${WorkoutTime.short(base.date)}`;
                row.append(chip);
            }
        }
        const start = WorkoutTime.shift_key(today, -SideColumn.BODYWEIGHT_DAYS);
        const list_recent = list_all.filter((measurement: Measurement) => measurement.date >= start);
        this.weight.replaceChildren(header, row, this.spark.element);
        this.spark.render({
            list_values: list_recent.map((measurement: Measurement) => measurement.weight_kg ?? 0),
            list_compare: [],
            list_labels: [],
            list_ticks: [],
            last_index: null,
            format_value: (value: number) => Weight.format(value, unit),
            format_axis: (value: number) => Weight.number(value),
            value_label: "",
            compare_label: "",
            list_colors: SideColumn.BODYWEIGHT_COLORS,
            is_fitted: true,
        });
    }

    private render_starts(): void {
        const document = this.board.client.document;
        const heading = Dom.element("div", "side-heading", "Start");
        const list = document.list_templates.map((template: Template) => {
            const button = Dom.element("button", "start-row");
            button.type = "button";
            button.style.setProperty("--tag-color", template.color);
            button.append(
                Dom.element("span", "start-dot"),
                Dom.element("span", "start-name", template.name),
                Dom.element("span", "start-count", `${template.list_items.length}`),
                Dom.icon(Icons.PLAY, "start-icon"),
            );
            button.title = `Start ${template.name}`;
            button.addEventListener("click", () => this.on_start(template));
            return button;
        });
        this.starts.replaceChildren(heading, ...list);
    }
}
