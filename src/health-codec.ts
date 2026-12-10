import { Wire } from "@rollrook-ai/sdk";
import type { JsonValue } from "@rollrook-ai/sdk";
import type { CustomExercise } from "./exercise-library.js";
import { ExerciseLibrary } from "./exercise-library.js";
import type { FoodItem, Meal, MealChanges } from "./food-model.js";
import { FoodModel } from "./food-model.js";
import { HealthError } from "./health-error.js";
import type { EntrySource, HealthDocument, HealthOp, Measurement, TrashEntry } from "./health-model.js";
import type { SleepChanges, SleepEntry } from "./sleep-model.js";
import type { Session, SessionChanges, SessionExercise, WorkSet } from "./workout-model.js";
import { WorkoutModel } from "./workout-model.js";

/**
 * Reads the health document and its changes from JSON, from the file or
 * from another page, checking each field; and writes them as JSON.
 */
export class HealthCodec {
    static readonly LIST_SOURCES: readonly EntrySource[] = ["manual", "assistant"];

    /**
     * @param value - any of the plugin's records
     * @returns it as a JSON value, for the file or a broadcast
     */
    static json(value: unknown): JsonValue {
        const copy: unknown = JSON.parse(JSON.stringify(value ?? null));
        if (!Wire.is_json(copy)) {
            throw new HealthError("the value is not JSON");
        }
        return copy;
    }

    /**
     * @param raw - a parsed `health.json` of the current version
     * @returns the document
     * @throws HealthError when it is not one
     */
    static document(raw: unknown): HealthDocument {
        const record = HealthCodec.record(raw, "the health document");
        return {
            version: HealthCodec.number(record, "version"),
            revision: HealthCodec.number(record, "revision"),
            list_sessions: HealthCodec.list(record, "list_sessions").map((item: unknown) => HealthCodec.session(item)),
            list_exercises: HealthCodec.list(record, "list_exercises").map((item: unknown) => HealthCodec.custom_exercise(item)),
            list_sleep: HealthCodec.list(record, "list_sleep").map((item: unknown) => HealthCodec.sleep(item)),
            list_meals: HealthCodec.list(record, "list_meals").map((item: unknown) => HealthCodec.meal(item)),
            list_measurements: HealthCodec.list(record, "list_measurements").map((item: unknown) => HealthCodec.measurement(item)),
            list_trash: HealthCodec.list(record, "list_trash").map((item: unknown) => HealthCodec.trash_entry(item)),
        };
    }

    /**
     * @param raw - a change sent by a view
     * @returns the change
     * @throws HealthError when it is not one
     */
    static op(raw: unknown): HealthOp {
        const record = HealthCodec.record(raw, "a change");
        switch (record["kind"]) {
            case "add_session":
                return { kind: "add_session", session: HealthCodec.session(record["session"]) };
            case "update_session":
                return { kind: "update_session", id: HealthCodec.string(record, "id"), changes: HealthCodec.session_changes(record["changes"]) };
            case "delete_sessions":
                return { kind: "delete_sessions", list_ids: HealthCodec.strings(record, "list_ids"), trash_id: HealthCodec.string(record, "trash_id") };
            case "add_exercise":
                return { kind: "add_exercise", exercise: HealthCodec.custom_exercise(record["exercise"]) };
            case "add_sleep":
                return { kind: "add_sleep", entry: HealthCodec.sleep(record["entry"]) };
            case "update_sleep":
                return { kind: "update_sleep", id: HealthCodec.string(record, "id"), changes: HealthCodec.sleep_changes(record["changes"]) };
            case "delete_sleep":
                return { kind: "delete_sleep", id: HealthCodec.string(record, "id"), trash_id: HealthCodec.string(record, "trash_id") };
            case "add_meal":
                return { kind: "add_meal", meal: HealthCodec.meal(record["meal"]) };
            case "update_meal":
                return { kind: "update_meal", id: HealthCodec.string(record, "id"), changes: HealthCodec.meal_changes(record["changes"]) };
            case "delete_meal":
                return { kind: "delete_meal", id: HealthCodec.string(record, "id"), trash_id: HealthCodec.string(record, "trash_id") };
            case "restore":
                return { kind: "restore", trash_id: HealthCodec.string(record, "trash_id") };
            case "import":
                return { kind: "import", document: HealthCodec.document(record["document"]) };
            default:
                throw new HealthError(`${String(record["kind"])} is not a change`);
        }
    }

    /**
     * @param raw - a workout
     * @returns the workout
     */
    static session(raw: unknown): Session {
        const record = HealthCodec.record(raw, "a workout");
        return {
            id: HealthCodec.string(record, "id"),
            date: HealthCodec.string(record, "date"),
            started_at: HealthCodec.nullable_string(record, "started_at"),
            title: HealthCodec.string(record, "title", ""),
            duration_min: HealthCodec.nullable_number(record, "duration_min"),
            note: HealthCodec.string(record, "note", ""),
            list_exercises: HealthCodec.list(record, "list_exercises").map((item: unknown) => HealthCodec.session_exercise(item)),
            source: HealthCodec.one_of(record, "source", HealthCodec.LIST_SOURCES),
            created_at: HealthCodec.string(record, "created_at"),
            updated_at: HealthCodec.string(record, "updated_at"),
        };
    }

