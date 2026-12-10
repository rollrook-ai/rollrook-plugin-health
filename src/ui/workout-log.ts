import { HealthModel } from "../health-model.js";
import { HealthTime } from "../health-time.js";
import type { Session, SessionExercise, WorkSet } from "../workout-model.js";
import { WorkoutModel } from "../workout-model.js";
import type { ExerciseEntry } from "../workout-stats.js";
import { WorkoutStats } from "../workout-stats.js";
import type { HealthBoard } from "./health-board.js";

/**
 * The changes the page makes to the day's training: exercises added with
 * last time's sets to start from (one half-hour set for cardio never done before), sets changed, added and removed, and
 * exercises taken out, each sent to the background view as one change.
 */
export class WorkoutLog {
    /**
     * Add exercises to the day's workout, starting one when the day has none.
     *
     * @param board - the page's board
     * @param list_exercise_ids - the exercises, in order
     */
    static add(board: HealthBoard, list_exercise_ids: readonly string[]): void {
        const list_items = list_exercise_ids.map((exercise_id: string) => WorkoutLog.item(board, exercise_id));
        const existing = WorkoutModel.sessions_on(board.document, board.day).at(-1);
        if (existing !== undefined) {
            board.send({ kind: "update_session", id: existing.id, changes: { list_exercises: [...existing.list_exercises, ...list_items] } });
            return;
        }
        const stamp = new Date().toISOString();
        const session: Session = {
            id: HealthModel.new_id("workout"),
            date: board.day,
            started_at: board.day === board.today ? HealthTime.clock_of(new Date()) : null,
            title: "",
            duration_min: null,
            note: "",
            list_exercises: list_items,
            source: "manual",
            created_at: stamp,
            updated_at: stamp,
        };
        board.send({ kind: "add_session", session });
    }

    /**
     * Change one exercise of a workout; an exercise left with no sets is taken out, and a workout left empty is deleted.
     *
     * @param board - the page's board
     * @param session - the workout
     * @param item_id - the exercise's id in it
     * @param list_sets - its new sets
     */
    static change_sets(board: HealthBoard, session: Session, item_id: string, list_sets: WorkSet[]): void {
        const list_exercises = session.list_exercises
            .map((item: SessionExercise) => item.id === item_id ? { ...item, list_sets } : item)
            .filter((item: SessionExercise) => item.list_sets.length > 0);
        WorkoutLog.change_exercises(board, session, list_exercises);
    }

    /**
     * Take an exercise out of a workout, deleting the workout when it was the last.
     *
     * @param board - the page's board
     * @param session - the workout
     * @param item_id - the exercise's id in it
     */
    static remove(board: HealthBoard, session: Session, item_id: string): void {
        WorkoutLog.change_exercises(board, session, session.list_exercises.filter((item: SessionExercise) => item.id !== item_id));
    }

    private static change_exercises(board: HealthBoard, session: Session, list_exercises: SessionExercise[]): void {
        if (list_exercises.length === 0) {
            board.send({ kind: "delete_sessions", list_ids: [session.id], trash_id: HealthModel.new_id("trash") });
            return;
        }
        board.send({ kind: "update_session", id: session.id, changes: { list_exercises } });
    }

    private static item(board: HealthBoard, exercise_id: string): SessionExercise {
        const last = WorkoutStats.history(board.document, exercise_id).filter((entry: ExerciseEntry) => entry.session.date <= board.day).at(-1);
        const list_last_sets = last?.item.list_sets.filter((set: WorkSet) => set.kind === "work") ?? [];
        const is_cardio = WorkoutModel.is_cardio(board.document, exercise_id);
        return {
            id: HealthModel.new_id("item"),
            exercise_id,
            note: "",
            list_sets: list_last_sets.length > 0
                ? list_last_sets.map((set: WorkSet) => ({ ...set, rir: null }))
                : is_cardio
                    ? [{ ...WorkoutModel.NEW_CARDIO_SET }]
                    : Array.from({ length: WorkoutModel.NEW_SET_COUNT }, () => ({ ...WorkoutModel.NEW_SET })),
        };
    }
}
