import type { CustomExercise } from "./exercise-library.js";
import { ExerciseLibrary } from "./exercise-library.js";
import { HealthError } from "./health-error.js";
import type { Meal, MealChanges } from "./food-model.js";
import { FoodModel } from "./food-model.js";
import type { SleepChanges, SleepEntry } from "./sleep-model.js";
import { SleepModel } from "./sleep-model.js";
import type { Session, SessionChanges } from "./workout-model.js";
import { WorkoutModel } from "./workout-model.js";

/** Who recorded an entry: the user in the views, or the assistant. */
export type EntrySource = "manual" | "assistant";

/** Body measurements on one day, carried over from the workout plugin's data and kept unchanged. */
export interface Measurement {
    id: string;
    /** YYYY-MM-DD. */
    date: string;
    weight_kg: number | null;
    body_fat_pct: number | null;
    waist_cm: number | null;
    chest_cm: number | null;
    arm_cm: number | null;
    thigh_cm: number | null;
    note: string;
}

/** What a deletion removed, kept so it can be put back. */
export interface TrashEntry {
    id: string;
    deleted_at: string;
    list_sessions: Session[];
    list_sleep: SleepEntry[];
    list_meals: Meal[];
}

/** Everything the plugin keeps, in `health.json`. */
export interface HealthDocument {
    version: number;
    /** Goes up by one with every change. */
    revision: number;
    list_sessions: Session[];
    list_exercises: CustomExercise[];
    list_sleep: SleepEntry[];
    list_meals: Meal[];
    list_measurements: Measurement[];
    list_trash: TrashEntry[];
}

/** A change to the document; ids are chosen by whoever makes it, so it applies the same everywhere. */
export type HealthOp =
    | { kind: "add_session"; session: Session }
    | { kind: "update_session"; id: string; changes: SessionChanges }
    | { kind: "delete_sessions"; list_ids: string[]; trash_id: string }
    | { kind: "add_exercise"; exercise: CustomExercise }
    | { kind: "add_sleep"; entry: SleepEntry }
    | { kind: "update_sleep"; id: string; changes: SleepChanges }
    | { kind: "delete_sleep"; id: string; trash_id: string }
    | { kind: "add_meal"; meal: Meal }
    | { kind: "update_meal"; id: string; changes: MealChanges }
    | { kind: "delete_meal"; id: string; trash_id: string }
    | { kind: "restore"; trash_id: string }
    | { kind: "import"; document: HealthDocument };

/**
 * The health document and the changes made to it: workouts with their
 * exercises and sets, the exercises the user added, nights of sleep, meals
 * and the trash. Every change goes through `apply`, which checks it with
 * the domain's rules and returns a new document.
 */
export class HealthModel {
    static readonly VERSION = 2;

    /** How many deletions the trash keeps. */
    static readonly TRASH_LIMIT = 50;

    /**
     * @returns a document with nothing in it
     */
    static empty(): HealthDocument {
        return {
            version: HealthModel.VERSION,
            revision: 0,
            list_sessions: [],
            list_exercises: [],
            list_sleep: [],
            list_meals: [],
            list_measurements: [],
            list_trash: [],
        };
    }

    /**
     * @param prefix - what the id is for
     * @returns a new id, unique enough for one user's data
     */
    static new_id(prefix: string): string {
        const random = typeof crypto !== "undefined" && "randomUUID" in crypto
            ? crypto.randomUUID().slice(0, 13)
            : Math.random().toString(36).slice(2, 15);
        return `${prefix}-${random}`;
    }

    /**
     * Apply a change.
     *
     * @param document - the document as it is
     * @param op - the change
     * @param now - the current moment
     * @returns the new document; the old one is left as it was
     * @throws HealthError when the change cannot be made
     */
    static apply(document: HealthDocument, op: HealthOp, now: Date): HealthDocument {
        const next: HealthDocument = structuredClone(document);
        const stamp = now.toISOString();
        switch (op.kind) {
            case "add_session":
                HealthModel.add_session(next, structuredClone(op.session));
                break;
            case "update_session":
                HealthModel.update_session(next, op.id, op.changes, stamp);
                break;
            case "delete_sessions":
                HealthModel.delete_sessions(next, op.list_ids, op.trash_id, stamp);
                break;
            case "add_exercise":
                HealthModel.add_exercise(next, structuredClone(op.exercise));
                break;
            case "add_sleep":
                HealthModel.add_sleep(next, structuredClone(op.entry));
                break;
            case "update_sleep":
                HealthModel.update_sleep(next, op.id, op.changes, stamp);
                break;
            case "delete_sleep":
                HealthModel.delete_sleep(next, op.id, op.trash_id, stamp);
                break;
            case "add_meal":
                HealthModel.add_meal(next, structuredClone(op.meal));
                break;
            case "update_meal":
                HealthModel.update_meal(next, op.id, op.changes, stamp);
                break;
            case "delete_meal":
                HealthModel.delete_meal(next, op.id, op.trash_id, stamp);
                break;
            case "restore":
                HealthModel.restore(next, op.trash_id);
                break;
            case "import":
                HealthModel.merge(next, structuredClone(op.document));
                break;
        }
        next.revision = document.revision + 1;
        return next;
    }

