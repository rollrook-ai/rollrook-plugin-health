import type { DayIntake } from "./food-stats.js";
import { FoodStats } from "./food-stats.js";
import type { HealthDocument } from "./health-model.js";
import { HealthModel } from "./health-model.js";
import { HealthTime } from "./health-time.js";
import type { SleepEntry } from "./sleep-model.js";
import { SleepStats } from "./sleep-stats.js";
import type { Session } from "./workout-model.js";
import { WorkoutStats } from "./workout-stats.js";

/** Today against the goals: the week's workouts, last night and today's eating. */
export interface TodayGlance {
    week_workouts: number;
    last_night: SleepEntry | undefined;
    today: DayIntake;
}

/** Training, sleep and eating over the last week beside the last four, for advice. */
export interface RecentHealth {
    today: string;
    training: {
        workouts_7d: number;
        workouts_per_week_28d: number;
        work_sets_7d: number;
        volume_kg_7d: number;
        volume_kg_per_week_28d: number;
        /** The last week's volume over the weekly average of the last four; null without that history. */
        load_ratio: number | null;
        days_since_last: number | null;
    };
    sleep: {
        nights_7d: number;
        avg_min_7d: number | null;
        avg_min_28d: number | null;
        nights_on_goal_7d: number;
        bed_spread_min_7d: number | null;
        /** The average of the nights ending on a day with a workout, over the last four weeks. */
        avg_min_before_training_28d: number | null;
        avg_min_before_rest_28d: number | null;
    };
    food: {
        days_7d: number;
        avg_kcal_7d: number | null;
        avg_protein_g_7d: number | null;
        avg_protein_g_training_days_28d: number | null;
        avg_protein_g_rest_days_28d: number | null;
    };
    days_logged_28d: {
        training: number;
        sleep: number;
        food: number;
    };
}

/**
 * The numbers that cross training, sleep and food: today at a glance, and
 * the recent weeks the assistant's advice rests on.
 */
export class HealthStats {
    static readonly RECENT_DAYS = 7;

    static readonly HISTORY_DAYS = 28;

    static readonly WEEKS_IN_HISTORY = HealthStats.HISTORY_DAYS / HealthStats.RECENT_DAYS;

    /**
     * @param document - the document
     * @param now - the current moment
     * @returns the week's workouts, last night, and today's meals added up
     */
    static glance(document: HealthDocument, now: Date): TodayGlance {
        const today = HealthTime.date_key(now);
        const week = HealthTime.period("week", now);
        return {
            week_workouts: new Set(document.list_sessions.filter((session: Session) => HealthTime.contains(week, session.date)).map((session: Session) => session.date)).size,
            last_night: HealthModel.sleep_on(document, today),
            today: FoodStats.day(document, today),
        };
    }