    /**
     * @param raw - an exercise of a workout
     * @returns the exercise
     */
    static session_exercise(raw: unknown): SessionExercise {
        const record = HealthCodec.record(raw, "an exercise of a workout");
        return {
            id: HealthCodec.string(record, "id"),
            exercise_id: HealthCodec.string(record, "exercise_id"),
            note: HealthCodec.string(record, "note", ""),
            list_sets: HealthCodec.list(record, "list_sets").map((item: unknown) => HealthCodec.work_set(item)),
        };
    }

    /**
     * @param raw - a set
     * @returns the set
     */
    static work_set(raw: unknown): WorkSet {
        const record = HealthCodec.record(raw, "a set");
        return WorkoutModel.check_set({
            reps: HealthCodec.number(record, "reps"),
            weight_kg: HealthCodec.nullable_number(record, "weight_kg"),
            rir: HealthCodec.nullable_number(record, "rir"),
            kind: HealthCodec.one_of(record, "kind", ["work", "warmup"] as const),
            duration_min: HealthCodec.nullable_number(record, "duration_min"),
            distance_km: HealthCodec.nullable_number(record, "distance_km"),
        });
    }

    /**
     * @param raw - an exercise the user added
     * @returns the exercise
     */
    static custom_exercise(raw: unknown): CustomExercise {
        const record = HealthCodec.record(raw, "an exercise");
        return {
            id: HealthCodec.string(record, "id"),
            name: HealthCodec.string(record, "name"),
            body_part: ExerciseLibrary.body_part(HealthCodec.string(record, "body_part")),
            equipment: HealthCodec.string(record, "equipment", ""),
            target: HealthCodec.string(record, "target", ""),
        };
    }

    /**
     * @param raw - a night
     * @returns the night
     */
    static sleep(raw: unknown): SleepEntry {
        const record = HealthCodec.record(raw, "a night");
        return {
            id: HealthCodec.string(record, "id"),
            date: HealthCodec.string(record, "date"),
            bed_at: HealthCodec.nullable_string(record, "bed_at"),
            wake_at: HealthCodec.nullable_string(record, "wake_at"),
            duration_min: HealthCodec.number(record, "duration_min"),
            quality: HealthCodec.nullable_number(record, "quality"),
            note: HealthCodec.string(record, "note", ""),
            source: HealthCodec.one_of(record, "source", HealthCodec.LIST_SOURCES),
            created_at: HealthCodec.string(record, "created_at"),
            updated_at: HealthCodec.string(record, "updated_at"),
        };
    }

    /**
     * @param raw - a meal
     * @returns the meal
     */
    static meal(raw: unknown): Meal {
        const record = HealthCodec.record(raw, "a meal");
        return {
            id: HealthCodec.string(record, "id"),
            date: HealthCodec.string(record, "date"),
            time: HealthCodec.nullable_string(record, "time"),
            kind: HealthCodec.one_of(record, "kind", FoodModel.LIST_KINDS),
            list_items: HealthCodec.list(record, "list_items").map((item: unknown) => HealthCodec.food_item(item)),
            note: HealthCodec.string(record, "note", ""),
            photo_id: HealthCodec.nullable_string(record, "photo_id"),
            source: HealthCodec.one_of(record, "source", HealthCodec.LIST_SOURCES),
            created_at: HealthCodec.string(record, "created_at"),
            updated_at: HealthCodec.string(record, "updated_at"),
        };
    }

    /**
     * @param raw - a food of a meal
     * @returns the food
     */
    static food_item(raw: unknown): FoodItem {
        const record = HealthCodec.record(raw, "a food");
        return {
            name: HealthCodec.string(record, "name", ""),
            portion: HealthCodec.string(record, "portion", ""),
            kcal: HealthCodec.nullable_number(record, "kcal"),
            protein_g: HealthCodec.nullable_number(record, "protein_g"),
            carbs_g: HealthCodec.nullable_number(record, "carbs_g"),
            fat_g: HealthCodec.nullable_number(record, "fat_g"),
        };
    }

    /**
     * @param raw - a measurement
     * @returns the measurement
     */
    static measurement(raw: unknown): Measurement {
        const record = HealthCodec.record(raw, "a measurement");
        return {
            id: HealthCodec.string(record, "id"),
            date: HealthCodec.string(record, "date"),
            weight_kg: HealthCodec.nullable_number(record, "weight_kg"),
            body_fat_pct: HealthCodec.nullable_number(record, "body_fat_pct"),
            waist_cm: HealthCodec.nullable_number(record, "waist_cm"),
            chest_cm: HealthCodec.nullable_number(record, "chest_cm"),
            arm_cm: HealthCodec.nullable_number(record, "arm_cm"),
            thigh_cm: HealthCodec.nullable_number(record, "thigh_cm"),
            note: HealthCodec.string(record, "note", ""),
        };
    }

