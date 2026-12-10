import type { BodyPart, Exercise } from "./exercise-library.js";
import { ExerciseLibrary } from "./exercise-library.js";
import type { HealthDocument } from "./health-model.js";
import type { Period } from "./health-time.js";
import { HealthTime } from "./health-time.js";
import type { Session, SessionExercise, WorkSet } from "./workout-model.js";
import { WorkoutModel } from "./workout-model.js";

/** What a record is of. */
export type RecordMetric = "weight" | "e1rm" | "set_volume" | "reps" | "volume" | "distance" | "duration";

/** How an exercise went in one workout. */
export interface ExerciseEntry {
    session: Session;
    item: SessionExercise;
    /** Σ weight × reps over its work sets, in kilograms. */
    volume: number;
    work_sets: number;
    total_reps: number;
    /** The heaviest work set's load, or null when all were bodyweight. */
    top_weight: number | null;
    /** The best estimated one-rep max of its work sets, or null. */
    best_e1rm: number | null;
    /** The heaviest weight × reps of one set. */
    best_set_volume: number;
    /** The most reps in one work set. */
    best_reps: number;
    /** Whether its work sets were measured by time or distance, as cardio is. */
    is_timed: boolean;
    /** Σ minutes of its work sets. */
    duration_min: number;
    /** Σ kilometres of its work sets. */
    distance_km: number;
}

/** How an exercise in a workout compares with the last time it was done. */
export interface Progression {
    direction: "up" | "down" | "same" | "first";
    /** The change as a fraction of last time, or null the first time. */
    change: number | null;
    /** What is compared: distance or time for cardio, volume when there is load, reps otherwise. */
    basis: "volume" | "reps" | "distance" | "duration";
    previous: ExerciseEntry | undefined;
}

/** A record set: the first time an exercise went beyond every earlier workout. */
export interface RecordEvent {
    session_id: string;
    date: string;
    exercise_id: string;
    metric: RecordMetric;
    value: number;
    /** The best before it. */
    previous: number;
}

/** An exercise's best ever, on each measure. */
export interface ExerciseRecords {
    exercise_id: string;
    weight: { value: number; date: string } | null;
    e1rm: { value: number; date: string } | null;
    set_volume: { value: number; date: string } | null;
    reps: { value: number; date: string } | null;
    /** The farthest in one workout, in kilometres. */
    distance: { value: number; date: string } | null;
    /** The longest in one workout, in minutes. */
    duration: { value: number; date: string } | null;
    sessions: number;
    last_date: string;
}

/** One step of the period's chart. */
export interface StatsPoint {
    /** YYYY-MM-DD of the step's first day. */
    start: string;
    volume: number;
    cumulative: number;
    sessions: number;
}

/** A body part's share of the period. */
export interface BodyPartShare {
    body_part: BodyPart;
    sets: number;
    volume: number;
}

/** An exercise's share of the period. */
export interface ExerciseShare {
    exercise_id: string;
    volume: number;
    sets: number;
    sessions: number;
}

/** What the views and the summary tool show for a period. */
export interface PeriodSummary {
    period: Period;
    previous: Period;
    sessions: number;
    volume: number;
    work_sets: number;
    total_reps: number;
    duration_min: number;
    /** Σ minutes of timed work sets: cardio, mostly. */
    cardio_min: number;
    /** Σ kilometres of work sets. */
    distance_km: number;
    previous_sessions: number;
    previous_volume: number;
    previous_work_sets: number;
    list_points: StatsPoint[];
    list_previous_cumulative: number[];
    list_body_parts: BodyPartShare[];
    list_exercises: ExerciseShare[];
    /** Sets per muscle the library names, an exercise's target counting whole and the others half. */
    map_muscle_sets: Map<string, number>;
    list_records: RecordEvent[];
}

/**
 * The numbers made from the workouts: volume, estimated one-rep maxes,
 * progression from one workout to the next, records, and the statistics of
 * a period.
 */
export class WorkoutStats {
    /** Above this many reps an estimated one-rep max says little. */
    static readonly E1RM_MAX_REPS = 12;

    static readonly EPLEY_DIVISOR = 30;

    /** A change smaller than this reads as the same. */
    static readonly SAME_THRESHOLD = 0.005;

    /** A secondary muscle counts this much of a set. */
    static readonly SECONDARY_SHARE = 0.5;

    static readonly LIST_METRICS: readonly RecordMetric[] = ["weight", "e1rm", "set_volume", "reps", "distance", "duration"];

