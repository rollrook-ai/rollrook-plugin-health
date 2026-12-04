import { HealthError } from "./health-error.js";
import type { EntrySource } from "./health-model.js";
import { HealthTime } from "./health-time.js";

/** Which meal of the day. */
export type MealKind = "breakfast" | "lunch" | "dinner" | "snack";

/** One food of a meal; any number may be unknown. */
export interface FoodItem {
    name: string;
    /** The amount as the user says it: 1 bowl, 200 g, 2 eggs. */
    portion: string;
    kcal: number | null;
    protein_g: number | null;
    carbs_g: number | null;
    fat_g: number | null;
}

/** One meal: when, which, and what was eaten. */
export interface Meal {
    id: string;
    /** YYYY-MM-DD. */
    date: string;
    /** HH:MM, or null when not said. */
    time: string | null;
    kind: MealKind;
    list_items: FoodItem[];
    note: string;
    /** The photo of the meal kept in the plugin's files, or null for none. */
    photo_id: string | null;
    source: EntrySource;
    created_at: string;
    updated_at: string;
}

/** The fields of a meal a change may set. */
export type MealChanges = Partial<Omit<Meal, "id" | "created_at" | "updated_at" | "source">>;

/** What a meal or a day adds up to; a number stays null while nothing known adds to it. */
export interface Nutrients {
    kcal: number | null;
    protein_g: number | null;
    carbs_g: number | null;
    fat_g: number | null;
}

/**
 * The rules of a meal: its kind, its foods and their numbers, and how
 * calories and macronutrients add up, energy coming from the macros when a
 * food names those and not its calories.
 */
export class FoodModel {
    static readonly LIST_KINDS: readonly MealKind[] = ["breakfast", "lunch", "dinner", "snack"];

    static readonly MAP_KIND_TITLES: Readonly<Record<MealKind, string>> = {
        breakfast: "Breakfast",
        lunch: "Lunch",
        dinner: "Dinner",
        snack: "Snack",
    };

    /** Where a meal with no time sorts among the day's meals. */
    static readonly MAP_KIND_CLOCKS: Readonly<Record<MealKind, string>> = {
        breakfast: "08:00",
        lunch: "12:30",
        snack: "15:30",
        dinner: "19:00",
    };

    static readonly KCAL_PER_G_PROTEIN = 4;

    static readonly KCAL_PER_G_CARBS = 4;

    static readonly KCAL_PER_G_FAT = 9;

    static readonly MAX_KCAL = 10_000;

    static readonly MAX_GRAMS = 2000;

    static readonly MAX_ITEMS = 50;

    /** What a photo's id looks like, so it is always a safe file name. */
    static readonly PHOTO_ID_PATTERN = /^photo-[A-Za-z0-9-]{1,40}$/;

    /** Up to this hour a meal with no kind given is breakfast, then lunch, then dinner. */
    static readonly BREAKFAST_UNTIL_MIN = 10 * 60 + 30;

    static readonly LUNCH_UNTIL_MIN = 15 * 60;

    static readonly DINNER_FROM_MIN = 17 * 60;

    /**
     * @param item - a food
     * @returns its calories, or those its macros give, or null when neither is known
     */
    static item_kcal(item: FoodItem): number | null {
        if (item.kcal !== null) {
            return item.kcal;
        }
        if (item.protein_g === null && item.carbs_g === null && item.fat_g === null) {
            return null;
        }
        return Math.round(
            (item.protein_g ?? 0) * FoodModel.KCAL_PER_G_PROTEIN
            + (item.carbs_g ?? 0) * FoodModel.KCAL_PER_G_CARBS
            + (item.fat_g ?? 0) * FoodModel.KCAL_PER_G_FAT,
        );
    }

    /**
     * @param list_items - foods
     * @returns what they add up to
     */
    static totals(list_items: readonly FoodItem[]): Nutrients {
        const totals: Nutrients = { kcal: null, protein_g: null, carbs_g: null, fat_g: null };
        for (const item of list_items) {
            totals.kcal = FoodModel.add(totals.kcal, FoodModel.item_kcal(item));
            totals.protein_g = FoodModel.add(totals.protein_g, item.protein_g);
            totals.carbs_g = FoodModel.add(totals.carbs_g, item.carbs_g);
            totals.fat_g = FoodModel.add(totals.fat_g, item.fat_g);
        }
        return totals;
    }

