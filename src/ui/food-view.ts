import type { FoodItem, Meal, MealKind } from "../food-model.js";
import { FoodModel } from "../food-model.js";
import { FoodStats } from "../food-stats.js";
import { HealthModel } from "../health-model.js";
import { HealthTime } from "../health-time.js";
import type { BoardControl } from "./board-controls.js";
import { BoardControls } from "./board-controls.js";
import { CapsuleBars, ProgressRing } from "./charts.js";
import { Dom } from "./dom.js";
import { DomainBars } from "./domain-bars.js";
import { Fields } from "./fields.js";
import type { HealthBoard } from "./health-board.js";
import { Icons } from "./icons.js";
import { OverviewView } from "./overview-view.js";
import { Segmented } from "./segmented.js";
import { Sheet } from "./sheet.js";

/**
 * The Food page: the chosen day's calories and protein against the goals
 * and the period's average day; each day's calories stacked by protein,
 * carbohydrate and fat with the calorie goal as a line; and the chosen
 * day's meals, each opened in a sheet to change its foods.
 */
export class FoodView {
    static readonly LIST_MACROS: readonly { key: "protein_g" | "carbs_g" | "fat_g"; label: string; class_name: string }[] = [
        { key: "protein_g", label: "Protein", class_name: "is-protein" },
        { key: "carbs_g", label: "Carbs", class_name: "is-carbs" },
        { key: "fat_g", label: "Fat", class_name: "is-fat" },
    ];

    private readonly board: HealthBoard;
    private readonly ring_kcal = new ProgressRing("food");
    private readonly ring_protein = new ProgressRing("food");
    private readonly average_kcal = Dom.element("div", "headline");
    private readonly average_protein = Dom.element("div", "headline");
    private readonly chart: CapsuleBars;
    private readonly day: BoardControl;
    private readonly meals = Dom.element("div", "meal-list");
    private readonly totals = Dom.element("div", "day-totals");

    /**
     * @param board - the page's board
     * @param host - the element it draws in
     */
    constructor(board: HealthBoard, host: HTMLElement) {
        this.board = board;
        this.chart = new CapsuleBars((key: string) => board.select_day(key));
        this.day = BoardControls.day(board);
        const figures = Dom.element("div", "figure-row");
        figures.append(
            this.ring_kcal.element,
            this.ring_protein.element,
            OverviewView.figure_card("food", "Average calories", this.average_kcal),
            OverviewView.figure_card("food", "Average protein", this.average_protein),
        );
        const chart_card = Dom.element("section", "card chart-card domain-food is-wide");
        const chart_header = Dom.element("div", "card-header");
        const title = Dom.element("span", "card-title");
        title.append(Dom.icon(Icons.UTENSILS, "domain-badge"), Dom.element("span", "", "Calories"));
        const legend = Dom.element("div", "legend");
        for (const macro of FoodView.LIST_MACROS) {
            const entry = Dom.element("span", "legend-entry");
            entry.append(Dom.element("span", `legend-swatch ${macro.class_name}`), Dom.element("span", "", macro.label));
            legend.append(entry);
        }
        chart_header.append(title, Dom.element("span", "rr-grow"), legend);
        chart_card.append(chart_header, this.chart.element);
        const add = Dom.element("button", "rr-primary add-button");
        add.type = "button";
        add.append(Dom.icon(Icons.PLUS, "button-icon"), Dom.element("span", "", "Meal"));
        add.addEventListener("click", () => this.open(undefined));
        const log_card = Dom.element("section", "card log-card domain-food");
        const log_header = Dom.element("div", "card-header");
        log_header.append(this.day.element, Dom.element("span", "rr-grow"), add);
        log_card.append(log_header, this.meals, this.totals);
        const grid = Dom.element("div", "split-grid");
        grid.append(chart_card, log_card);
        const page = Dom.element("div", "page-stack");
        page.append(figures, grid);
        host.append(page);
    }

