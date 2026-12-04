import { InvalidParamsError } from "@rollrook-ai/sdk";
import type { JsonObject, ToolPreview, ToolResult } from "@rollrook-ai/sdk";
import type { FoodItem, Meal, MealChanges, MealKind, Nutrients } from "./food-model.js";
import { FoodModel } from "./food-model.js";
import type { FoodPoint } from "./food-stats.js";
import { FoodStats } from "./food-stats.js";
import { HealthError } from "./health-error.js";
import type { HealthDocument } from "./health-model.js";
import { HealthModel } from "./health-model.js";
import { HealthTime } from "./health-time.js";
import type { HealthRepository } from "./health-tools.js";
import { ToolInput } from "./tool-input.js";

/**
 * The assistant's tools on the user's eating: a meal logged with its foods,
 * changed or deleted, meals listed with each day's totals, and a period's
 * average day against the calorie and protein goals. Each change returns an
 * `undo`; deleting asks the user first.
 */
export class FoodTools {
    /** The tools that ask the user before they run. */
    static readonly LIST_CONFIRMED_TOOLS = ["delete_meal"];

    /** Every food tool, as the manifest names them. */
    static readonly LIST_TOOLS = ["log_meal", "update_meal", "delete_meal", "list_meals", "nutrition_summary"];

    private readonly repository: HealthRepository;

    /**
     * @param repository - the store the tools act on
     */
    constructor(repository: HealthRepository) {
        this.repository = repository;
    }

    /**
     * Run a tool.
     *
     * @param name - one of `LIST_TOOLS`
     * @param input - its input
     * @returns what the assistant reads, with `undo` for a change
     * @throws InvalidParamsError for bad input, HealthError when the change cannot be made
     */
    async run(name: string, input: JsonObject): Promise<ToolResult> {
        switch (name) {
            case "log_meal":
                return this.log_meal(input);
            case "update_meal":
                return this.update_meal(input);
            case "delete_meal":
                return this.delete_meal(input);
            case "list_meals":
                return this.list_meals(input);
            case "nutrition_summary":
                return this.nutrition_summary(input);
            default:
                throw new InvalidParamsError(`there is no tool ${name}`);
        }
    }

    /**
     * Say what deleting a meal would remove, for the approval card.
     *
     * @param input - delete_meal's input
     * @returns one line naming the meal
     */
    preview(input: JsonObject): ToolPreview {
        const meal = this.require(this.repository.document(), ToolInput.string(input, "id"));
        return { summary: `Delete ${FoodTools.describe(meal)}.` };
    }

    private async log_meal(input: JsonObject): Promise<ToolResult> {
        const list_items = FoodTools.items(input, "items");
        if (list_items === undefined || list_items.length === 0) {
            throw new InvalidParamsError("give the foods eaten as items, each with a name");
        }
        const time = ToolInput.optional_clock(input, "time");
        const stamp = this.repository.now().toISOString();
        const meal: Meal = {
            id: HealthModel.new_id("meal"),
            date: ToolInput.optional_date(input, "date") ?? HealthTime.date_key(this.repository.now()),
            time,
            kind: FoodTools.kind(input) ?? FoodModel.kind_at(time ?? HealthTime.clock_of(this.repository.now())),
            list_items,
            note: ToolInput.optional_string(input, "note") ?? "",
            photo_id: null,
            source: "assistant",
            created_at: stamp,
            updated_at: stamp,
        };
        const next = await this.repository.apply({ kind: "add_meal", meal });
        const added = this.require(next, meal.id);
        return {
            summary: `Logged ${FoodTools.describe(added)}`,
            meal: FoodTools.meal_view(added),
            day: this.day_view(next, added.date),
            undo: { tool: "delete_meal", input: { id: added.id } },
            open: { state: { tab: "food", date: added.date } },
        };
    }

