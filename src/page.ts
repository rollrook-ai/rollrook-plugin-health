import "@rollrook-ai/sdk/theme.css";
import "./styles/workout.css";
import "./styles/charts.css";
import "./styles/page.css";
import { events, theme } from "@rollrook-ai/sdk";
import manifest from "../rollrook-plugin.json";
import type { Template } from "./workout-model.js";
import { BoardControls } from "./ui/board-controls.js";
import type { BoardControl } from "./ui/board-controls.js";
import { Dom } from "./ui/dom.js";
import { ExerciseDetail } from "./ui/exercise-detail.js";
import { ExerciseGrid } from "./ui/exercise-grid.js";
import { Icons } from "./ui/icons.js";
import { OverviewView } from "./ui/overview-view.js";
import { Segmented } from "./ui/segmented.js";
import { SessionDetail } from "./ui/session-detail.js";
import { SessionList } from "./ui/session-list.js";
import { SideColumn } from "./ui/side-column.js";
import { TemplateView } from "./ui/template-view.js";
import type { BoardTab } from "./ui/workout-board.js";
import { WorkoutBoard } from "./ui/workout-board.js";

if (import.meta.env.DEV) {
    const { MockHost } = await import("@rollrook-ai/sdk/mock");
    MockHost.install({ manifest });
}

/**
 * The full page in RollRook's content area: this week and the month in a
 * column, the period's statistics, the workouts, the exercise library or
 * the templates, and the open workout or exercise in a panel at the right.
 */
class WorkoutPage {
    static readonly MINUTE_MS = 60_000;

    static readonly LIST_TABS: readonly { key: BoardTab; label: string }[] = [
        { key: "overview", label: "Overview" },
        { key: "sessions", label: "Workouts" },
        { key: "exercises", label: "Exercises" },
        { key: "templates", label: "Templates" },
    ];

    private readonly board = new WorkoutBoard();

    async start(): Promise<void> {
        theme.follow();
        const board = this.board;
        const map_hosts = new Map<BoardTab, HTMLElement>(WorkoutPage.LIST_TABS.map((tab) => [tab.key, Dom.by_id(tab.key)]));
        const detail = new SessionDetail(board, Dom.by_id("detail"), () => board.select(null));
        const start = (template: Template): void => detail.open_draft(template);
        const side = new SideColumn(board, Dom.by_id("side"), start);
        const overview = new OverviewView(board, Dom.by_id("overview"));
        const sessions = new SessionList(board, Dom.by_id("sessions"), { is_compact: false });
        const filters = Dom.by_id("filters");
        const grid = new ExerciseGrid(board, Dom.by_id("exercises"), filters);
        const templates = new TemplateView(board, Dom.by_id("templates"), start);
        const exercise = new ExerciseDetail(board, Dom.by_id("exercise"), {
            on_close: () => board.select(null),
            on_start: (exercise_id: string) => detail.open_draft(undefined, [exercise_id]),
        });
        const tabs = new Segmented({
            label: "Show",
            list_choices: WorkoutPage.LIST_TABS,
            class_name: "segmented tab-control",
            on_select: (key: string) => board.select_tab(WorkoutPage.LIST_TABS.find((tab) => tab.key === key)?.key ?? "overview"),
        });
        const list_controls: BoardControl[] = [BoardControls.period(board), BoardControls.unit(board)];
        const add = Dom.element("button", "rr-primary add-button");
        add.type = "button";
        add.append(Dom.icon(Icons.PLUS, "toolbar-icon"), Dom.element("span", "", "Workout"));
        add.title = "Log a workout";
        add.addEventListener("click", () => detail.open_draft());
        Dom.by_id("tabs").replaceWith(tabs.element);
        const [period, unit] = list_controls;
        if (period !== undefined && unit !== undefined) {
            Dom.by_id("period").replaceWith(period.element);
            Dom.by_id("unit").replaceWith(unit.element);
        }
        Dom.by_id("add").replaceWith(add);
        board.listen(() => {
            tabs.show(board.tab);
            for (const [key, host] of map_hosts) {
                host.hidden = key !== board.tab;
            }
            filters.hidden = board.tab !== "exercises";
            const has_period = board.tab === "overview";
            for (const control of list_controls) {
                control.element.hidden = !has_period;
                control.render();
            }
            side.render();
            if (board.tab === "overview") {
                overview.render();
            } else if (board.tab === "sessions") {
                sessions.render();
            } else if (board.tab === "exercises") {
                grid.render();
            } else {
                templates.render();
            }
            detail.render();
            exercise.render();
            document.body.classList.toggle("has-detail", board.selection !== null || detail.is_drafting);
        });
        document.addEventListener("keydown", (event: KeyboardEvent) => {
            if (event.key === "Escape" && board.selection !== null && document.querySelector(".sheet-backdrop.is-open") === null) {
                board.select(null);
            }
        });
        events.on("visibility", (change) => {
            if (change.is_shown) {
                board.changed();
            }
        });
        setInterval(() => {
            if (document.visibilityState === "visible") {
                board.changed();
            }
        }, WorkoutPage.MINUTE_MS);
        board.changed();
        await board.start();
    }
}

new WorkoutPage().start().catch((err: unknown) => console.error(err));
