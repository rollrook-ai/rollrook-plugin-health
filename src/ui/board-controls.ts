import type { PeriodUnit } from "../workout-time.js";
import { WorkoutTime } from "../workout-time.js";
import { Dom } from "./dom.js";
import { Icons } from "./icons.js";
import { Segmented } from "./segmented.js";
import type { WorkoutBoard } from "./workout-board.js";

/** A control in a view's header, redrawn when the board changes. */
export interface BoardControl {
    readonly element: HTMLElement;
    render(): void;
}

/** The controls the page and the dock share: the period and its length. */
export class BoardControls {
    static readonly MAP_UNIT_TITLES: Readonly<Record<PeriodUnit, string>> = {
        week: "Week",
        month: "Month",
        year: "Year",
    };

    /**
     * @param board - the view's board
     * @returns week, month or year
     */
    static unit(board: WorkoutBoard): BoardControl {
        const control = new Segmented({
            label: "Period",
            list_choices: WorkoutTime.LIST_UNITS.map((unit: PeriodUnit) => ({ key: unit, label: BoardControls.MAP_UNIT_TITLES[unit] })),
            class_name: "segmented",
            on_select: (key: string) => board.select_unit(WorkoutTime.LIST_UNITS.find((unit: PeriodUnit) => unit === key) ?? "month"),
        });
        return {
            element: control.element,
            render: () => control.show(board.unit),
        };
    }

    /**
     * @param board - the view's board
     * @returns the period's title between buttons to the one before and after
     */
    static period(board: WorkoutBoard): BoardControl {
        const element = Dom.element("div", "period-nav");
        const previous = Dom.icon_button(Icons.CHEVRON_LEFT, "Earlier", "icon-button");
        const next = Dom.icon_button(Icons.CHEVRON_RIGHT, "Later", "icon-button");
        const title = Dom.element("button", "period-title");
        title.type = "button";
        previous.addEventListener("click", () => board.shift(-1));
        next.addEventListener("click", () => board.shift(1));
        title.addEventListener("click", () => board.go_to_today());
        element.append(previous, title, next);
        let shown = "";
        let shown_start = 0;
        return {
            element,
            render: () => {
                const text = WorkoutTime.title(board.period, new Date());
                if (text !== shown) {
                    const is_later = board.period.start.getTime() > shown_start;
                    const label = Dom.element("span", "period-label", text);
                    if (!Dom.is_reduced_motion() && shown !== "") {
                        label.classList.add(is_later ? "is-from-right" : "is-from-left");
                    }
                    shown = text;
                    shown_start = board.period.start.getTime();
                    title.replaceChildren(label);
                }
                title.title = board.is_current_period ? "" : "Go to today";
                next.disabled = board.is_current_period;
            },
        };
    }
}