    /**
     * @param clock - HH:MM, or null
     * @returns the meal a time of day most likely is; a snack between meals or when no time is known
     */
    static kind_at(clock: string | null): MealKind {
        if (clock === null) {
            return "snack";
        }
        const minutes = HealthTime.clock_minutes(clock);
        if (minutes <= FoodModel.BREAKFAST_UNTIL_MIN) {
            return "breakfast";
        }
        if (minutes <= FoodModel.LUNCH_UNTIL_MIN) {
            return "lunch";
        }
        return minutes >= FoodModel.DINNER_FROM_MIN ? "dinner" : "snack";
    }

    /**
     * @param meal - a meal
     * @returns what it is called: its foods' names
     */
    static title(meal: Meal): string {
        const list_names = meal.list_items.map((item: FoodItem) => item.name).filter((name: string) => name !== "");
        return list_names.length === 0 ? FoodModel.MAP_KIND_TITLES[meal.kind] : list_names.join(", ");
    }

    /**
     * @param list_meals - meals
     * @returns them in the order eaten: by date, then time, meals without a time by kind
     */
    static chronological(list_meals: readonly Meal[]): Meal[] {
        return [...list_meals].sort((first: Meal, second: Meal) => {
            if (first.date !== second.date) {
                return first.date < second.date ? -1 : 1;
            }
            const first_key = first.time ?? FoodModel.default_clock(first.kind);
            const second_key = second.time ?? FoodModel.default_clock(second.kind);
            return first_key.localeCompare(second_key) || first.created_at.localeCompare(second.created_at);
        });
    }

    /**
     * Check a meal and tidy it as kept.
     *
     * @param meal - the meal, tidied in place
     * @throws HealthError when it cannot be kept
     */
    static check(meal: Meal): void {
        meal.date = HealthTime.read_date(meal.date);
        if (meal.time !== null) {
            meal.time = HealthTime.read_clock(meal.time);
        }
        if (!FoodModel.LIST_KINDS.includes(meal.kind)) {
            throw new HealthError(`${String(meal.kind)} is not one of ${FoodModel.LIST_KINDS.join(", ")}`);
        }
        meal.note = meal.note.trim();
        if (meal.photo_id !== null && !FoodModel.PHOTO_ID_PATTERN.test(meal.photo_id)) {
            throw new HealthError(`${meal.photo_id} is not a photo's id`);
        }
        meal.list_items = meal.list_items
            .map((item: FoodItem) => FoodModel.check_item(item))
            .filter((item: FoodItem) => item.name !== "" || FoodModel.item_kcal(item) !== null);
        if (meal.list_items.length === 0) {
            throw new HealthError("a meal needs at least one food");
        }
        if (meal.list_items.length > FoodModel.MAX_ITEMS) {
            throw new HealthError(`${meal.list_items.length} foods is more than one meal holds`);
        }
    }

    private static check_item(item: FoodItem): FoodItem {
        const checked: FoodItem = {
            name: item.name.trim(),
            portion: item.portion.trim(),
            kcal: FoodModel.amount(item.kcal, FoodModel.MAX_KCAL, "kcal"),
            protein_g: FoodModel.amount(item.protein_g, FoodModel.MAX_GRAMS, "g of protein"),
            carbs_g: FoodModel.amount(item.carbs_g, FoodModel.MAX_GRAMS, "g of carbs"),
            fat_g: FoodModel.amount(item.fat_g, FoodModel.MAX_GRAMS, "g of fat"),
        };
        return checked;
    }

    private static amount(value: number | null, maximum: number, what: string): number | null {
        if (value === null) {
            return null;
        }
        if (!Number.isFinite(value) || value < 0 || value > maximum) {
            throw new HealthError(`${value} is not a number of ${what}`);
        }
        return Math.round(value * 10) / 10;
    }

    private static add(sum: number | null, value: number | null): number | null {
        if (value === null) {
            return sum;
        }
        return Math.round(((sum ?? 0) + value) * 10) / 10;
    }

    private static default_clock(kind: MealKind): string {
        return FoodModel.MAP_KIND_CLOCKS[kind];
    }
}