    /**
     * @param document - the document
     * @param id - a workout's id
     * @returns the workout, or undefined
     */
    static session(document: HealthDocument, id: string): Session | undefined {
        return document.list_sessions.find((session: Session) => session.id === id);
    }

    /**
     * @param document - the document
     * @param id - a night's id
     * @returns the night, or undefined
     */
    static sleep(document: HealthDocument, id: string): SleepEntry | undefined {
        return document.list_sleep.find((entry: SleepEntry) => entry.id === id);
    }

    /**
     * @param document - the document
     * @param date - YYYY-MM-DD, the day woken up
     * @returns the night that ended that day, or undefined
     */
    static sleep_on(document: HealthDocument, date: string): SleepEntry | undefined {
        return document.list_sleep.find((entry: SleepEntry) => entry.date === date);
    }

    /**
     * @param document - the document
     * @param id - a meal's id
     * @returns the meal, or undefined
     */
    static meal(document: HealthDocument, id: string): Meal | undefined {
        return document.list_meals.find((meal: Meal) => meal.id === id);
    }

    /**
     * @param document - the document
     * @param date - YYYY-MM-DD
     * @returns the day's meals in the order eaten
     */
    static meals_on(document: HealthDocument, date: string): Meal[] {
        return FoodModel.chronological(document.list_meals.filter((meal: Meal) => meal.date === date));
    }

    private static add_session(document: HealthDocument, session: Session): void {
        if (HealthModel.session(document, session.id) !== undefined) {
            throw new HealthError(`a workout with the id ${session.id} exists already`);
        }
        WorkoutModel.check_session(document, session);
        document.list_sessions.push(session);
    }

    private static update_session(document: HealthDocument, id: string, changes: SessionChanges, stamp: string): void {
        const session = HealthModel.require(HealthModel.session(document, id), `there is no workout ${id}`);
        const updated: Session = { ...session, ...structuredClone(changes), id, updated_at: stamp };
        WorkoutModel.check_session(document, updated);
        Object.assign(session, updated);
    }

    private static delete_sessions(document: HealthDocument, list_ids: readonly string[], trash_id: string, stamp: string): void {
        if (list_ids.length === 0) {
            throw new HealthError("name the workouts to delete");
        }
        const set_ids = new Set(list_ids);
        const list_sessions = [...set_ids].map((id: string) => HealthModel.require(HealthModel.session(document, id), `there is no workout ${id}`));
        document.list_sessions = document.list_sessions.filter((session: Session) => !set_ids.has(session.id));
        HealthModel.put_in_trash(document, { id: trash_id, deleted_at: stamp, list_sessions, list_sleep: [], list_meals: [] });
    }

    private static add_exercise(document: HealthDocument, exercise: CustomExercise): void {
        exercise.name = exercise.name.trim();
        if (exercise.name === "") {
            throw new HealthError("an exercise needs a name");
        }
        if (!exercise.id.startsWith(ExerciseLibrary.CUSTOM_PREFIX) || ExerciseLibrary.find(document.list_exercises, exercise.id) !== undefined) {
            throw new HealthError(`${exercise.id} is not a new exercise id`);
        }
        const lowered = exercise.name.toLowerCase();
        const same = ExerciseLibrary.all(document.list_exercises).find((candidate) => candidate.name.toLowerCase() === lowered || candidate.zh === exercise.name);
        if (same !== undefined) {
            throw new HealthError(`the library has ${exercise.name} already, as ${same.id}`);
        }
        exercise.body_part = ExerciseLibrary.body_part(exercise.body_part);
        exercise.equipment = exercise.equipment.trim().toLowerCase() || "body weight";
        exercise.target = exercise.target.trim().toLowerCase();
        document.list_exercises.push(exercise);
    }

    private static add_sleep(document: HealthDocument, entry: SleepEntry): void {
        if (HealthModel.sleep(document, entry.id) !== undefined) {
            throw new HealthError(`a night with the id ${entry.id} exists already`);
        }
        SleepModel.check(entry);
        HealthModel.check_one_night(document, entry);
        document.list_sleep.push(entry);
    }

