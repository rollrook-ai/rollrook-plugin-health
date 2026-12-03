import { HealthTime } from "../health-time.js";
import { Dom } from "./dom.js";
import type { BoardUnit } from "./health-board.js";
import { HealthBoard } from "./health-board.js";
import { Icons } from "./icons.js";
import { Segmented } from "./segmented.js";

/** A control in the page's header or a card's, redrawn when the board changes. */
export interface BoardControl {
    readonly element: HTMLElement;
    render(): void;
}

/** The controls the pages share: the period, its length, and the day being logged. */
export class BoardControls {
    static readonly MAP_UNIT_TITLES: Readonly<Record<BoardUnit, string>> = {
        week: "Week",
        month: "Month",
    };

    /**
     * @param board - the page's board
     * @returns week or month
     */
    static unit(board: HealthBoard): BoardControl {
        const control = new Segmented({
            label: "Period",
            list_choices: HealthBoard.LIST_UNITS.map((unit: BoardUnit) => ({ key: unit, label: BoardControls.MAP_UNIT_TITLES[unit] })),
            class_name: "segmented",
            on_select: (key: string) => board.select_unit(HealthBoard.LIST_UNITS.find((unit: BoardUnit) => unit === key) ?? "week"),
        });
        return {
            element: control.element,
            render: () => control.show(board.unit),
        };
    }

    /**
     * @param board - the page's board
     * @returns the period's title between buttons to the one before and after
     */
    static period(board: HealthBoard): BoardControl {
        return BoardControls.stepper({
            label_earlier: "Earlier",
            label_later: "Later",
            on_shift: (count: number) => board.shift(count),
            on_today: () => board.go_to_today(),
            title: () => HealthTime.title(board.period, new Date()),
            order: () => board.period.start.getTime(),
            is_latest: () => board.is_current_period,
        });
    }

    /**
     * @param board - the page's board
     * @returns the day being logged between buttons to the day before and after
     */
    static day(board: HealthBoard): BoardControl {
        return BoardControls.stepper({
            label_earlier: "Day before",
            label_later: "Day after",
            on_shift: (count: number) => board.select_day(HealthTime.shift_key(board.day, count)),
            on_today: () => board.select_day(board.today),
            title: () => HealthTime.day_title(board.day, new Date()),
            order: () => HealthTime.day_start(board.day).getTime(),
            is_latest: () => board.day >= board.today,
        });
    }

    private static stepper(options: {
        label_earlier: string;
        label_later: string;
        on_shift: (count: number) => void;
        on_today: () => void;
        title: () => string;
        order: () => number;
        is_latest: () => boolean;
    }): BoardControl {
        const element = Dom.element("div", "stepper");
        const previous = Dom.icon_button(Icons.CHEVRON_LEFT, options.label_earlier);
        const next = Dom.icon_button(Icons.CHEVRON_RIGHT, options.label_later);
        const title = Dom.element("button", "stepper-title");
        title.type = "button";
        previous.addEventListener("click", () => options.on_shift(-1));
        next.addEventListener("click", () => options.on_shift(1));
        title.addEventListener("click", () => options.on_today());
        element.append(previous, title, next);
        let shown = "";
        let shown_order = 0;
        return {
            element,
            render: () => {
                const text = options.title();
                if (text !== shown) {
                    const order = options.order();
                    const label = Dom.element("span", "stepper-label", text);
                    if (!Dom.is_reduced_motion() && shown !== "") {
                        label.classList.add(order > shown_order ? "is-from-right" : "is-from-left");
                    }
                    shown = text;
                    shown_order = order;
                    title.replaceChildren(label);
                }
                const is_latest = options.is_latest();
                title.title = is_latest ? "" : "Go to today";
                next.disabled = is_latest;
            },
        };
    }
}
