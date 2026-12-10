import { ExerciseLibrary } from "./exercise-library.js";
import { HealthError } from "./health-error.js";
import type { EntrySource, HealthDocument } from "./health-model.js";
import { HealthTime } from "./health-time.js";
import { Weight } from "./weight.js";

/** Whether a set counts: a work set, or a warm-up left out of volume and records. */
export type SetKind = "work" | "warmup";

/** One set of an exercise. */
export interface WorkSet {
    reps: number;
    /** The load in kilograms, or null for bodyweight alone. */
    weight_kg: number | null;
    /** Reps in reserve: how many more the user could have done, or null when not said. */
    rir: number | null;
    kind: SetKind;
    /** How long the set lasted, in minutes, for cardio such as a run or a ride; null when not said. */
    duration_min: number | null;
    /** How far it went, in kilometres; null when not said. */
    distance_km: number | null;
}

/** One exercise done in a workout, with its sets in order. */
export interface SessionExercise {
    id: string;
    exercise_id: string;
    note: string;
    list_sets: WorkSet[];
}

/** One day's training: the exercises picked from the library and their sets. */
export interface Session {
    id: string;
    /** YYYY-MM-DD. */
    date: string;
    /** HH:MM, or null when not said. */
    started_at: string | null;
    /** What was trained, as the user names it: Push, 胸+背, Legs; empty to name it by body parts. */
    title: string;
    duration_min: number | null;
    note: string;
    list_exercises: SessionExercise[];
    source: EntrySource;
    created_at: string;
    updated_at: string;
}

/** The fields of a workout a change may set. */
export type SessionChanges = Partial<Omit<Session, "id" | "created_at" | "updated_at" | "source">>;

/**
 * The rules of a workout: how its sets and exercises are checked and kept,
 * the order workouts come in, and what one is called.
 */
export class WorkoutModel {
    static readonly MAX_REPS = 1000;

    static readonly MAX_RIR = 10;

    static readonly MAX_SETS = 100;

    static readonly MAX_DURATION_MIN = 24 * 60;

    /** The longest distance one set may cover, in kilometres: past an ultramarathon or a long ride. */
    static readonly MAX_DISTANCE_KM = 1000;

    /** A set's minutes are kept to the second. */
    static readonly SECONDS_PER_MINUTE = 60;

    /** A set's distance is kept to ten metres. */
    static readonly DISTANCE_STEPS_PER_KM = 100;

    /** The sets a newly picked exercise starts with when it was never done before. */
    static readonly NEW_SET_COUNT = 3;

    static readonly NEW_SET: WorkSet = { reps: 10, weight_kg: null, rir: null, kind: "work", duration_min: null, distance_km: null };

    /** The set a newly picked cardio exercise starts with when it was never done before. */
    static readonly NEW_CARDIO_SET: WorkSet = { reps: 0, weight_kg: null, rir: null, kind: "work", duration_min: 30, distance_km: null };

    /**
     * @param document - the document
     * @param exercise_id - an exercise
     * @returns whether it is cardio, logged by time and distance rather than reps and load
     */
    static is_cardio(document: HealthDocument, exercise_id: string): boolean {
        return ExerciseLibrary.find(document.list_exercises, exercise_id)?.body_part === "cardio";
    }

    /**
     * @param set - a set
     * @returns whether it was measured by time or distance
     */
    static is_timed(set: WorkSet): boolean {
        return set.duration_min !== null || set.distance_km !== null;
    }

    /**
     * @param list_sessions - workouts
     * @returns them oldest first: by date, then time of day, then when recorded
     */
    static chronological(list_sessions: readonly Session[]): Session[] {
        return [...list_sessions].sort((first: Session, second: Session) => WorkoutModel.compare(first, second));
    }

    /**
     * @param first - a workout
     * @param second - another
     * @returns negative when the first came earlier
     */
    static compare(first: Session, second: Session): number {
        if (first.date !== second.date) {
            return first.date < second.date ? -1 : 1;
        }
        const first_clock = first.started_at ?? "";
        const second_clock = second.started_at ?? "";
        if (first_clock !== second_clock) {
            return first_clock < second_clock ? -1 : 1;
        }
        return first.created_at < second.created_at ? -1 : first.created_at > second.created_at ? 1 : 0;
    }

