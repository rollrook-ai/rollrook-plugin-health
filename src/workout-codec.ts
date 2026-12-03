import { Wire } from "@rollrook-ai/sdk";
import type { JsonValue } from "@rollrook-ai/sdk";
import type { CustomExercise } from "./exercise-library.js";
import { ExerciseLibrary } from "./exercise-library.js";
import { WorkoutError } from "./workout-error.js";
import type {
    Measurement,
    MeasurementChanges,
    Session,
    SessionChanges,
    SessionExercise,
    SessionSource,
    Template,
    TemplateChanges,
    TemplateItem,
    TrashEntry,
    WorkoutDocument,
    WorkoutOp,
    WorkSet,
} from "./workout-model.js";
import { WorkoutModel } from "./workout-model.js";

/**
 * Reads the workout document and its changes from JSON, from the file or
 * from another page, checking each field; and writes them as JSON.
 */
export class WorkoutCodec {
    static readonly LIST_SOURCES: readonly SessionSource[] = ["manual", "assistant"];

    static readonly LIST_MEASURES = ["weight_kg", "body_fat_pct", "waist_cm", "chest_cm", "arm_cm", "thigh_cm"] as const;

    /**
     * @param value - any of the plugin's records
     * @returns it as a JSON value, for the file or a broadcast
     */
    static json(value: unknown): JsonValue {
        const copy: unknown = JSON.parse(JSON.stringify(value ?? null));
        if (!Wire.is_json(copy)) {
            throw new WorkoutError("the value is not JSON");
        }
        return copy;
    }

    /**
     * @param raw - a parsed `workout.json` of the current version
     * @returns the document
     * @throws WorkoutError when it is not one
     */
    static document(raw: unknown): WorkoutDocument {
        const record = WorkoutCodec.record(raw, "the workout document");
        return {
            version: WorkoutCodec.number(record, "version"),
            revision: WorkoutCodec.number(record, "revision"),
            list_sessions: WorkoutCodec.list(record, "list_sessions").map((item: unknown) => WorkoutCodec.session(item)),
            list_templates: WorkoutCodec.list(record, "list_templates").map((item: unknown) => WorkoutCodec.template(item)),
            list_exercises: WorkoutCodec.list(record, "list_exercises").map((item: unknown) => WorkoutCodec.custom_exercise(item)),
            list_measurements: WorkoutCodec.list(record, "list_measurements").map((item: unknown) => WorkoutCodec.measurement(item)),
            list_trash: WorkoutCodec.list(record, "list_trash").map((item: unknown) => WorkoutCodec.trash_entry(item)),
        };
    }

    /**
     * @param raw - a change sent by a view
     * @returns the change
     * @throws WorkoutError when it is not one
     */
    static op(raw: unknown): WorkoutOp {
        const record = WorkoutCodec.record(raw, "a change");
        switch (record["kind"]) {
            case "add_session":
                return { kind: "add_session", session: WorkoutCodec.session(record["session"]) };
            case "update_session":
                return { kind: "update_session", id: WorkoutCodec.string(record, "id"), changes: WorkoutCodec.session_changes(record["changes"]) };
            case "delete_sessions":
                return { kind: "delete_sessions", list_ids: WorkoutCodec.strings(record, "list_ids"), trash_id: WorkoutCodec.string(record, "trash_id") };
            case "add_template":
                return { kind: "add_template", template: WorkoutCodec.template(record["template"]) };
            case "update_template":
                return { kind: "update_template", id: WorkoutCodec.string(record, "id"), changes: WorkoutCodec.template_changes(record["changes"]) };
            case "delete_template":
                return { kind: "delete_template", id: WorkoutCodec.string(record, "id"), trash_id: WorkoutCodec.string(record, "trash_id") };
            case "add_exercise":
                return { kind: "add_exercise", exercise: WorkoutCodec.custom_exercise(record["exercise"]) };
            case "add_measurement":
                return { kind: "add_measurement", measurement: WorkoutCodec.measurement(record["measurement"]) };
            case "update_measurement":
                return { kind: "update_measurement", id: WorkoutCodec.string(record, "id"), changes: WorkoutCodec.measurement_changes(record["changes"]) };
            case "delete_measurement":
                return { kind: "delete_measurement", id: WorkoutCodec.string(record, "id"), trash_id: WorkoutCodec.string(record, "trash_id") };
            case "restore":
                return { kind: "restore", trash_id: WorkoutCodec.string(record, "trash_id") };
            default:
                throw new WorkoutError(`${String(record["kind"])} is not a change`);
        }
    }

