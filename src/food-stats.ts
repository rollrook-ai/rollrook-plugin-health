import type { Meal, Nutrients } from "./food-model.js";
import { FoodModel } from "./food-model.js";
import type { HealthDocument } from "./health-model.js";
import type { Period } from "./health-time.js";
import { HealthTime } from "./health-time.js";
import type { HealthGoals } from "./health-sync.js";

/** What one day's meals add up to. */
export interface DayIntake extends Nutrients {
    /** YYYY-MM-DD. */
    date: string;
    meals: number;
}

/** One step of a period's eating: a day, or the average logged day of a week in a year. */
export interface FoodPoint extends Nutrients {
    /** YYYY-MM-DD: the day, or the week's first day. */
    start: string;
    days: number;
}

/** What the views and the food tools show for a period. */
export interface FoodSummary {
    period: Period;
    previous: Period;
    days_logged: number;
    meals: number;
    /** The average of the days with a meal logged. */
    average: Nutrients;
    previous_days_logged: number;
    previous_average: Nutrients;
    /** Logged days within a tenth of the calorie goal, or null without one. */
    days_on_kcal_goal: number | null;
    /** Logged days at or above the protein goal, or null without one. */
    days_on_protein_goal: number | null;
    list_points: FoodPoint[];
}

/**
 * The numbers made from the meals: what each day added up to, and the
 * average day of a week, a month or a year against the goals.
 */
export class FoodStats {
    /** A day within this share of the calorie goal, over or under, meets it. */
    static readonly KCAL_TOLERANCE = 0.1;

    /**
     * @param document - the document
     * @param date - YYYY-MM-DD
     * @returns what the day's meals add up to
     */
    static day(document: HealthDocument, date: string): DayIntake {
        const list_meals = document.list_meals.filter((meal: Meal) => meal.date === date);
        return {
            date,
            meals: list_meals.length,
            ...FoodModel.totals(list_meals.flatMap((meal: Meal) => meal.list_items)),
        };
    }

    /**
     * @param document - the document
     * @param period - the period
     * @returns each day of it with a meal logged, oldest first
     */
    static days_in(document: HealthDocument, period: Period): DayIntake[] {
        const set_dates = new Set(document.list_meals.filter((meal: Meal) => HealthTime.contains(period, meal.date)).map((meal: Meal) => meal.date));
        return [...set_dates].sort().map((date: string) => FoodStats.day(document, date));
    }

    /**
     * The period's eating beside the period before.
     *
     * @param document - the document
     * @param period - the period
     * @param goals - the calorie and protein goals
     * @returns its averages, how often it met the goals, and its days
     */
    static summary(document: HealthDocument, period: Period, goals: HealthGoals): FoodSummary {
        const previous = HealthTime.shift(period, -1);
        const list_days = FoodStats.days_in(document, period);
        const list_previous = FoodStats.days_in(document, previous);
        const kcal_goal = goals.kcal;
        const protein_goal = goals.protein_g;
        return {
            period,
            previous,
            days_logged: list_days.length,
            meals: list_days.reduce((sum: number, day: DayIntake) => sum + day.meals, 0),
            average: FoodStats.average(list_days),
            previous_days_logged: list_previous.length,
            previous_average: FoodStats.average(list_previous),
            days_on_kcal_goal: kcal_goal === null
                ? null
                : list_days.filter((day: DayIntake) => day.kcal !== null && Math.abs(day.kcal - kcal_goal) <= kcal_goal * FoodStats.KCAL_TOLERANCE).length,
            days_on_protein_goal: protein_goal === null
                ? null
                : list_days.filter((day: DayIntake) => day.protein_g !== null && day.protein_g >= protein_goal).length,
            list_points: FoodStats.points(period, list_days),
        };
    }

    /**
     * @param list_days - days with meals logged
     * @returns their average day; a nutrient no day knows stays null
     */
    static average(list_days: readonly Nutrients[]): Nutrients {
        return {
            kcal: FoodStats.mean(list_days.map((day: Nutrients) => day.kcal)),
            protein_g: FoodStats.mean(list_days.map((day: Nutrients) => day.protein_g)),
            carbs_g: FoodStats.mean(list_days.map((day: Nutrients) => day.carbs_g)),
            fat_g: FoodStats.mean(list_days.map((day: Nutrients) => day.fat_g)),
        };
    }

    private static mean(list_values: readonly (number | null)[]): number | null {
        const list_known = list_values.filter((value: number | null): value is number => value !== null);
        if (list_known.length === 0) {
            return null;
        }
        return Math.round(list_known.reduce((sum: number, value: number) => sum + value, 0) / list_known.length);
    }

    private static points(period: Period, list_days: readonly DayIntake[]): FoodPoint[] {
        const list_dates = HealthTime.days(period);
        const step = period.unit === "year" ? HealthTime.DAYS_PER_WEEK : 1;
        const list_points: FoodPoint[] = [];
        for (let index = 0; index < list_dates.length; index += step) {
            const start = list_dates[index] ?? "";
            const end = list_dates[index + step] ?? HealthTime.date_key(period.end);
            const list_step = list_days.filter((day: DayIntake) => day.date >= start && day.date < end);
            list_points.push({ start, days: list_step.length, ...FoodStats.average(list_step) });
        }
        return list_points;
    }
}