    /** Draw the page from the board. */
    render(): void {
        const board = this.board;
        const goals = board.goals;
        const day = FoodStats.day(board.document, board.day);
        const day_title = board.day === board.today ? "Today" : HealthTime.short(board.day);
        this.ring_kcal.show({
            fraction: day.kcal === null || goals.kcal === null ? 0 : day.kcal / goals.kcal,
            figure: day.kcal === null ? "–" : Math.round(day.kcal).toLocaleString("en-GB"),
            unit: "kcal",
            title: "Calories",
            detail: goals.kcal === null ? day_title : `${day_title} · goal ${goals.kcal.toLocaleString("en-GB")}`,
        });
        this.ring_protein.show({
            fraction: day.protein_g === null || goals.protein_g === null ? 0 : day.protein_g / goals.protein_g,
            figure: day.protein_g === null ? "–" : String(Math.round(day.protein_g)),
            unit: "g",
            title: "Protein",
            detail: goals.protein_g === null ? day_title : `${day_title} · goal ${goals.protein_g} g`,
        });
        const summary = board.food_summary;
        OverviewView.headline(this.average_kcal, {
            figure: summary.average.kcal === null ? "–" : summary.average.kcal.toLocaleString("en-GB"),
            unit: "kcal",
            caption: summary.days_on_kcal_goal === null ? `${summary.days_logged} days logged` : `${summary.days_on_kcal_goal} of ${summary.days_logged} days on goal`,
        });
        OverviewView.headline(this.average_protein, {
            figure: summary.average.protein_g === null ? "–" : String(summary.average.protein_g),
            unit: "g",
            caption: summary.days_on_protein_goal === null ? `${summary.meals} meals` : `${summary.days_on_protein_goal} of ${summary.days_logged} days on goal`,
        });
        this.chart.show(DomainBars.food(board), DomainBars.food_goal(board));
        this.day.render();
        this.render_meals();
    }

    private render_meals(): void {
        const board = this.board;
        const list_meals = HealthModel.meals_on(board.document, board.day);
        this.meals.replaceChildren(...list_meals.map((meal: Meal) => {
            const totals = FoodModel.totals(meal.list_items);
            const row = Dom.element("button", "meal-row");
            row.type = "button";
            const kind = Dom.element("span", "meal-kind");
            kind.append(
                Dom.element("span", "meal-kind-name", FoodModel.MAP_KIND_TITLES[meal.kind]),
                Dom.element("span", "meal-time", meal.time ?? ""),
            );
            const words = Dom.element("span", "meal-words");
            words.append(
                Dom.element("span", "meal-title", FoodModel.title(meal)),
                FoodView.macro_line(totals.protein_g, totals.carbs_g, totals.fat_g),
            );
            row.append(kind, words, Dom.element("span", "meal-kcal", totals.kcal === null ? "–" : `${Math.round(totals.kcal).toLocaleString("en-GB")}`));
            row.addEventListener("click", () => this.open(meal));
            return row;
        }));
        if (list_meals.length === 0) {
            const empty = Dom.element("button", "log-empty");
            empty.type = "button";
            empty.append(Dom.icon(Icons.UTENSILS, "log-empty-icon"), Dom.element("span", "", "No meals logged"));
            empty.addEventListener("click", () => this.open(undefined));
            this.meals.append(empty);
        }
        const day = FoodStats.day(board.document, board.day);
        this.totals.hidden = list_meals.length === 0;
        const label = Dom.element("span", "day-totals-label", "Total");
        this.totals.replaceChildren(
            label,
            FoodView.macro_line(day.protein_g, day.carbs_g, day.fat_g),
            Dom.element("span", "meal-kcal", day.kcal === null ? "–" : `${Math.round(day.kcal).toLocaleString("en-GB")} kcal`),
        );
    }