    /**
     * @param raw - a workout
     * @returns the workout
     */
    static session(raw: unknown): Session {
        const record = WorkoutCodec.record(raw, "a workout");
        return {
            id: WorkoutCodec.string(record, "id"),
            date: WorkoutCodec.string(record, "date"),
            started_at: WorkoutCodec.nullable_string(record, "started_at"),
            title: WorkoutCodec.string(record, "title", ""),
            duration_min: WorkoutCodec.nullable_number(record, "duration_min"),
            note: WorkoutCodec.string(record, "note", ""),
            template_id: WorkoutCodec.nullable_string(record, "template_id"),
            list_exercises: WorkoutCodec.list(record, "list_exercises").map((item: unknown) => WorkoutCodec.session_exercise(item)),
            source: WorkoutCodec.one_of(record, "source", WorkoutCodec.LIST_SOURCES),
            created_at: WorkoutCodec.string(record, "created_at"),
            updated_at: WorkoutCodec.string(record, "updated_at"),
        };
    }

    /**
     * @param raw - an exercise of a workout
     * @returns the exercise
     */
    static session_exercise(raw: unknown): SessionExercise {
        const record = WorkoutCodec.record(raw, "an exercise of a workout");
        return {
            id: WorkoutCodec.string(record, "id"),
            exercise_id: WorkoutCodec.string(record, "exercise_id"),
            note: WorkoutCodec.string(record, "note", ""),
            list_sets: WorkoutCodec.list(record, "list_sets").map((item: unknown) => WorkoutCodec.work_set(item)),
        };
    }

    /**
     * @param raw - a set
     * @returns the set
     */
    static work_set(raw: unknown): WorkSet {
        const record = WorkoutCodec.record(raw, "a set");
        return WorkoutModel.check_set({
            reps: WorkoutCodec.number(record, "reps"),
            weight_kg: WorkoutCodec.nullable_number(record, "weight_kg"),
            rir: WorkoutCodec.nullable_number(record, "rir"),
            kind: WorkoutCodec.one_of(record, "kind", ["work", "warmup"] as const),
        });
    }

    /**
     * @param raw - a template
     * @returns the template
     */
    static template(raw: unknown): Template {
        const record = WorkoutCodec.record(raw, "a template");
        return {
            id: WorkoutCodec.string(record, "id"),
            name: WorkoutCodec.string(record, "name"),
            note: WorkoutCodec.string(record, "note", ""),
            color: WorkoutCodec.string(record, "color"),
            list_items: WorkoutCodec.list(record, "list_items").map((item: unknown) => WorkoutCodec.template_item(item)),
            created_at: WorkoutCodec.string(record, "created_at"),
            updated_at: WorkoutCodec.string(record, "updated_at"),
        };
    }

    /**
     * @param raw - an exercise the user added
     * @returns the exercise
     */
    static custom_exercise(raw: unknown): CustomExercise {
        const record = WorkoutCodec.record(raw, "an exercise");
        return {
            id: WorkoutCodec.string(record, "id"),
            name: WorkoutCodec.string(record, "name"),
            body_part: ExerciseLibrary.body_part(WorkoutCodec.string(record, "body_part")),
            equipment: WorkoutCodec.string(record, "equipment", ""),
            target: WorkoutCodec.string(record, "target", ""),
        };
    }

    /**
     * @param raw - a measurement
     * @returns the measurement
     */
    static measurement(raw: unknown): Measurement {
        const record = WorkoutCodec.record(raw, "a measurement");
        return {
            id: WorkoutCodec.string(record, "id"),
            date: WorkoutCodec.string(record, "date"),
            weight_kg: WorkoutCodec.nullable_number(record, "weight_kg"),
            body_fat_pct: WorkoutCodec.nullable_number(record, "body_fat_pct"),
            waist_cm: WorkoutCodec.nullable_number(record, "waist_cm"),
            chest_cm: WorkoutCodec.nullable_number(record, "chest_cm"),
            arm_cm: WorkoutCodec.nullable_number(record, "arm_cm"),
            thigh_cm: WorkoutCodec.nullable_number(record, "thigh_cm"),
            note: WorkoutCodec.string(record, "note", ""),
        };
    }

    private static template_item(raw: unknown): TemplateItem {
        const record = WorkoutCodec.record(raw, "an exercise of a template");
        return {
            exercise_id: WorkoutCodec.string(record, "exercise_id"),
            sets: WorkoutCodec.number(record, "sets"),
            reps: WorkoutCodec.number(record, "reps"),
            weight_kg: WorkoutCodec.nullable_number(record, "weight_kg"),
            rest_s: WorkoutCodec.nullable_number(record, "rest_s"),
        };
    }