    /**
     * @param weight_kg - the load
     * @param reps - the reps done with it
     * @returns the estimated one-rep max (Epley), or null when it says little
     */
    static e1rm(weight_kg: number | null, reps: number): number | null {
        if (weight_kg === null || weight_kg <= 0 || reps < 1 || reps > WorkoutStats.E1RM_MAX_REPS) {
            return null;
        }
        if (reps === 1) {
            return weight_kg;
        }
        return Math.round(weight_kg * (1 + reps / WorkoutStats.EPLEY_DIVISOR) * 10) / 10;
    }

    /**
     * @param set - a set
     * @returns its volume: weight × reps for a work set with a load, else 0
     */
    static set_volume(set: WorkSet): number {
        return set.kind === "work" && set.weight_kg !== null ? set.weight_kg * set.reps : 0;
    }

    /**
     * @param list_sets - sets
     * @returns their volume, in kilograms
     */
    static volume(list_sets: readonly WorkSet[]): number {
        return Math.round(list_sets.reduce((sum: number, set: WorkSet) => sum + WorkoutStats.set_volume(set), 0) * 10) / 10;
    }

    /**
     * @param session - a workout
     * @returns its volume over every exercise
     */
    static session_volume(session: Session): number {
        return Math.round(session.list_exercises.reduce((sum: number, item: SessionExercise) => sum + WorkoutStats.volume(item.list_sets), 0) * 10) / 10;
    }

    /**
     * @param session - a workout
     * @returns how many work sets it had
     */
    static session_sets(session: Session): number {
        return session.list_exercises.reduce((sum: number, item: SessionExercise) => sum + item.list_sets.filter((set: WorkSet) => set.kind === "work").length, 0);
    }

    /**
     * @param session - a workout
     * @returns how many of its work sets were of reps, not of time or distance
     */
    static session_lifted_sets(session: Session): number {
        return WorkoutStats.work_sets(session).filter((set: WorkSet) => !WorkoutModel.is_timed(set)).length;
    }

    /**
     * @param session - a workout
     * @returns the minutes of its timed work sets
     */
    static session_set_minutes(session: Session): number {
        return Math.round(WorkoutStats.work_sets(session).reduce((sum: number, set: WorkSet) => sum + (set.duration_min ?? 0), 0) * 10) / 10;
    }

    /**
     * @param session - a workout
     * @returns the kilometres of its work sets
     */
    static session_distance(session: Session): number {
        return Math.round(WorkoutStats.work_sets(session).reduce((sum: number, set: WorkSet) => sum + (set.distance_km ?? 0), 0) * 100) / 100;
    }

    /**
     * @param session - a workout
     * @param item - one of its exercises
     * @returns how that exercise went
     */
    static entry(session: Session, item: SessionExercise): ExerciseEntry {
        const list_work = item.list_sets.filter((set: WorkSet) => set.kind === "work");
        let top_weight: number | null = null;
        let best_e1rm: number | null = null;
        let best_set_volume = 0;
        let best_reps = 0;
        for (const set of list_work) {
            if (set.weight_kg !== null && (top_weight === null || set.weight_kg > top_weight)) {
                top_weight = set.weight_kg;
            }
            const estimate = WorkoutStats.e1rm(set.weight_kg, set.reps);
            if (estimate !== null && (best_e1rm === null || estimate > best_e1rm)) {
                best_e1rm = estimate;
            }
            best_set_volume = Math.max(best_set_volume, WorkoutStats.set_volume(set));
            best_reps = Math.max(best_reps, set.reps);
        }
        return {
            session,
            item,
            volume: WorkoutStats.volume(item.list_sets),
            work_sets: list_work.length,
            total_reps: list_work.reduce((sum: number, set: WorkSet) => sum + set.reps, 0),
            top_weight,
            best_e1rm,
            best_set_volume,
            best_reps,
            is_timed: list_work.some((set: WorkSet) => WorkoutModel.is_timed(set)),
            duration_min: Math.round(list_work.reduce((sum: number, set: WorkSet) => sum + (set.duration_min ?? 0), 0) * 10) / 10,
            distance_km: Math.round(list_work.reduce((sum: number, set: WorkSet) => sum + (set.distance_km ?? 0), 0) * 100) / 100,
        };
    }

    /**
     * @param document - the document
     * @param exercise_id - an exercise
     * @returns every time it was done, oldest first; an exercise listed twice in a workout counts once each
     */
    static history(document: HealthDocument, exercise_id: string): ExerciseEntry[] {
        const list_entries: ExerciseEntry[] = [];
        for (const session of WorkoutModel.chronological(document.list_sessions)) {
            for (const item of session.list_exercises) {
                if (item.exercise_id === exercise_id && item.list_sets.some((set: WorkSet) => set.kind === "work")) {
                    list_entries.push(WorkoutStats.entry(session, item));
                }
            }
        }
        return list_entries;
    }