    private open(meal: Meal | undefined): void {
        const board = this.board;
        const now_clock = HealthTime.clock_of(new Date());
        let kind: MealKind = meal?.kind ?? FoodModel.kind_at(board.day === board.today ? now_clock : null);
        const kinds = new Segmented({
            label: "Meal",
            list_choices: FoodModel.LIST_KINDS.map((candidate: MealKind) => ({ key: candidate, label: FoodModel.MAP_KIND_TITLES[candidate] })),
            class_name: "segmented is-full",
            on_select: (key: string) => {
                kind = FoodModel.LIST_KINDS.find((candidate: MealKind) => candidate === key) ?? kind;
                kinds.show(kind);
            },
        });
        const time = Fields.input(meal?.time ?? (board.day === board.today ? now_clock : FoodModel.MAP_KIND_CLOCKS[kind]), "", "time");
        const rows = Dom.element("div", "food-rows");
        const header = Dom.element("div", "food-row is-header");
        for (const text of ["Food", "Portion", "kcal", "Protein", "Carbs", "Fat", ""]) {
            header.append(Dom.element("span", "", text));
        }
        const add_row = (item: FoodItem | undefined): void => {
            const row = Dom.element("div", "food-row");
            const name = Fields.input(item?.name ?? "", "Food");
            const portion = Fields.input(item?.portion ?? "", "Portion");
            const kcal = Fields.number(item?.kcal ?? null, "1");
            const protein = Fields.number(item?.protein_g ?? null, "0.1");
            const carbs = Fields.number(item?.carbs_g ?? null, "0.1");
            const fat = Fields.number(item?.fat_g ?? null, "0.1");
            for (const [field, label] of [[name, "Food"], [portion, "Portion"], [kcal, "Calories"], [protein, "Protein, grams"], [carbs, "Carbs, grams"], [fat, "Fat, grams"]] as const) {
                field.setAttribute("aria-label", label);
            }
            const remove = Dom.icon_button(Icons.MINUS, "Remove the food", "icon-button is-quiet");
            remove.addEventListener("click", () => row.remove());
            row.append(name, portion, kcal, protein, carbs, fat, remove);
            rows.append(row);
        };
        for (const item of meal?.list_items ?? []) {
            add_row(item);
        }
        if (meal === undefined) {
            add_row(undefined);
        }
        const add = Dom.element("button", "add-set");
        add.type = "button";
        add.append(Dom.icon(Icons.PLUS, "button-icon"), Dom.element("span", "", "Food"));
        add.addEventListener("click", () => {
            add_row(undefined);
            rows.querySelector<HTMLInputElement>(".food-row:last-child input")?.focus();
        });
        const note = Dom.element("textarea", "form-input note-input");
        note.rows = 2;
        note.placeholder = "Note";
        note.value = meal?.note ?? "";
        const top = Dom.element("div", "form-pair");
        top.append(kinds.element, Fields.row("Time", time, "is-compact"));
        const body = Dom.element("div", "meal-sheet");
        body.append(top, header, rows, add, note);
        const sheet_request = {
            title: meal === undefined ? `Meal, ${HealthTime.day_title(board.day, new Date())}` : FoodModel.MAP_KIND_TITLES[meal.kind],
            body,
            confirm_label: meal === undefined ? "Log meal" : "Save",
            width: 680,
            on_confirm: () => {
                const list_items = FoodView.read_items(rows);
                if (list_items.length === 0) {
                    const first = rows.querySelector<HTMLInputElement>("input");
                    Fields.shake(first ?? add);
                    return false;
                }
                const stamp = new Date().toISOString();
                if (meal !== undefined) {
                    return board.send({ kind: "update_meal", id: meal.id, changes: { kind, time: time.value === "" ? null : time.value, list_items, note: note.value } });
                }
                return board.send({
                    kind: "add_meal",
                    meal: {
                        id: HealthModel.new_id("meal"),
                        date: board.day,
                        time: time.value === "" ? null : time.value,
                        kind,
                        list_items,
                        note: note.value,
                        source: "manual",
                        created_at: stamp,
                        updated_at: stamp,
                    },
                });
            },
        };
        Sheet.open(meal === undefined ? sheet_request : {
            ...sheet_request,
            extra: {
                label: "Delete",
                is_destructive: true,
                action: () => board.send({ kind: "delete_meal", id: meal.id, trash_id: HealthModel.new_id("trash") }),
            },
        });
        kinds.show(kind);
    }

    private static read_items(rows: HTMLElement): FoodItem[] {
        const list_items: FoodItem[] = [];
        for (const row of rows.querySelectorAll<HTMLElement>(".food-row")) {
            const [name, portion, kcal, protein, carbs, fat] = [...row.querySelectorAll<HTMLInputElement>("input")];
            if (name === undefined || name.value.trim() === "") {
                continue;
            }
            list_items.push({
                name: name.value.trim(),
                portion: portion?.value.trim() ?? "",
                kcal: kcal === undefined ? null : Fields.read_number(kcal),
                protein_g: protein === undefined ? null : Fields.read_number(protein),
                carbs_g: carbs === undefined ? null : Fields.read_number(carbs),
                fat_g: fat === undefined ? null : Fields.read_number(fat),
            });
        }
        return list_items;
    }

    private static macro_line(protein_g: number | null, carbs_g: number | null, fat_g: number | null): HTMLElement {
        const line = Dom.element("span", "macro-line");
        const map_values = { protein_g, carbs_g, fat_g };
        for (const macro of FoodView.LIST_MACROS) {
            const entry = Dom.element("span", "macro");
            entry.append(Dom.element("span", `legend-swatch ${macro.class_name}`), Dom.element("span", "", DomainBars.grams(map_values[macro.key])));
            entry.title = macro.label;
            line.append(entry);
        }
        return line;
    }
}
