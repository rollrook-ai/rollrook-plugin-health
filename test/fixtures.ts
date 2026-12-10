import type { FoodItem, Meal } from "../src/food-model.js";
import type { HealthDocument, HealthOp } from "../src/health-model.js";
import { HealthModel } from "../src/health-model.js";
import type { SleepEntry } from "../src/sleep-model.js";
import type { Session, SessionExercise, WorkSet } from "../src/workout-model.js";

/** A moment in Singapore, where the tests run: Sunday, December 27, 2026, 19:40. */
export const NOW = new Date("2026-12-27T19:40:00+08:00");

/**
 * @param list_ops - changes to apply to a new document, in order
 * @returns the document they make
 */
export function build(list_ops: HealthOp[]): HealthDocument {
    return list_ops.reduce((document: HealthDocument, op: HealthOp) => HealthModel.apply(document, op, NOW), HealthModel.empty());
}

/**
 * @param count - how many sets
 * @param reps - reps in each
 * @param weight_kg - the load, or null for bodyweight
 * @returns that many identical work sets
 */
export function sets(count: number, reps: number, weight_kg: number | null): WorkSet[] {
    return Array.from({ length: count }, () => ({ reps, weight_kg, rir: null, kind: "work" as const, duration_min: null, distance_km: null }));
}

/**
 * @param duration_min - its minutes, or null
 * @param distance_km - its kilometres, or null
 * @returns a cardio work set
 */
export function cardio_set(duration_min: number | null, distance_km: number | null): WorkSet {
    return { reps: 0, weight_kg: null, rir: null, kind: "work", duration_min, distance_km };
}

/**
 * @param value - a value that must be there
 * @returns it
 * @throws Error when it is absent
 */
export function present<T>(value: T | undefined): T {
    if (value === undefined) {
        throw new Error("expected a value");
    }
    return value;
}

/**
 * @param exercise_id - the library id
 * @param list_sets - its sets
 * @returns one exercise of a workout
 */
export function item(exercise_id: string, list_sets: WorkSet[]): SessionExercise {
    return { id: `item-${exercise_id}-${list_sets.length}`, exercise_id, note: "", list_sets };
}

/**
 * @param id - the workout's id
 * @param date - its day
 * @param list_exercises - what was done
 * @returns a workout made up for the tests
 */
export function session(id: string, date: string, list_exercises: SessionExercise[]): Session {
    return {
        id,
        date,
        started_at: null,
        title: "",
        duration_min: null,
        note: "",
        list_exercises,
        source: "manual",
        created_at: `${date}T18:00:00+08:00`,
        updated_at: `${date}T18:00:00+08:00`,
    };
}

/**
 * @param id - the night's id
 * @param date - the day woken up
 * @param bed - HH:MM on the evening before
 * @param wake - HH:MM on the day
 * @param duration_min - the time asleep
 * @returns a night made up for the tests
 */
export function night(id: string, date: string, bed: string, wake: string, duration_min: number): SleepEntry {
    const evening = new Date(`${date}T12:00:00+08:00`);
    evening.setDate(evening.getDate() - 1);
    const evening_key = `${evening.getFullYear()}-${String(evening.getMonth() + 1).padStart(2, "0")}-${String(evening.getDate()).padStart(2, "0")}`;
    return {
        id,
        date,
        bed_at: `${bed < "12:00" ? date : evening_key}T${bed}`,
        wake_at: `${date}T${wake}`,
        duration_min,
        quality: null,
        note: "",
        source: "manual",
        created_at: `${date}T08:00:00+08:00`,
        updated_at: `${date}T08:00:00+08:00`,
    };
}

/**
 * @param id - the meal's id
 * @param date - its day
 * @param list_items - its foods
 * @returns a lunch made up for the tests
 */
export function meal(id: string, date: string, list_items: FoodItem[]): Meal {
    return {
        id,
        date,
        time: "12:30",
        kind: "lunch",
        list_items,
        note: "",
        photo_id: null,
        source: "manual",
        created_at: `${date}T12:30:00+08:00`,
        updated_at: `${date}T12:30:00+08:00`,
    };
}

/**
 * @param name - the food
 * @param kcal - its calories, or null
 * @param protein_g - its protein, or null
 * @returns a food with only those numbers known
 */
export function food(name: string, kcal: number | null, protein_g: number | null): FoodItem {
    return { name, portion: "", kcal, protein_g, carbs_g: null, fat_g: null };
}

/**
 * @returns three bench days that go up, flat, and to a new best, a squat day, four nights and three days of meals
 */
export function sample(): HealthDocument {
    return build([
        { kind: "add_session", session: session("w1", "2026-12-07", [item("0025", sets(3, 5, 80)), item("0652", sets(3, 8, null))]) },
        { kind: "add_session", session: session("w2", "2026-12-14", [item("0025", sets(3, 5, 82.5)), item("0652", sets(3, 9, null))]) },
        { kind: "add_session", session: session("w3", "2026-12-21", [item("0025", sets(3, 5, 82.5))]) },
        { kind: "add_session", session: session("w4", "2026-12-24", [item("0043", sets(4, 6, 100))]) },
        { kind: "add_sleep", entry: night("s1", "2026-12-21", "23:00", "07:00", 450) },
        { kind: "add_sleep", entry: night("s2", "2026-12-22", "23:30", "07:00", 420) },
        { kind: "add_sleep", entry: night("s3", "2026-12-24", "00:30", "07:00", 360) },
        { kind: "add_sleep", entry: night("s4", "2026-12-27", "22:30", "07:30", 510) },
        { kind: "add_meal", meal: meal("m1", "2026-12-24", [food("chicken rice", 620, 36), food("tea", null, null)]) },
        { kind: "add_meal", meal: { ...meal("m2", "2026-12-24", [food("steak", 700, 60)]), time: "19:00", kind: "dinner" } },
        { kind: "add_meal", meal: meal("m3", "2026-12-25", [{ name: "eggs", portion: "3", kcal: null, protein_g: 19, carbs_g: 1, fat_g: 15 }]) },
        { kind: "add_meal", meal: meal("m4", "2026-12-27", [food("noodles", 560, 30)]) },
    ]);
}
