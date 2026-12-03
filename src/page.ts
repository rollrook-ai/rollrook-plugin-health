import "@rollrook-ai/sdk/theme.css";
import "./styles/health.css";
import { events, theme, ui } from "@rollrook-ai/sdk";
import manifest from "../rollrook-plugin.json";
import { HealthError } from "./health-error.js";
import { HealthMigration } from "./health-migration.js";
import type { BoardControl } from "./ui/board-controls.js";
import { BoardControls } from "./ui/board-controls.js";
import { Dom } from "./ui/dom.js";
import { FoodView } from "./ui/food-view.js";
import type { BoardTab } from "./ui/health-board.js";
import { HealthBoard } from "./ui/health-board.js";
import { Icons } from "./ui/icons.js";
import { Menu } from "./ui/menu.js";
import { OverviewView } from "./ui/overview-view.js";
import { Segmented } from "./ui/segmented.js";
import { SleepView } from "./ui/sleep-view.js";
import { WorkoutView } from "./ui/workout-view.js";

if (import.meta.env.DEV) {
    const { MockHost } = await import("@rollrook-ai/sdk/mock");
    MockHost.install({ manifest });
}

/**
 * The full page in RollRook's content area: a switcher between Overview,
 * Workout, Sleep and Food, the period the charts show, and the page itself,
 * tinted in its domain's colours.
 */
class HealthPage {
    static readonly MINUTE_MS = 60_000;

    static readonly LIST_TABS: readonly { key: BoardTab; label: string; icon: string }[] = [
        { key: "overview", label: "Overview", icon: Icons.HEART_PULSE },
        { key: "workout", label: "Workout", icon: Icons.DUMBBELL },
        { key: "sleep", label: "Sleep", icon: Icons.MOON },
        { key: "food", label: "Food", icon: Icons.UTENSILS },
    ];

    private readonly board = new HealthBoard();

    async start(): Promise<void> {
        theme.follow();
        const board = this.board;
        const overview = new OverviewView(board, Dom.by_id("overview"));
        const workout = new WorkoutView(board, Dom.by_id("workout"));
        const sleep = new SleepView(board, Dom.by_id("sleep"));
        const food = new FoodView(board, Dom.by_id("food"));
        const map_panes = new Map<BoardTab, HTMLElement>(HealthBoard.LIST_TABS.map((tab: BoardTab) => [tab, Dom.by_id(tab)]));
        const tabs = new Segmented({
            label: "Show",
            list_choices: HealthPage.LIST_TABS,
            class_name: "segmented tab-control",
            on_select: (key: string) => board.select_tab(HealthBoard.LIST_TABS.find((tab: BoardTab) => tab === key) ?? "overview"),
        });
        const list_controls: BoardControl[] = [BoardControls.period(board), BoardControls.unit(board)];
        const period = Dom.by_id("period");
        period.append(...list_controls.map((control: BoardControl) => control.element));
        const more = Dom.icon_button(Icons.MORE, "More");
        const file = Dom.element("input");
        file.type = "file";
        file.accept = "application/json,.json";
        file.hidden = true;
        file.addEventListener("change", () => {
            const chosen = file.files?.[0];
            file.value = "";
            if (chosen !== undefined) {
                this.import(chosen).catch((err: unknown) => console.error(err));
            }
        });
        more.addEventListener("click", () => Menu.open({ element: more }, [
            { kind: "item", label: "Import workout data…", icon: Icons.DOWNLOAD, action: () => file.click() },
        ]));
        Dom.by_id("tabs").replaceWith(tabs.element);
        Dom.by_id("more").replaceWith(more, file);
        let shown_tab: BoardTab | null = null;
        board.listen(() => {
            tabs.show(board.tab);
            document.body.dataset["domain"] = board.tab;
            for (const [key, pane] of map_panes) {
                pane.hidden = key !== board.tab;
            }
            if (shown_tab !== board.tab) {
                map_panes.get(board.tab)?.classList.remove("is-entering");
                void map_panes.get(board.tab)?.offsetWidth;
                map_panes.get(board.tab)?.classList.add("is-entering");
                shown_tab = board.tab;
            }
            period.hidden = board.tab === "workout";
            for (const control of list_controls) {
                control.render();
            }
            if (board.tab === "overview") {
                overview.render();
            } else if (board.tab === "workout") {
                workout.render();
            } else if (board.tab === "sleep") {
                sleep.render();
            } else {
                food.render();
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
        }, HealthPage.MINUTE_MS);
        board.changed();
        await board.start();
    }

    private async import(chosen: File): Promise<void> {
        let raw: unknown;
        try {
            raw = JSON.parse(await chosen.text());
        } catch (err: unknown) {
            if (!(err instanceof SyntaxError)) {
                throw err;
            }
            await ui.toast(`${chosen.name} is not a workout file`);
            return;
        }
        try {
            const { document } = HealthMigration.upgrade(raw);
            if (this.board.send({ kind: "import", document })) {
                await ui.toast(`Imported ${document.list_sessions.length} workouts`);
            }
        } catch (err: unknown) {
            if (!(err instanceof HealthError)) {
                throw err;
            }
            await ui.toast(err.message);
        }
    }
}

new HealthPage().start().catch((err: unknown) => console.error(err));
