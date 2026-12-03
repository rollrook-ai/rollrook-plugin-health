import "@rollrook-ai/sdk/theme.css";
import "./styles/workout.css";
import "./styles/charts.css";
import "./styles/dock.css";
import { events, theme, ui } from "@rollrook-ai/sdk";
import manifest from "../rollrook-plugin.json";
import { Weight } from "./weight.js";
import type { Template } from "./workout-model.js";
import type { StatsPoint } from "./workout-stats.js";
import { WorkoutStats } from "./workout-stats.js";
import { WorkoutTime } from "./workout-time.js";
import { BoardControls } from "./ui/board-controls.js";
import { LineChart } from "./ui/charts.js";
import { Dom } from "./ui/dom.js";
import { ExerciseDetail } from "./ui/exercise-detail.js";
import { Icons } from "./ui/icons.js";
import { MeasurementDialog } from "./ui/measurement-dialog.js";
import { OverviewView } from "./ui/overview-view.js";
import { SessionDetail } from "./ui/session-detail.js";
import { SessionList } from "./ui/session-list.js";
import { WorkoutBoard } from "./ui/workout-board.js";

if (import.meta.env.DEV) {
    const { MockHost } = await import("@rollrook-ai/sdk/mock");
    MockHost.install({ manifest });
}

/**
 * The dock's glance: the period's workouts and volume beside the one
 * before with its curve, the templates to start from, and the latest
 * workouts; one opens in a panel sliding over the list.
 */
class WorkoutDock {
    static readonly MINUTE_MS = 60_000;

    static readonly PAGE_VIEW_ID = "page";

    static readonly RECENT_LIMIT = 30;

    private readonly board = new WorkoutBoard();
    private readonly spark = new LineChart({ is_compact: true });

    async start(): Promise<void> {
        theme.follow();
        const board = this.board;
        board.unit = "week";
        const unit = BoardControls.unit(board);
        const weigh = Dom.icon_button(Icons.SCALE, "Log body measurements", "icon-button toolbar-icon-button");
        const add = Dom.icon_button(Icons.PLUS, "Log a workout", "icon-button toolbar-icon-button");
        const expand = Dom.icon_button(Icons.EXPAND, "Open the full page", "icon-button toolbar-icon-button");
        expand.addEventListener("click", () => {
            ui.open_view(WorkoutDock.PAGE_VIEW_ID).catch((err: unknown) => console.error(err));
        });
        weigh.addEventListener("click", () => MeasurementDialog.open(board));
        Dom.by_id("unit").replaceWith(unit.element);
        Dom.by_id("weigh").replaceWith(weigh);
        Dom.by_id("add").replaceWith(add);
        Dom.by_id("expand").replaceWith(expand);
        const list = new SessionList(board, Dom.by_id("recent"), { is_compact: true, limit: WorkoutDock.RECENT_LIMIT });
        const detail = new SessionDetail(board, Dom.by_id("detail"), () => board.select(null));
        const exercise = new ExerciseDetail(board, Dom.by_id("exercise"), {
            on_close: () => board.select(null),
            on_start: (exercise_id: string) => detail.open_draft(undefined, [exercise_id]),
        });
        add.addEventListener("click", () => detail.open_draft());
        const summary = this.summary(Dom.by_id("summary"));
        const starts_host = Dom.by_id("starts");
        let starts_key = "";
        board.listen(() => {
            unit.render();
            summary();
            const key = board.client.document.list_templates.map((template: Template) => `${template.id}:${template.name}:${template.color}`).join(",");
            if (key !== starts_key) {
                starts_key = key;
                this.starts(starts_host, (template: Template) => detail.open_draft(template));
            }
            list.render();
            detail.render();
            exercise.render();
            document.body.classList.toggle("has-detail", board.selection !== null || detail.is_drafting);
        });
        events.on("visibility", (change) => {
            if (change.is_shown) {
                board.changed();
            }
        });
        setInterval(() => board.changed(), WorkoutDock.MINUTE_MS);
        board.changed();
        await board.start();
    }

    private summary(host: HTMLElement): () => void {
        const board = this.board;
        const title = Dom.element("div", "dock-period");
        const value = Dom.element("div", "dock-volume");
        const chip_holder = Dom.element("span", "dock-change");
        const detail = Dom.element("div", "dock-detail");
        const value_row = Dom.element("div", "dock-value-row");
        value_row.append(value, chip_holder);
        const figures = Dom.element("div", "dock-figures");
        figures.append(title, value_row, detail);
        this.spark.element.classList.add("dock-spark");
        host.append(figures, this.spark.element);
        return () => {
            const stats = board.summary;
            const weight_unit = board.weight_unit;
            title.textContent = WorkoutDock.volume_title(WorkoutTime.title(stats.period, new Date()), stats.period.unit);
            value.textContent = Weight.volume(stats.volume, weight_unit);
            detail.textContent = `${stats.sessions} ${stats.sessions === 1 ? "workout" : "workouts"} · ${stats.work_sets} sets`;
            chip_holder.replaceChildren();
            const change = WorkoutStats.change(stats.volume, stats.previous_volume);
            if (change !== null && Number.isFinite(change) && Math.round(Math.abs(change) * 100) > 0) {
                const is_up = change > 0;
                const chip = Dom.element("span", `change-chip ${is_up ? "is-better" : "is-worse"}`);
                chip.append(Dom.icon(is_up ? Icons.TREND_UP : Icons.TREND_DOWN, "change-icon"), Dom.element("span", "", `${Math.round(Math.abs(change) * 100)}%`));
                chip.title = `${OverviewView.previous_name(stats)}: ${Weight.volume(stats.previous_volume, weight_unit)}`;
                chip_holder.append(chip);
            }
            const today = WorkoutTime.date_key(new Date());
            const index = board.is_current_period
                ? stats.list_points.findIndex((point: StatsPoint, position: number) => point.start <= today && (stats.list_points[position + 1]?.start ?? "9999") > today)
                : -1;
            this.spark.render({
                list_values: stats.list_points.map((point: StatsPoint) => point.cumulative),
                list_compare: stats.list_previous_cumulative.slice(0, stats.list_points.length),
                list_labels: [],
                list_ticks: [],
                last_index: index < 0 ? null : index,
                format_value: (amount: number) => Weight.volume(amount, weight_unit),
                format_axis: (amount: number) => Weight.compact(amount, weight_unit),
                value_label: "",
                compare_label: "",
                list_colors: OverviewView.VOLUME_COLORS,
            });
        };
    }

    private static volume_title(period_title: string, unit: string): string {
        if (period_title === "This week" || period_title === "Last week") {
            return `Volume ${period_title.toLowerCase()}`;
        }
        return unit === "week" ? `Volume ${period_title}` : `Volume in ${period_title}`;
    }

    private starts(host: HTMLElement, on_start: (template: Template) => void): void {
        const list_buttons = this.board.client.document.list_templates.map((template: Template) => {
            const button = Dom.element("button", "dock-start");
            button.type = "button";
            button.style.setProperty("--tag-color", template.color);
            button.append(Dom.icon(Icons.PLAY, "dock-start-icon"), Dom.element("span", "", template.name));
            button.title = `Start ${template.name}`;
            button.addEventListener("click", () => on_start(template));
            return button;
        });
        host.replaceChildren(...list_buttons);
    }
}

new WorkoutDock().start().catch((err: unknown) => console.error(err));