    /**
     * Compare an exercise of a workout with the last workout before it that had the same exercise.
     *
     * @param document - the document
     * @param session - the workout
     * @param item - the exercise in it
     * @returns the direction and size of the change
     */
    static progression(document: HealthDocument, session: Session, item: SessionExercise): Progression {
        const current = WorkoutStats.entry(session, item);
        let previous: ExerciseEntry | undefined = undefined;
        for (const entry of WorkoutStats.history(document, item.exercise_id)) {
            if (WorkoutModel.compare(entry.session, session) < 0) {
                previous = entry;
            }
        }
        const basis = WorkoutStats.basis(current, previous);
        if (previous === undefined) {
            return { direction: "first", change: null, basis, previous };
        }
        const now_value = WorkoutStats.basis_value(current, basis);
        const before_value = WorkoutStats.basis_value(previous, basis);
        if (before_value <= 0) {
            return { direction: now_value > 0 ? "up" : "same", change: null, basis, previous };
        }
        const change = (now_value - before_value) / before_value;
        const direction = Math.abs(change) < WorkoutStats.SAME_THRESHOLD ? "same" : change > 0 ? "up" : "down";
        return { direction, change, basis, previous };
    }

    /**
     * Every record ever set, oldest first. An exercise's first workout sets
     * the mark the next ones beat; it is not a record itself.
     *
     * @param document - the document
     * @returns the records
     */
    static record_events(document: HealthDocument): RecordEvent[] {
        const list_events: RecordEvent[] = [];
        const map_bests = new Map<string, Map<RecordMetric, number>>();
        for (const session of WorkoutModel.chronological(document.list_sessions)) {
            const map_session = new Map<string, ExerciseEntry[]>();
            for (const item of session.list_exercises) {
                if (item.list_sets.some((set: WorkSet) => set.kind === "work")) {
                    map_session.set(item.exercise_id, [...(map_session.get(item.exercise_id) ?? []), WorkoutStats.entry(session, item)]);
                }
            }
            for (const [exercise_id, list_entries] of map_session) {
                const map_values = WorkoutStats.metric_values(list_entries);
                const map_best = map_bests.get(exercise_id);
                if (map_best === undefined) {
                    map_bests.set(exercise_id, map_values);
                    continue;
                }
                for (const metric of WorkoutStats.LIST_METRICS) {
                    const value = map_values.get(metric);
                    if (value === undefined) {
                        continue;
                    }
                    const best = map_best.get(metric);
                    if (best === undefined) {
                        map_best.set(metric, value);
                    } else if (value > best) {
                        list_events.push({ session_id: session.id, date: session.date, exercise_id, metric, value, previous: best });
                        map_best.set(metric, value);
                    }
                }
            }
        }
        return list_events;
    }

    /**
     * @param document - the document
     * @returns each exercise's best ever, the most recently done first
     */
    static records(document: HealthDocument): ExerciseRecords[] {
        const map_records = new Map<string, ExerciseRecords>();
        const set_counted = new Set<string>();
        for (const session of WorkoutModel.chronological(document.list_sessions)) {
            for (const item of session.list_exercises) {
                if (!item.list_sets.some((set: WorkSet) => set.kind === "work")) {
                    continue;
                }
                const entry = WorkoutStats.entry(session, item);
                const records = map_records.get(item.exercise_id) ?? {
                    exercise_id: item.exercise_id,
                    weight: null,
                    e1rm: null,
                    set_volume: null,
                    reps: null,
                    distance: null,
                    duration: null,
                    sessions: 0,
                    last_date: session.date,
                };
                if (!set_counted.has(`${item.exercise_id}|${session.id}`)) {
                    set_counted.add(`${item.exercise_id}|${session.id}`);
                    records.sessions += 1;
                }
                records.last_date = session.date;
                if (entry.top_weight !== null && (records.weight === null || entry.top_weight > records.weight.value)) {
                    records.weight = { value: entry.top_weight, date: session.date };
                }
                if (entry.best_e1rm !== null && (records.e1rm === null || entry.best_e1rm > records.e1rm.value)) {
                    records.e1rm = { value: entry.best_e1rm, date: session.date };
                }
                if (entry.best_set_volume > 0 && (records.set_volume === null || entry.best_set_volume > records.set_volume.value)) {
                    records.set_volume = { value: entry.best_set_volume, date: session.date };
                }
                if (entry.top_weight === null && !entry.is_timed && (records.reps === null || entry.best_reps > records.reps.value)) {
                    records.reps = { value: entry.best_reps, date: session.date };
                }
                if (entry.distance_km > 0 && (records.distance === null || entry.distance_km > records.distance.value)) {
                    records.distance = { value: entry.distance_km, date: session.date };
                }
                if (entry.duration_min > 0 && (records.duration === null || entry.duration_min > records.duration.value)) {
                    records.duration = { value: entry.duration_min, date: session.date };
                }
                map_records.set(item.exercise_id, records);
            }
        }
        return [...map_records.values()].sort((first, second) => second.last_date.localeCompare(first.last_date));
    }