    /**
     * @param document - the document
     * @param now - the current moment
     * @param sleep_goal_min - the time asleep aimed for
     * @returns the last week beside the last four weeks
     */
    static recent(document: HealthDocument, now: Date, sleep_goal_min: number): RecentHealth {
        const today = HealthTime.date_key(now);
        const week_from = HealthTime.shift_key(today, 1 - HealthStats.RECENT_DAYS);
        const history_from = HealthTime.shift_key(today, 1 - HealthStats.HISTORY_DAYS);
        const in_week = (date: string): boolean => date >= week_from && date <= today;
        const in_history = (date: string): boolean => date >= history_from && date <= today;
        const list_week_sessions = document.list_sessions.filter((session: Session) => in_week(session.date));
        const list_history_sessions = document.list_sessions.filter((session: Session) => in_history(session.date));
        const set_training_days = new Set(list_history_sessions.map((session: Session) => session.date));
        const volume_week = HealthStats.sum(list_week_sessions.map((session: Session) => WorkoutStats.session_volume(session)));
        const volume_history = HealthStats.sum(list_history_sessions.map((session: Session) => WorkoutStats.session_volume(session)));
        const earliest = document.list_sessions.reduce((first: string | null, session: Session) => first === null || session.date < first ? session.date : first, null);
        const has_history = earliest !== null && earliest <= history_from;
        const last_date = document.list_sessions.reduce((last: string | null, session: Session) => session.date <= today && (last === null || session.date > last) ? session.date : last, null);
        const list_week_nights = document.list_sleep.filter((entry: SleepEntry) => in_week(entry.date));
        const list_history_nights = document.list_sleep.filter((entry: SleepEntry) => in_history(entry.date));
        const list_week_days = HealthStats.food_days(document, week_from, today);
        const list_history_days = HealthStats.food_days(document, history_from, today);
        const weekly_volume = volume_history / HealthStats.WEEKS_IN_HISTORY;
        return {
            today,
            training: {
                workouts_7d: list_week_sessions.length,
                workouts_per_week_28d: Math.round((list_history_sessions.length / HealthStats.WEEKS_IN_HISTORY) * 10) / 10,
                work_sets_7d: list_week_sessions.reduce((sum: number, session: Session) => sum + WorkoutStats.session_sets(session), 0),
                volume_kg_7d: Math.round(volume_week),
                volume_kg_per_week_28d: Math.round(weekly_volume),
                load_ratio: has_history && weekly_volume > 0 ? Math.round((volume_week / weekly_volume) * 100) / 100 : null,
                days_since_last: last_date === null ? null : HealthTime.days_between(today, last_date),
            },
            sleep: {
                nights_7d: list_week_nights.length,
                avg_min_7d: HealthStats.mean(list_week_nights.map((entry: SleepEntry) => entry.duration_min)),
                avg_min_28d: HealthStats.mean(list_history_nights.map((entry: SleepEntry) => entry.duration_min)),
                nights_on_goal_7d: list_week_nights.filter((entry: SleepEntry) => entry.duration_min >= sleep_goal_min).length,
                bed_spread_min_7d: HealthStats.whole(SleepStats.spread(list_week_nights.flatMap((entry: SleepEntry) => entry.bed_at === null ? [] : [SleepStats.offset(entry, entry.bed_at)]))),
                avg_min_before_training_28d: HealthStats.mean(list_history_nights.filter((entry: SleepEntry) => set_training_days.has(entry.date)).map((entry: SleepEntry) => entry.duration_min)),
                avg_min_before_rest_28d: HealthStats.mean(list_history_nights.filter((entry: SleepEntry) => !set_training_days.has(entry.date)).map((entry: SleepEntry) => entry.duration_min)),
            },
            food: {
                days_7d: list_week_days.length,
                avg_kcal_7d: FoodStats.average(list_week_days).kcal,
                avg_protein_g_7d: FoodStats.average(list_week_days).protein_g,
                avg_protein_g_training_days_28d: FoodStats.average(list_history_days.filter((day: DayIntake) => set_training_days.has(day.date))).protein_g,
                avg_protein_g_rest_days_28d: FoodStats.average(list_history_days.filter((day: DayIntake) => !set_training_days.has(day.date))).protein_g,
            },
            days_logged_28d: {
                training: set_training_days.size,
                sleep: list_history_nights.length,
                food: list_history_days.length,
            },
        };
    }

    private static food_days(document: HealthDocument, from: string, to: string): DayIntake[] {
        const set_dates = new Set(document.list_meals.filter((meal) => meal.date >= from && meal.date <= to).map((meal) => meal.date));
        return [...set_dates].sort().map((date: string) => FoodStats.day(document, date));
    }

    private static sum(list_values: readonly number[]): number {
        return list_values.reduce((sum: number, value: number) => sum + value, 0);
    }

    private static mean(list_values: readonly number[]): number | null {
        return HealthStats.whole(SleepStats.mean(list_values));
    }

    private static whole(value: number | null): number | null {
        return value === null ? null : Math.round(value);
    }
}
