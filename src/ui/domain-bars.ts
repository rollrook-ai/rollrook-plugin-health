import { FoodModel } from "../food-model.js";
import type { FoodPoint } from "../food-stats.js";
import { HealthTime } from "../health-time.js";
import type { SleepPoint } from "../sleep-stats.js";
import { Weight } from "../weight.js";
import type { StatsPoint } from "../workout-stats.js";
import type { CapsuleBar } from "./charts.js";
import type { HealthBoard } from "./health-board.js";

/**
 * Each domain's capsule bars for the board's period, one a day: training
 * volume, time asleep, and calories stacked by macronutrient, with the
 * goal line each draws.
 */
export class DomainBars {
    /** The days of a month whose number labels the axis. */
    static readonly SET_MONTH_TICKS = new Set([1, 8, 15, 22, 29]);

    /** Calories the macronutrients leave unexplained show as their own part only above this share of the day. */
    static readonly OTHER_SHARE = 0.05;

    /**
     * @param board - the page's board
     * @returns a bar a day of the period's training volume
     */
    static workout(board: HealthBoard): CapsuleBar[] {
        const unit = board.weight_unit;
        return board.workout_summary.list_points.map((point: StatsPoint) => ({
            key: point.start,
            label: DomainBars.label(board, point.start),
            list_segments: [{ value: point.volume > 0 ? point.volume : point.sessions > 0 ? 1 : 0, class_name: "is-workout" }],
            list_tip: point.sessions === 0
                ? [DomainBars.day(point.start), "Rest day"]
                : [DomainBars.day(point.start), `${point.sessions === 1 ? "1 workout" : `${point.sessions} workouts`}`, Weight.volume(point.volume, unit)],
            is_selected: point.start === board.day,
        }));
    }

    /**
     * @param board - the page's board
     * @returns a bar a night of the period's time asleep
     */
    static sleep(board: HealthBoard): CapsuleBar[] {
        const goal_min = board.goals.sleep_min;
        return board.sleep_summary.list_points.map((point: SleepPoint) => ({
            key: point.start,
            label: DomainBars.label(board, point.start),
            list_segments: [{ value: point.duration_min ?? 0, class_name: (point.duration_min ?? 0) >= goal_min ? "is-sleep" : "is-sleep is-short" }],
            list_tip: point.duration_min === null
                ? [DomainBars.day(point.start), "No night logged"]
                : [DomainBars.day(point.start), HealthTime.duration_text(point.duration_min)],
            is_selected: point.start === board.day,
        }));
    }

    /**
     * @param board - the page's board
     * @returns a bar a day of the period's calories, stacked by where they came from
     */
    static food(board: HealthBoard): CapsuleBar[] {
        return board.food_summary.list_points.map((point: FoodPoint) => {
            const protein = (point.protein_g ?? 0) * FoodModel.KCAL_PER_G_PROTEIN;
            const carbs = (point.carbs_g ?? 0) * FoodModel.KCAL_PER_G_CARBS;
            const fat = (point.fat_g ?? 0) * FoodModel.KCAL_PER_G_FAT;
            const unexplained = Math.max(0, (point.kcal ?? 0) - protein - carbs - fat);
            const other = unexplained > (point.kcal ?? 0) * DomainBars.OTHER_SHARE ? unexplained : 0;
            const list_tip = point.days === 0
                ? [DomainBars.day(point.start), "No meals logged"]
                : [
                    DomainBars.day(point.start),
                    point.kcal === null ? "Calories unknown" : `${Math.round(point.kcal).toLocaleString("en-GB")} kcal`,
                    `Protein ${DomainBars.grams(point.protein_g)} · Carbs ${DomainBars.grams(point.carbs_g)} · Fat ${DomainBars.grams(point.fat_g)}`,
                ];
            return {
                key: point.start,
                label: DomainBars.label(board, point.start),
                list_segments: [
                    { value: protein, class_name: "is-protein" },
                    { value: carbs, class_name: "is-carbs" },
                    { value: fat, class_name: "is-fat" },
                    { value: other, class_name: "is-other" },
                ],
                list_tip,
                is_selected: point.start === board.day,
            };
        });
    }

    /**
     * @param board - the page's board
     * @returns the calorie goal's line, or null without one
     */
    static food_goal(board: HealthBoard): { value: number; label: string } | null {
        const kcal = board.goals.kcal;
        return kcal === null ? null : { value: kcal, label: `${kcal.toLocaleString("en-GB")} kcal` };
    }

    /**
     * @param board - the page's board
     * @returns the sleep goal's line
     */
    static sleep_goal(board: HealthBoard): { value: number; label: string } {
        return { value: board.goals.sleep_min, label: HealthTime.duration_text(board.goals.sleep_min) };
    }

    /**
     * @param grams - grams, or null when unknown
     * @returns them written short: 112 g, or a dash
     */
    static grams(grams: number | null): string {
        return grams === null ? "–" : `${Math.round(grams)} g`;
    }

    private static label(board: HealthBoard, key: string): string {
        const date = HealthTime.day_start(key);
        if (board.unit === "week") {
            return date.toLocaleDateString("en-GB", { weekday: "short" });
        }
        return DomainBars.SET_MONTH_TICKS.has(date.getDate()) ? String(date.getDate()) : "";
    }

    private static day(key: string): string {
        return HealthTime.day_start(key).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
    }
}