    private async update_meal(input: JsonObject): Promise<ToolResult> {
        const meal = this.require(this.repository.document(), ToolInput.string(input, "id"));
        const changes: MealChanges = {};
        const undo_input: JsonObject = { id: meal.id };
        const date = ToolInput.optional_date(input, "date");
        if (date !== undefined) {
            changes.date = date;
            undo_input["date"] = meal.date;
        }
        if (input["time"] !== undefined) {
            changes.time = ToolInput.optional_clock(input, "time");
            undo_input["time"] = meal.time;
        }
        const kind = FoodTools.kind(input);
        if (kind !== undefined) {
            changes.kind = kind;
            undo_input["kind"] = meal.kind;
        }
        if (input["note"] !== undefined) {
            changes.note = ToolInput.optional_string(input, "note") ?? "";
            undo_input["note"] = meal.note;
        }
        let list_items = FoodTools.items(input, "items") ?? meal.list_items;
        let is_items_changed = input["items"] !== undefined;
        for (const name of ToolInput.strings(input, "remove_items") ?? []) {
            const lowered = name.trim().toLowerCase();
            const list_kept = list_items.filter((item: FoodItem) => item.name.toLowerCase() !== lowered);
            if (list_kept.length === list_items.length) {
                throw new HealthError(`the meal has no ${name}; its foods are ${list_items.map((item: FoodItem) => item.name).join(", ")}`);
            }
            list_items = list_kept;
            is_items_changed = true;
        }
        const list_added = FoodTools.items(input, "add_items");
        if (list_added !== undefined) {
            list_items = [...list_items, ...list_added];
            is_items_changed = true;
        }
        if (is_items_changed) {
            changes.list_items = list_items;
            undo_input["items"] = meal.list_items.map((item: FoodItem) => ({ ...item }));
        }
        if (Object.keys(changes).length === 0) {
            throw new InvalidParamsError("name something to change");
        }
        const next = await this.repository.apply({ kind: "update_meal", id: meal.id, changes });
        const updated = this.require(next, meal.id);
        return {
            summary: `Updated ${FoodTools.describe(updated)}`,
            meal: FoodTools.meal_view(updated),
            day: this.day_view(next, updated.date),
            undo: { tool: "update_meal", input: undo_input },
            open: { state: { tab: "food", date: updated.date } },
        };
    }

    private async delete_meal(input: JsonObject): Promise<ToolResult> {
        const meal = this.require(this.repository.document(), ToolInput.string(input, "id"));
        const trash_id = HealthModel.new_id("trash");
        await this.repository.apply({ kind: "delete_meal", id: meal.id, trash_id });
        return {
            summary: `Deleted ${FoodTools.describe(meal)}`,
            trash_id,
            undo: { tool: "restore_deleted", input: { trash_id } },
        };
    }

    private list_meals(input: JsonObject): ToolResult {
        const document = this.repository.document();
        const from = ToolInput.optional_date(input, "from");
        const to = ToolInput.optional_date(input, "to");
        const text = ToolInput.optional_string(input, "text")?.toLowerCase();
        const limit = ToolInput.limit(input);
        const list_matches = FoodModel.chronological(document.list_meals).reverse().filter((meal: Meal) => {
            if ((from !== undefined && meal.date < from) || (to !== undefined && meal.date > to)) {
                return false;
            }
            return text === undefined || `${FoodModel.title(meal)}\n${meal.note}`.toLowerCase().includes(text);
        });
        const list_shown = list_matches.slice(0, limit);
        const list_dates = [...new Set(list_shown.map((meal: Meal) => meal.date))];
        return {
            summary: `Found ${ToolInput.count_text(list_matches.length, "meal")}`,
            today: HealthTime.date_key(this.repository.now()),
            count: list_matches.length,
            is_truncated: list_matches.length > limit,
            meals: list_shown.map((meal: Meal) => FoodTools.meal_view(meal)),
            days: list_dates.map((date: string) => this.day_view(document, date)),
        };
    }