    /**
     * @param document - the document
     * @param period - the period
     * @returns its workouts, oldest first
     */
    static sessions_in(document: HealthDocument, period: Period): Session[] {
        return WorkoutModel.chronological(document.list_sessions.filter((session: Session) => HealthTime.contains(period, session.date)));
    }

    /**
     * The period's statistics beside the one before.
     *
     * @param document - the document
     * @param period - the period
     * @returns its totals, its curve, its shares and its records
     */
    static summary(document: HealthDocument, period: Period): PeriodSummary {
        const previous = HealthTime.shift(period, -1);
        const list_sessions = WorkoutStats.sessions_in(document, period);
        const list_previous = WorkoutStats.sessions_in(document, previous);
        const list_points = WorkoutStats.points(period, list_sessions);
        const list_previous_points = WorkoutStats.points(previous, list_previous);
        const map_parts = new Map<BodyPart, BodyPartShare>();
        const map_exercises = new Map<string, ExerciseShare>();
        const map_muscle_sets = new Map<string, number>();
        let total_reps = 0;
        for (const session of list_sessions) {
            const set_seen = new Set<string>();
            for (const item of session.list_exercises) {
                const exercise = ExerciseLibrary.find(document.list_exercises, item.exercise_id);
                const list_work = item.list_sets.filter((set: WorkSet) => set.kind === "work");
                const volume = WorkoutStats.volume(item.list_sets);
                total_reps += list_work.reduce((sum: number, set: WorkSet) => sum + set.reps, 0);
                const share = map_exercises.get(item.exercise_id) ?? { exercise_id: item.exercise_id, volume: 0, sets: 0, sessions: 0 };
                share.volume += volume;
                share.sets += list_work.length;
                if (!set_seen.has(item.exercise_id)) {
                    share.sessions += 1;
                    set_seen.add(item.exercise_id);
                }
                map_exercises.set(item.exercise_id, share);
                if (exercise === undefined) {
                    continue;
                }
                const part = map_parts.get(exercise.body_part) ?? { body_part: exercise.body_part, sets: 0, volume: 0 };
                part.sets += list_work.length;
                part.volume += volume;
                map_parts.set(exercise.body_part, part);
                WorkoutStats.add_muscles(map_muscle_sets, exercise, list_work.length);
            }
        }
        const set_ids = new Set(list_sessions.map((session: Session) => session.id));
        return {
            period,
            previous,
            sessions: list_sessions.length,
            volume: WorkoutStats.total(list_sessions, WorkoutStats.session_volume),
            work_sets: WorkoutStats.total(list_sessions, WorkoutStats.session_sets),
            total_reps,
            duration_min: WorkoutStats.total(list_sessions, (session: Session) => session.duration_min ?? 0),
            cardio_min: WorkoutStats.total(list_sessions, WorkoutStats.session_set_minutes),
            distance_km: Math.round(list_sessions.reduce((sum: number, session: Session) => sum + WorkoutStats.session_distance(session), 0) * 100) / 100,
            previous_sessions: list_previous.length,
            previous_volume: WorkoutStats.total(list_previous, WorkoutStats.session_volume),
            previous_work_sets: WorkoutStats.total(list_previous, WorkoutStats.session_sets),
            list_points,
            list_previous_cumulative: list_previous_points.map((point: StatsPoint) => point.cumulative),
            list_body_parts: [...map_parts.values()].sort((first, second) => second.sets - first.sets),
            list_exercises: [...map_exercises.values()].sort((first, second) => second.volume - first.volume || second.sets - first.sets),
            map_muscle_sets,
            list_records: WorkoutStats.record_events(document).filter((event: RecordEvent) => set_ids.has(event.session_id)),
        };
    }

    /**
     * @param now - a value
     * @param before - the value it is compared with
     * @returns the change as a fraction, or null when there is nothing to compare with
     */
    static change(now: number, before: number): number | null {
        if (before <= 0) {
            return null;
        }
        return (now - before) / before;
    }