    private static trash_entry(raw: unknown): TrashEntry {
        const record = HealthCodec.record(raw, "a deletion");
        return {
            id: HealthCodec.string(record, "id"),
            deleted_at: HealthCodec.string(record, "deleted_at"),
            list_sessions: HealthCodec.list(record, "list_sessions").map((item: unknown) => HealthCodec.session(item)),
            list_sleep: HealthCodec.list(record, "list_sleep").map((item: unknown) => HealthCodec.sleep(item)),
            list_meals: HealthCodec.list(record, "list_meals").map((item: unknown) => HealthCodec.meal(item)),
        };
    }

    private static session_changes(raw: unknown): SessionChanges {
        const record = HealthCodec.record(raw, "a workout's changes");
        const changes: SessionChanges = {};
        for (const key of ["date", "title", "note"] as const) {
            if (record[key] !== undefined) {
                changes[key] = HealthCodec.string(record, key);
            }
        }
        if (record["started_at"] !== undefined) {
            changes.started_at = HealthCodec.nullable_string(record, "started_at");
        }
        if (record["duration_min"] !== undefined) {
            changes.duration_min = HealthCodec.nullable_number(record, "duration_min");
        }
        if (record["list_exercises"] !== undefined) {
            changes.list_exercises = HealthCodec.list(record, "list_exercises").map((item: unknown) => HealthCodec.session_exercise(item));
        }
        return changes;
    }

    private static sleep_changes(raw: unknown): SleepChanges {
        const record = HealthCodec.record(raw, "a night's changes");
        const changes: SleepChanges = {};
        for (const key of ["date", "note"] as const) {
            if (record[key] !== undefined) {
                changes[key] = HealthCodec.string(record, key);
            }
        }
        for (const key of ["bed_at", "wake_at"] as const) {
            if (record[key] !== undefined) {
                changes[key] = HealthCodec.nullable_string(record, key);
            }
        }
        if (record["duration_min"] !== undefined) {
            changes.duration_min = HealthCodec.number(record, "duration_min");
        }
        if (record["quality"] !== undefined) {
            changes.quality = HealthCodec.nullable_number(record, "quality");
        }
        return changes;
    }

    private static meal_changes(raw: unknown): MealChanges {
        const record = HealthCodec.record(raw, "a meal's changes");
        const changes: MealChanges = {};
        for (const key of ["date", "note"] as const) {
            if (record[key] !== undefined) {
                changes[key] = HealthCodec.string(record, key);
            }
        }
        if (record["time"] !== undefined) {
            changes.time = HealthCodec.nullable_string(record, "time");
        }
        if (record["photo_id"] !== undefined) {
            changes.photo_id = HealthCodec.nullable_string(record, "photo_id");
        }
        if (record["kind"] !== undefined) {
            changes.kind = HealthCodec.one_of(record, "kind", FoodModel.LIST_KINDS);
        }
        if (record["list_items"] !== undefined) {
            changes.list_items = HealthCodec.list(record, "list_items").map((item: unknown) => HealthCodec.food_item(item));
        }
        return changes;
    }

    private static record(raw: unknown, what: string): Record<string, unknown> {
        if (!Wire.is_record(raw)) {
            throw new HealthError(`${what} is not an object`);
        }
        return raw;
    }

    private static list(record: Record<string, unknown>, key: string): unknown[] {
        const value = record[key] ?? [];
        if (!Array.isArray(value)) {
            throw new HealthError(`${key} is not a list`);
        }
        return value;
    }

    private static string(record: Record<string, unknown>, key: string, fallback?: string): string {
        const value = record[key];
        if (typeof value === "string") {
            return value;
        }
        if (fallback !== undefined && (value === undefined || value === null)) {
            return fallback;
        }
        throw new HealthError(`${key} is not text`);
    }

    private static nullable_string(record: Record<string, unknown>, key: string): string | null {
        const value = record[key];
        if (value === null || value === undefined) {
            return null;
        }
        if (typeof value !== "string") {
            throw new HealthError(`${key} is not text`);
        }
        return value;
    }

    private static strings(record: Record<string, unknown>, key: string): string[] {
        return HealthCodec.list(record, key).filter((item: unknown): item is string => typeof item === "string");
    }

    private static number(record: Record<string, unknown>, key: string): number {
        const value = record[key];
        if (typeof value !== "number" || !Number.isFinite(value)) {
            throw new HealthError(`${key} is not a number`);
        }
        return value;
    }

    private static nullable_number(record: Record<string, unknown>, key: string): number | null {
        const value = record[key];
        if (value === null || value === undefined) {
            return null;
        }
        return HealthCodec.number(record, key);
    }

    private static one_of<T extends string>(record: Record<string, unknown>, key: string, list_allowed: readonly T[]): T {
        const value = record[key];
        const found = list_allowed.find((allowed: T) => allowed === value);
        if (found === undefined) {
            throw new HealthError(`${key} is not one of ${list_allowed.join(", ")}`);
        }
        return found;
    }
}