    private nutrition_summary(input: JsonObject): ToolResult {
        const document = this.repository.document();
        const goals = this.repository.goals();
        const period = ToolInput.period(input, this.repository.now());
        const summary = FoodStats.summary(document, period, goals);
        return {
            summary: `${ToolInput.count_text(summary.days_logged, "day")} logged, ${summary.average.kcal === null ? "calories unknown" : `${summary.average.kcal} kcal a day`}`,
            today: HealthTime.date_key(this.repository.now()),
            ...ToolInput.span(period),
            goals: { kcal: goals.kcal, protein_g: goals.protein_g },
            days_logged: summary.days_logged,
            meals: summary.meals,
            average_day: FoodTools.nutrients_view(summary.average),
            days_on_kcal_goal: summary.days_on_kcal_goal,
            days_on_protein_goal: summary.days_on_protein_goal,
            previous: {
                from: HealthTime.date_key(summary.previous.start),
                days_logged: summary.previous_days_logged,
                average_day: FoodTools.nutrients_view(summary.previous_average),
            },
            [period.unit === "year" ? "by_week" : "by_day"]: summary.list_points
                .filter((point: FoodPoint) => point.days > 0)
                .map((point: FoodPoint) => ({ date: point.start, kcal: point.kcal, protein_g: point.protein_g, carbs_g: point.carbs_g, fat_g: point.fat_g })),
        };
    }

    private day_view(document: HealthDocument, date: string): JsonObject {
        const day = FoodStats.day(document, date);
        const goals = this.repository.goals();
        return {
            date,
            meals: day.meals,
            ...FoodTools.nutrients_view(day),
            kcal_goal: goals.kcal,
            protein_goal_g: goals.protein_g,
        };
    }

    private require(document: HealthDocument, id: string): Meal {
        const meal = HealthModel.meal(document, id.trim());
        if (meal === undefined) {
            throw new HealthError(`there is no meal ${id}; find it with list_meals`);
        }
        return meal;
    }

    private static items(input: JsonObject, key: string): FoodItem[] | undefined {
        return ToolInput.objects(input, key, "an object with a name")?.map((entry: JsonObject) => ({
            name: ToolInput.string(entry, "name"),
            portion: ToolInput.optional_string(entry, "portion") ?? "",
            kcal: ToolInput.optional_number(entry, "kcal"),
            protein_g: ToolInput.optional_number(entry, "protein_g"),
            carbs_g: ToolInput.optional_number(entry, "carbs_g"),
            fat_g: ToolInput.optional_number(entry, "fat_g"),
        }));
    }

    private static kind(input: JsonObject): MealKind | undefined {
        const text = ToolInput.optional_string(input, "kind")?.toLowerCase();
        if (text === undefined) {
            return undefined;
        }
        const kind = FoodModel.LIST_KINDS.find((candidate: MealKind) => candidate === text);
        if (kind === undefined) {
            throw new InvalidParamsError(`${text} is not one of ${FoodModel.LIST_KINDS.join(", ")}`);
        }
        return kind;
    }

    private static meal_view(meal: Meal): JsonObject {
        return {
            id: meal.id,
            date: meal.date,
            time: meal.time,
            kind: meal.kind,
            items: meal.list_items.map((item: FoodItem) => ({ ...item, kcal_estimated: item.kcal === null ? FoodModel.item_kcal(item) : null })),
            totals: FoodTools.nutrients_view(FoodModel.totals(meal.list_items)),
            note: meal.note,
            has_photo: meal.photo_id !== null,
        };
    }

    private static nutrients_view(nutrients: Nutrients): JsonObject {
        return {
            kcal: nutrients.kcal,
            protein_g: nutrients.protein_g,
            carbs_g: nutrients.carbs_g,
            fat_g: nutrients.fat_g,
        };
    }

    private static describe(meal: Meal): string {
        const kcal = FoodModel.totals(meal.list_items).kcal;
        return `${FoodModel.MAP_KIND_TITLES[meal.kind].toLowerCase()} on ${HealthTime.short(meal.date)}: ${FoodModel.title(meal)}${kcal === null ? "" : ` (${Math.round(kcal)} kcal)`}`;
    }
}