    /**
     * @param document - the document
     * @param session - a workout
     * @returns what it is called: its title, or the body parts it trained
     */
    static session_title(document: HealthDocument, session: Session): string {
        if (session.title.trim() !== "") {
            return session.title.trim();
        }
        const list_parts: string[] = [];
        for (const item of session.list_exercises) {
            const exercise = ExerciseLibrary.find(document.list_exercises, item.exercise_id);
            const part = exercise === undefined ? undefined : ExerciseLibrary.MAP_BODY_PART_TITLES[exercise.body_part];
            if (part !== undefined && !list_parts.includes(part)) {
                list_parts.push(part);
            }
        }
        return list_parts.length === 0 ? "Workout" : list_parts.slice(0, 3).join(" · ");
    }

    /**
     * Check a set and round its numbers as kept.
     *
     * @param set - the set
     * @returns the set as kept
     * @throws HealthError when it is not a set
     */
    static check_set(set: WorkSet): WorkSet {
        if (!Number.isInteger(set.reps) || set.reps < 0 || set.reps > WorkoutModel.MAX_REPS) {
            throw new HealthError(`${set.reps} is not a number of reps`);
        }
        if (set.weight_kg !== null && (!Number.isFinite(set.weight_kg) || set.weight_kg < 0 || set.weight_kg > Weight.MAX_KG)) {
            throw new HealthError(`${set.weight_kg} kg is not a weight`);
        }
        if (set.rir !== null && (!Number.isFinite(set.rir) || set.rir < 0 || set.rir > WorkoutModel.MAX_RIR)) {
            throw new HealthError(`${set.rir} is not reps in reserve, 0 to ${WorkoutModel.MAX_RIR}`);
        }
        if (set.kind !== "work" && set.kind !== "warmup") {
            throw new HealthError(`${String(set.kind)} is not work or warmup`);
        }
        if (set.duration_min !== null && (!Number.isFinite(set.duration_min) || set.duration_min <= 0 || set.duration_min > WorkoutModel.MAX_DURATION_MIN)) {
            throw new HealthError(`${set.duration_min} is not a set's minutes`);
        }
        if (set.distance_km !== null && (!Number.isFinite(set.distance_km) || set.distance_km <= 0 || set.distance_km > WorkoutModel.MAX_DISTANCE_KM)) {
            throw new HealthError(`${set.distance_km} km is not a distance`);
        }
        return {
            reps: set.reps,
            weight_kg: set.weight_kg === null ? null : Weight.round(set.weight_kg),
            rir: set.rir === null ? null : Math.round(set.rir * 2) / 2,
            kind: set.kind,
            duration_min: set.duration_min === null
                ? null
                : Math.max(1, Math.round(set.duration_min * WorkoutModel.SECONDS_PER_MINUTE)) / WorkoutModel.SECONDS_PER_MINUTE,
            distance_km: set.distance_km === null
                ? null
                : Math.max(1, Math.round(set.distance_km * WorkoutModel.DISTANCE_STEPS_PER_KM)) / WorkoutModel.DISTANCE_STEPS_PER_KM,
        };
    }

    /**
     * Check a workout and tidy it as kept.
     *
     * @param document - the document it goes in
     * @param session - the workout, tidied in place
     * @throws HealthError when it cannot be kept
     */
    static check_session(document: HealthDocument, session: Session): void {
        session.date = HealthTime.read_date(session.date);
        if (session.started_at !== null) {
            session.started_at = HealthTime.read_clock(session.started_at);
        }
        session.title = session.title.trim();
        session.note = session.note.trim();
        if (session.duration_min !== null && (!Number.isFinite(session.duration_min) || session.duration_min < 0 || session.duration_min > WorkoutModel.MAX_DURATION_MIN)) {
            throw new HealthError(`${session.duration_min} is not a number of minutes`);
        }
        if (session.duration_min !== null) {
            session.duration_min = Math.round(session.duration_min);
        }
        const set_ids = new Set<string>();
        for (const item of session.list_exercises) {
            if (set_ids.has(item.id)) {
                throw new HealthError(`the workout lists ${item.id} twice`);
            }
            set_ids.add(item.id);
            if (ExerciseLibrary.find(document.list_exercises, item.exercise_id) === undefined) {
                throw new HealthError(`there is no exercise ${item.exercise_id}`);
            }
            if (item.list_sets.length > WorkoutModel.MAX_SETS) {
                throw new HealthError(`${item.list_sets.length} sets is more than one exercise holds`);
            }
            item.note = item.note.trim();
            item.list_sets = item.list_sets.map((set: WorkSet) => WorkoutModel.check_set(set));
        }
    }

    /**
     * @param document - the document
     * @param date - YYYY-MM-DD
     * @returns the day's workouts, oldest first
     */
    static sessions_on(document: HealthDocument, date: string): Session[] {
        return WorkoutModel.chronological(document.list_sessions.filter((session: Session) => session.date === date));
    }
}