    private static trash_entry(raw: unknown): TrashEntry {
        const record = WorkoutCodec.record(raw, "a deletion");
        return {
            id: WorkoutCodec.string(record, "id"),
            deleted_at: WorkoutCodec.string(record, "deleted_at"),
            list_sessions: WorkoutCodec.list(record, "list_sessions").map((item: unknown) => WorkoutCodec.session(item)),
            list_templates: WorkoutCodec.list(record, "list_templates").map((item: unknown) => WorkoutCodec.template(item)),
            list_measurements: WorkoutCodec.list(record, "list_measurements").map((item: unknown) => WorkoutCodec.measurement(item)),
        };
    }

    private static session_changes(raw: unknown): SessionChanges {
        const record = WorkoutCodec.record(raw, "a workout's changes");
        const changes: SessionChanges = {};
        for (const key of ["date", "title", "note"] as const) {
            if (record[key] !== undefined) {
                changes[key] = WorkoutCodec.string(record, key);
            }
        }
        for (const key of ["started_at", "template_id"] as const) {
            if (record[key] !== undefined) {
                changes[key] = WorkoutCodec.nullable_string(record, key);
            }
        }
        if (record["duration_min"] !== undefined) {
            changes.duration_min = WorkoutCodec.nullable_number(record, "duration_min");
        }
        if (record["list_exercises"] !== undefined) {
            changes.list_exercises = WorkoutCodec.list(record, "list_exercises").map((item: unknown) => WorkoutCodec.session_exercise(item));
        }
        return changes;
    }

    private static template_changes(raw: unknown): TemplateChanges {
        const record = WorkoutCodec.record(raw, "a template's changes");
        const changes: TemplateChanges = {};
        for (const key of ["name", "note", "color"] as const) {
            if (record[key] !== undefined) {
                changes[key] = WorkoutCodec.string(record, key);
            }
        }
        if (record["list_items"] !== undefined) {
            changes.list_items = WorkoutCodec.list(record, "list_items").map((item: unknown) => WorkoutCodec.template_item(item));
        }
        return changes;
    }

    private static measurement_changes(raw: unknown): MeasurementChanges {
        const record = WorkoutCodec.record(raw, "a measurement's changes");
        const changes: MeasurementChanges = {};
        if (record["date"] !== undefined) {
            changes.date = WorkoutCodec.string(record, "date");
        }
        if (record["note"] !== undefined) {
            changes.note = WorkoutCodec.string(record, "note");
        }
        for (const key of WorkoutCodec.LIST_MEASURES) {
            if (record[key] !== undefined) {
                changes[key] = WorkoutCodec.nullable_number(record, key);
            }
        }
        return changes;
    }

    private static record(raw: unknown, what: string): Record<string, unknown> {
        if (!Wire.is_record(raw)) {
            throw new WorkoutError(`${what} is not an object`);
        }
        return raw;
    }

    private static list(record: Record<string, unknown>, key: string): unknown[] {
        const value = record[key] ?? [];
        if (!Array.isArray(value)) {
            throw new WorkoutError(`${key} is not a list`);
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
        throw new WorkoutError(`${key} is not text`);
    }

    private static nullable_string(record: Record<string, unknown>, key: string): string | null {
        const value = record[key];
        if (value === null || value === undefined) {
            return null;
        }
        if (typeof value !== "string") {
            throw new WorkoutError(`${key} is not text`);
        }
        return value;
    }

    private static strings(record: Record<string, unknown>, key: string): string[] {
        return WorkoutCodec.list(record, key).filter((item: unknown): item is string => typeof item === "string");
    }

    private static number(record: Record<string, unknown>, key: string): number {
        const value = record[key];
        if (typeof value !== "number" || !Number.isFinite(value)) {
            throw new WorkoutError(`${key} is not a number`);
        }
        return value;
    }

    private static nullable_number(record: Record<string, unknown>, key: string): number | null {
        const value = record[key];
        if (value === null || value === undefined) {
            return null;
        }
        return WorkoutCodec.number(record, key);
    }

    private static one_of<T extends string>(record: Record<string, unknown>, key: string, list_allowed: readonly T[]): T {
        const value = record[key];
        const found = list_allowed.find((allowed: T) => allowed === value);
        if (found === undefined) {
            throw new WorkoutError(`${key} is not one of ${list_allowed.join(", ")}`);
        }
        return found;
    }
}