    private static update_sleep(document: HealthDocument, id: string, changes: SleepChanges, stamp: string): void {
        const entry = HealthModel.require(HealthModel.sleep(document, id), `there is no night ${id}`);
        const updated: SleepEntry = { ...entry, ...structuredClone(changes), id, updated_at: stamp };
        SleepModel.check(updated);
        HealthModel.check_one_night(document, updated);
        Object.assign(entry, updated);
    }

    private static check_one_night(document: HealthDocument, entry: SleepEntry): void {
        const other = document.list_sleep.find((kept: SleepEntry) => kept.id !== entry.id && kept.date === entry.date);
        if (other !== undefined) {
            throw new HealthError(`the night up to ${entry.date} is logged already, as ${other.id}`);
        }
    }

    private static delete_sleep(document: HealthDocument, id: string, trash_id: string, stamp: string): void {
        const entry = HealthModel.require(HealthModel.sleep(document, id), `there is no night ${id}`);
        document.list_sleep = document.list_sleep.filter((kept: SleepEntry) => kept.id !== id);
        HealthModel.put_in_trash(document, { id: trash_id, deleted_at: stamp, list_sessions: [], list_sleep: [entry], list_meals: [] });
    }

    private static add_meal(document: HealthDocument, meal: Meal): void {
        if (HealthModel.meal(document, meal.id) !== undefined) {
            throw new HealthError(`a meal with the id ${meal.id} exists already`);
        }
        FoodModel.check(meal);
        document.list_meals.push(meal);
    }

    private static update_meal(document: HealthDocument, id: string, changes: MealChanges, stamp: string): void {
        const meal = HealthModel.require(HealthModel.meal(document, id), `there is no meal ${id}`);
        const updated: Meal = { ...meal, ...structuredClone(changes), id, updated_at: stamp };
        FoodModel.check(updated);
        Object.assign(meal, updated);
    }

    private static delete_meal(document: HealthDocument, id: string, trash_id: string, stamp: string): void {
        const meal = HealthModel.require(HealthModel.meal(document, id), `there is no meal ${id}`);
        document.list_meals = document.list_meals.filter((kept: Meal) => kept.id !== id);
        HealthModel.put_in_trash(document, { id: trash_id, deleted_at: stamp, list_sessions: [], list_sleep: [], list_meals: [meal] });
    }

    private static put_in_trash(document: HealthDocument, entry: TrashEntry): void {
        document.list_trash.unshift(entry);
        document.list_trash = document.list_trash.slice(0, HealthModel.TRASH_LIMIT);
    }

    private static restore(document: HealthDocument, trash_id: string): void {
        const entry = HealthModel.require(document.list_trash.find((kept: TrashEntry) => kept.id === trash_id), `nothing in the trash has the id ${trash_id}`);
        for (const session of entry.list_sessions) {
            HealthModel.add_session(document, session);
        }
        for (const night of entry.list_sleep) {
            HealthModel.add_sleep(document, night);
        }
        for (const meal of entry.list_meals) {
            HealthModel.add_meal(document, meal);
        }
        document.list_trash = document.list_trash.filter((kept: TrashEntry) => kept.id !== trash_id);
    }

    /** Bring in another document's records, keeping those already here when ids or nights collide. */
    private static merge(document: HealthDocument, incoming: HealthDocument): void {
        for (const exercise of incoming.list_exercises) {
            if (ExerciseLibrary.find(document.list_exercises, exercise.id) === undefined) {
                document.list_exercises.push(exercise);
            }
        }
        for (const session of incoming.list_sessions) {
            if (HealthModel.session(document, session.id) === undefined) {
                HealthModel.add_session(document, session);
            }
        }
        for (const night of incoming.list_sleep) {
            if (HealthModel.sleep(document, night.id) === undefined && HealthModel.sleep_on(document, night.date) === undefined) {
                HealthModel.add_sleep(document, night);
            }
        }
        for (const meal of incoming.list_meals) {
            if (HealthModel.meal(document, meal.id) === undefined) {
                HealthModel.add_meal(document, meal);
            }
        }
        const set_measured = new Set(document.list_measurements.map((measurement: Measurement) => measurement.id));
        document.list_measurements.push(...incoming.list_measurements.filter((measurement: Measurement) => !set_measured.has(measurement.id)));
    }

    private static require<T>(value: T | undefined, message: string): T {
        if (value === undefined) {
            throw new HealthError(message);
        }
        return value;
    }
}
