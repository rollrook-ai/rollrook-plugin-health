import type { Session, SessionExercise, WorkoutDocument, WorkoutOp, WorkSet } from "../src/workout-model.js";
import { WorkoutModel } from "../src/workout-model.js";

/** A moment in Singapore, where the tests run: Sunday, December 27, 2026, 19:40. */
export const NOW = new Date("2026-12-27T19:40:00+08:00");

/**
 * @param list_ops - changes to apply to a new document, in order
 * @returns the document they make
 */
export function build(list_ops: WorkoutOp[]): WorkoutDocument {
    return list_ops.reduce((document: WorkoutDocument, op: WorkoutOp) => WorkoutModel.apply(document, op, NOW), WorkoutModel.initial(NOW));
}

/**
 * @param count - how many sets
 * @param reps - reps in each
 * @param weight_kg - the load, or null for bodyweight
 * @returns that many identical work sets
 */
export function sets(count: number, reps: number, weight_kg: number | null): WorkSet[] {
    return Array.from({ length: count }, () => ({ reps, weight_kg, rir: null, kind: "work" as const }));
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
        template_id: null,
        list_exercises,
        source: "manual",
        created_at: `${date}T18:00:00+08:00`,
        updated_at: `${date}T18:00:00+08:00`,
    };
}

/**
 * @returns three bench days that go up, flat, and to a new best, plus a squat day
 */
export function sample(): WorkoutDocument {
    return build([
        { kind: "add_session", session: session("w1", "2026-12-07", [item("0025", sets(3, 5, 80)), item("0652", sets(3, 8, null))]) },
        { kind: "add_session", session: session("w2", "2026-12-14", [item("0025", sets(3, 5, 82.5)), item("0652", sets(3, 9, null))]) },
        { kind: "add_session", session: session("w3", "2026-12-21", [item("0025", sets(3, 5, 82.5))]) },
        { kind: "add_session", session: session("w4", "2026-12-24", [item("0043", sets(4, 6, 100))]) },
    ]);
}