    /**
     * @param document - the document
     * @param now - the current moment
     * @returns how many weeks in a row, up to this one, had a workout; this week counts only once it has one
     */
    static week_streak(document: HealthDocument, now: Date): number {
        const set_weeks = new Set(document.list_sessions.map((session: Session) => HealthTime.date_key(HealthTime.period("week", HealthTime.day_start(session.date)).start)));
        let week = HealthTime.period("week", now);
        if (!set_weeks.has(HealthTime.date_key(week.start))) {
            week = HealthTime.shift(week, -1);
        }
        let streak = 0;
        while (set_weeks.has(HealthTime.date_key(week.start))) {
            streak += 1;
            week = HealthTime.shift(week, -1);
        }
        return streak;
    }

    private static points(period: Period, list_sessions: readonly Session[]): StatsPoint[] {
        const list_days = HealthTime.days(period);
        const step = period.unit === "year" ? HealthTime.DAYS_PER_WEEK : 1;
        const list_points: StatsPoint[] = [];
        for (let index = 0; index < list_days.length; index += step) {
            list_points.push({ start: list_days[index] ?? "", volume: 0, cumulative: 0, sessions: 0 });
        }
        for (const session of list_sessions) {
            const offset = HealthTime.days_between(session.date, HealthTime.date_key(period.start));
            const point = list_points[Math.min(Math.floor(offset / step), list_points.length - 1)];
            if (point !== undefined) {
                point.volume += WorkoutStats.session_volume(session);
                point.sessions += 1;
            }
        }
        let running = 0;
        for (const point of list_points) {
            point.volume = Math.round(point.volume * 10) / 10;
            running += point.volume;
            point.cumulative = Math.round(running * 10) / 10;
        }
        return list_points;
    }

    private static add_muscles(map_muscle_sets: Map<string, number>, exercise: Exercise, sets: number): void {
        if (exercise.target !== "") {
            map_muscle_sets.set(exercise.target, (map_muscle_sets.get(exercise.target) ?? 0) + sets);
        }
        for (const muscle of exercise.list_secondary) {
            if (muscle !== exercise.target) {
                map_muscle_sets.set(muscle, (map_muscle_sets.get(muscle) ?? 0) + sets * WorkoutStats.SECONDARY_SHARE);
            }
        }
    }

    private static metric_values(list_entries: readonly ExerciseEntry[]): Map<RecordMetric, number> {
        const map_values = new Map<RecordMetric, number>();
        for (const entry of list_entries) {
            if (entry.top_weight !== null) {
                map_values.set("weight", Math.max(map_values.get("weight") ?? 0, entry.top_weight));
            }
            if (entry.best_e1rm !== null) {
                map_values.set("e1rm", Math.max(map_values.get("e1rm") ?? 0, entry.best_e1rm));
            }
            if (entry.best_set_volume > 0) {
                map_values.set("set_volume", Math.max(map_values.get("set_volume") ?? 0, entry.best_set_volume));
            }
            if (entry.top_weight === null && !entry.is_timed) {
                map_values.set("reps", Math.max(map_values.get("reps") ?? 0, entry.best_reps));
            }
            if (entry.distance_km > 0) {
                map_values.set("distance", Math.max(map_values.get("distance") ?? 0, entry.distance_km));
            }
            if (entry.duration_min > 0) {
                map_values.set("duration", Math.max(map_values.get("duration") ?? 0, entry.duration_min));
            }
        }
        return map_values;
    }

    private static work_sets(session: Session): WorkSet[] {
        return session.list_exercises.flatMap((item: SessionExercise) => item.list_sets.filter((set: WorkSet) => set.kind === "work"));
    }

    private static basis(current: ExerciseEntry, previous: ExerciseEntry | undefined): Progression["basis"] {
        if (current.distance_km > 0 && (previous === undefined || previous.distance_km > 0)) {
            return "distance";
        }
        if (current.is_timed || previous?.is_timed === true) {
            return "duration";
        }
        return current.volume > 0 || (previous?.volume ?? 0) > 0 ? "volume" : "reps";
    }

    private static basis_value(entry: ExerciseEntry, basis: Progression["basis"]): number {
        switch (basis) {
            case "distance":
                return entry.distance_km;
            case "duration":
                return entry.duration_min;
            case "volume":
                return entry.volume;
            case "reps":
                return entry.total_reps;
        }
    }

    private static total(list_sessions: readonly Session[], value_of: (session: Session) => number): number {
        return Math.round(list_sessions.reduce((sum: number, session: Session) => sum + value_of(session), 0) * 10) / 10;
    }
}
