import { InvalidParamsError } from "@rollrook-ai/sdk";
import type { JsonObject, ToolPreview, ToolResult } from "@rollrook-ai/sdk";
import type { BodyPart, Exercise } from "./exercise-library.js";
import { ExerciseLibrary } from "./exercise-library.js";
import { HealthError } from "./health-error.js";
import type { HealthDocument } from "./health-model.js";
import { HealthModel } from "./health-model.js";
import { HealthTime } from "./health-time.js";
import type { HealthRepository } from "./health-tools.js";
import { SetNotation } from "./set-notation.js";
import { ToolInput } from "./tool-input.js";
import type { WeightUnit } from "./weight.js";
import { Weight } from "./weight.js";
import type { Session, SessionChanges, SessionExercise, WorkSet } from "./workout-model.js";
import { WorkoutModel } from "./workout-model.js";
import type { ExerciseEntry, ExerciseRecords, RecordEvent, RecordMetric } from "./workout-stats.js";
import { WorkoutStats } from "./workout-stats.js";

/**
 * The assistant's tools on the user's training: the exercise library, each
 * day's workout set by set, its history, and records. Weights go in and out
 * in kilograms unless a tool's `unit` says pounds. Each change returns an
 * `undo`; deleting a workout is previewed for the user's approval first and
 * goes to the trash.
 */
export class WorkoutTools {
    /** The tools that ask the user before they run. */
    static readonly LIST_CONFIRMED_TOOLS = ["delete_workout"];

    /** Every workout tool, as the manifest names them. */
    static readonly LIST_TOOLS = [
        "list_exercises",
        "add_exercise",
        "log_workout",
        "update_workout",
        "delete_workout",
        "list_workouts",
        "training_summary",
        "exercise_history",
        "personal_records",
    ];

    static readonly MAP_METRIC_TITLES: Readonly<Record<RecordMetric, string>> = {
        weight: "heaviest weight",
        e1rm: "estimated one-rep max",
        set_volume: "best set (weight × reps)",
        reps: "most reps in a set",
        volume: "volume",
        distance: "farthest in a workout",
        duration: "longest in a workout",
    };

    static readonly MAP_METRIC_UNITS: Readonly<Record<RecordMetric, string>> = {
        weight: "kg",
        e1rm: "kg",
        set_volume: "kg",
        reps: "reps",
        volume: "kg",
        distance: "km",
        duration: "min",
    };

    static readonly SEARCH_DEFAULT_LIMIT = 12;

    static readonly HISTORY_DEFAULT_LIMIT = 12;

    private readonly repository: HealthRepository;

    /**
     * @param repository - the store the tools act on
     */
    constructor(repository: HealthRepository) {
        this.repository = repository;
    }

    /**
     * Run a tool.
     *
     * @param name - one of `LIST_TOOLS`
     * @param input - its input
     * @returns what the assistant reads, with `undo` for a change
     * @throws InvalidParamsError for bad input, HealthError when the change cannot be made
     */
    async run(name: string, input: JsonObject): Promise<ToolResult> {
        switch (name) {
            case "list_exercises":
                return this.list_exercises(input);
            case "add_exercise":
                return this.add_exercise(input);
            case "log_workout":
                return this.log_workout(input);
            case "update_workout":
                return this.update_workout(input);
            case "delete_workout":
                return this.delete_workout(input);
            case "list_workouts":
                return this.list_workouts(input);
            case "training_summary":
                return this.training_summary(input);
            case "exercise_history":
                return this.exercise_history(input);
            case "personal_records":
                return this.personal_records(input);
            default:
                throw new InvalidParamsError(`there is no tool ${name}`);
        }
    }

    /**
     * Say what deleting workouts would remove, for the approval card.
     *
     * @param input - delete_workout's input
     * @returns one line naming what goes
     */
    preview(input: JsonObject): ToolPreview {
        const document = this.repository.document();
        const list_sessions = this.sessions_to_delete(document, input);
        const first = list_sessions[0];
        if (list_sessions.length === 1 && first !== undefined) {
            return { summary: `Delete ${this.describe(document, first)}.` };
        }
        return { summary: `Delete ${ToolInput.count_text(list_sessions.length, "workout")}.` };
    }

    private list_exercises(input: JsonObject): ToolResult {
        const document = this.repository.document();
        const query = ToolInput.optional_string(input, "query") ?? "";
        const body_part_text = ToolInput.optional_string(input, "body_part");
        const equipment = ToolInput.optional_string(input, "equipment")?.toLowerCase();
        const limit = Math.min(ToolInput.optional_integer(input, "limit") ?? WorkoutTools.SEARCH_DEFAULT_LIMIT, ToolInput.MAX_LIMIT);
        const options: { body_part?: BodyPart; equipment?: string; limit: number } = { limit: limit + 1 };
        if (body_part_text !== undefined) {
            options.body_part = ExerciseLibrary.body_part(body_part_text);
        }
        if (equipment !== undefined) {
            options.equipment = equipment;
        }
        const list_found = ExerciseLibrary.search(document.list_exercises, query, options);
        return {
            summary: `Found ${ToolInput.count_text(Math.min(list_found.length, limit), "exercise")}`,
            exercises: list_found.slice(0, limit).map((exercise: Exercise) => WorkoutTools.exercise_view(exercise)),
            is_truncated: list_found.length > limit,
        };
    }

    private async add_exercise(input: JsonObject): Promise<ToolResult> {
        const exercise = {
            id: HealthModel.new_id("custom"),
            name: ToolInput.string(input, "name"),
            body_part: ExerciseLibrary.body_part(ToolInput.string(input, "body_part")),
            equipment: ToolInput.optional_string(input, "equipment") ?? "body weight",
            target: ToolInput.optional_string(input, "target") ?? "",
        };
        const next = await this.repository.apply({ kind: "add_exercise", exercise });
        const added = ExerciseLibrary.find(next.list_exercises, exercise.id);
        if (added === undefined) {
            throw new HealthError("the exercise was not added");
        }
        return { summary: `Added the exercise ${added.name}`, exercise: WorkoutTools.exercise_view(added) };
    }

    private async log_workout(input: JsonObject): Promise<ToolResult> {
        const document = this.repository.document();
        const unit = ToolInput.unit(input);
        const list_added = this.session_exercises(document, input, "exercises", unit);
        if (list_added === undefined || list_added.length === 0) {
            throw new InvalidParamsError("give the exercises done, each with its sets");
        }
        const date = ToolInput.optional_date(input, "date") ?? HealthTime.date_key(this.repository.now());
        const existing = input["new_workout"] === true ? undefined : WorkoutModel.sessions_on(document, date).at(-1);
        if (existing !== undefined) {
            const changes: SessionChanges = { list_exercises: [...existing.list_exercises, ...list_added] };
            const undo_input: JsonObject = { id: existing.id, exercises: existing.list_exercises.map((item: SessionExercise) => WorkoutTools.exercise_input(item)), unit: "kg" };
            this.add_session_fields(input, existing, changes, undo_input);
            const next = await this.repository.apply({ kind: "update_session", id: existing.id, changes });
            const updated = this.require_session(next, existing.id);
            return {
                summary: `Added ${ToolInput.count_text(list_added.length, "exercise")} to ${this.describe(next, updated)}`,
                workout: this.session_view(next, updated),
                was_added_to_existing: true,
                undo: { tool: "update_workout", input: undo_input },
                open: { state: { tab: "workout", date } },
            };
        }
        const stamp = this.repository.now().toISOString();
        const session: Session = {
            id: HealthModel.new_id("workout"),
            date,
            started_at: ToolInput.optional_clock(input, "started_at"),
            title: ToolInput.optional_string(input, "title") ?? "",
            duration_min: ToolInput.optional_number(input, "duration_min"),
            note: ToolInput.optional_string(input, "note") ?? "",
            list_exercises: list_added,
            source: "assistant",
            created_at: stamp,
            updated_at: stamp,
        };
        const next = await this.repository.apply({ kind: "add_session", session });
        const added = this.require_session(next, session.id);
        return {
            summary: `Logged ${this.describe(next, added)}`,
            workout: this.session_view(next, added),
            was_added_to_existing: false,
            undo: { tool: "delete_workout", input: { ids: [added.id] } },
            open: { state: { tab: "workout", date } },
        };
    }

    private async update_workout(input: JsonObject): Promise<ToolResult> {
        const document = this.repository.document();
        const session = this.require_session(document, ToolInput.string(input, "id"));
        const unit = ToolInput.unit(input);
        const changes: SessionChanges = {};
        const undo_input: JsonObject = { id: session.id };
        const date = ToolInput.optional_date(input, "date");
        if (date !== undefined) {
            changes.date = date;
            undo_input["date"] = session.date;
        }
        this.add_session_fields(input, session, changes, undo_input);
        let list_exercises = session.list_exercises;
        let is_exercises_changed = false;
        const list_replaced = this.session_exercises(document, input, "exercises", unit);
        if (list_replaced !== undefined) {
            list_exercises = list_replaced;
            is_exercises_changed = true;
        }
        for (const text of ToolInput.strings(input, "remove_exercises") ?? []) {
            const before = list_exercises.length;
            const by_item = list_exercises.filter((item: SessionExercise) => item.id !== text);
            if (by_item.length < before) {
                list_exercises = by_item;
            } else {
                const exercise = ExerciseLibrary.resolve(document.list_exercises, text);
                list_exercises = list_exercises.filter((item: SessionExercise) => item.exercise_id !== exercise.id);
                if (list_exercises.length === before) {
                    throw new HealthError(`the workout has no ${exercise.name}`);
                }
            }
            is_exercises_changed = true;
        }
        const list_added = this.session_exercises(document, input, "add_exercises", unit);
        if (list_added !== undefined) {
            list_exercises = [...list_exercises, ...list_added];
            is_exercises_changed = true;
        }
        if (is_exercises_changed) {
            changes.list_exercises = list_exercises;
            undo_input["exercises"] = session.list_exercises.map((item: SessionExercise) => WorkoutTools.exercise_input(item));
            undo_input["unit"] = "kg";
        }
        if (Object.keys(changes).length === 0) {
            throw new InvalidParamsError("name something to change");
        }
        const next = await this.repository.apply({ kind: "update_session", id: session.id, changes });
        const updated = this.require_session(next, session.id);
        return {
            summary: `Updated ${this.describe(next, updated)}`,
            workout: this.session_view(next, updated),
            undo: { tool: "update_workout", input: undo_input },
            open: { state: { tab: "workout", date: updated.date } },
        };
    }

    private async delete_workout(input: JsonObject): Promise<ToolResult> {
        const document = this.repository.document();
        const list_sessions = this.sessions_to_delete(document, input);
        const trash_id = HealthModel.new_id("trash");
        await this.repository.apply({ kind: "delete_sessions", list_ids: list_sessions.map((session: Session) => session.id), trash_id });
        const first = list_sessions[0];
        return {
            summary: list_sessions.length === 1 && first !== undefined
                ? `Deleted ${this.describe(document, first)}`
                : `Deleted ${ToolInput.count_text(list_sessions.length, "workout")}`,
            trash_id,
            undo: { tool: "restore_deleted", input: { trash_id } },
        };
    }

    private list_workouts(input: JsonObject): ToolResult {
        const document = this.repository.document();
        const from = ToolInput.optional_date(input, "from");
        const to = ToolInput.optional_date(input, "to");
        const exercise_text = ToolInput.optional_string(input, "exercise");
        const exercise = exercise_text === undefined ? undefined : ExerciseLibrary.resolve(document.list_exercises, exercise_text);
        const text = ToolInput.optional_string(input, "text")?.toLowerCase();
        const limit = ToolInput.limit(input);
        const list_matches = WorkoutModel.chronological(document.list_sessions).reverse().filter((session: Session) => {
            if ((from !== undefined && session.date < from) || (to !== undefined && session.date > to)) {
                return false;
            }
            if (exercise !== undefined && !session.list_exercises.some((item: SessionExercise) => item.exercise_id === exercise.id)) {
                return false;
            }
            return text === undefined || `${session.title}\n${session.note}`.toLowerCase().includes(text);
        });
        return {
            summary: `Found ${ToolInput.count_text(list_matches.length, "workout")}`,
            ...this.clock(),
            count: list_matches.length,
            is_truncated: list_matches.length > limit,
            workouts: list_matches.slice(0, limit).map((session: Session) => this.session_view(document, session)),
        };
    }

    private training_summary(input: JsonObject): ToolResult {
        const document = this.repository.document();
        const period = ToolInput.period(input, this.repository.now());
        const summary = WorkoutStats.summary(document, period);
        const volume_change = WorkoutStats.change(summary.volume, summary.previous_volume);
        const span = ToolInput.span(period);
        return {
            summary: `${ToolInput.count_text(summary.sessions, "workout")} from ${String(span["from"])} to ${String(span["to"])}`,
            ...this.clock(),
            ...span,
            workouts: summary.sessions,
            workouts_per_week_goal: this.repository.goals().workouts_per_week,
            volume_kg: summary.volume,
            work_sets: summary.work_sets,
            reps: summary.total_reps,
            minutes: summary.duration_min,
            cardio_minutes: summary.cardio_min,
            distance_km: summary.distance_km,
            previous: {
                from: HealthTime.date_key(summary.previous.start),
                workouts: summary.previous_sessions,
                volume_kg: summary.previous_volume,
                work_sets: summary.previous_work_sets,
            },
            volume_change_percent: volume_change === null ? null : Math.round(volume_change * 1000) / 10,
            by_body_part: summary.list_body_parts.map((share) => ({ body_part: share.body_part, sets: share.sets, volume_kg: Math.round(share.volume) })),
            sets_by_muscle: Object.fromEntries([...summary.map_muscle_sets.entries()].sort((first, second) => second[1] - first[1])),
            top_exercises: summary.list_exercises.slice(0, 10).map((share) => {
                const exercise = ExerciseLibrary.find(document.list_exercises, share.exercise_id);
                return { exercise_id: share.exercise_id, name: exercise?.name ?? share.exercise_id, zh: exercise?.zh ?? "", volume_kg: Math.round(share.volume), sets: share.sets, workouts: share.sessions };
            }),
            records: summary.list_records.map((event: RecordEvent) => this.record_view(document, event)),
            week_streak: WorkoutStats.week_streak(document, this.repository.now()),
        };
    }

    private exercise_history(input: JsonObject): ToolResult {
        const document = this.repository.document();
        const exercise = ExerciseLibrary.resolve(document.list_exercises, ToolInput.string(input, "exercise"));
        const limit = Math.min(ToolInput.optional_integer(input, "limit") ?? WorkoutTools.HISTORY_DEFAULT_LIMIT, ToolInput.MAX_LIMIT);
        const list_history = WorkoutStats.history(document, exercise.id);
        const records = WorkoutStats.records(document).find((candidate: ExerciseRecords) => candidate.exercise_id === exercise.id);
        return {
            summary: `${ExerciseLibrary.english(exercise)}: ${ToolInput.count_text(list_history.length, "workout")}`,
            ...this.clock(),
            exercise: WorkoutTools.exercise_view(exercise),
            times_done: list_history.length,
            records: records === undefined ? null : WorkoutTools.records_view(records),
            history: list_history.slice(-limit).reverse().map((entry: ExerciseEntry) => ({
                workout_id: entry.session.id,
                date: entry.session.date,
                sets: entry.item.list_sets.map((set: WorkSet) => WorkoutTools.set_view(set)),
                summary: SetNotation.format(entry.item.list_sets, "kg"),
                volume_kg: entry.volume,
                top_weight_kg: entry.top_weight,
                best_e1rm_kg: entry.best_e1rm,
                duration_min: entry.is_timed ? entry.duration_min : null,
                distance_km: entry.is_timed ? entry.distance_km : null,
            })),
        };
    }

    private personal_records(input: JsonObject): ToolResult {
        const document = this.repository.document();
        const exercise_text = ToolInput.optional_string(input, "exercise");
        const exercise = exercise_text === undefined ? undefined : ExerciseLibrary.resolve(document.list_exercises, exercise_text);
        const since = ToolInput.optional_date(input, "since");
        const limit = ToolInput.limit(input);
        const list_records = WorkoutStats.records(document).filter((records: ExerciseRecords) => exercise === undefined || records.exercise_id === exercise.id);
        const list_events = WorkoutStats.record_events(document)
            .filter((event: RecordEvent) => (exercise === undefined || event.exercise_id === exercise.id) && (since === undefined || event.date >= since))
            .reverse();
        return {
            summary: `Found ${ToolInput.count_text(list_events.length, "record")}${since === undefined ? "" : ` since ${since}`}`,
            ...this.clock(),
            bests: list_records.slice(0, limit).map((records: ExerciseRecords) => WorkoutTools.records_view(records)),
            recent_records: list_events.slice(0, limit).map((event: RecordEvent) => this.record_view(document, event)),
        };
    }

    private add_session_fields(input: JsonObject, session: Session, changes: SessionChanges, undo_input: JsonObject): void {
        if (input["started_at"] !== undefined) {
            changes.started_at = ToolInput.optional_clock(input, "started_at");
            undo_input["started_at"] = session.started_at;
        }
        for (const key of ["title", "note"] as const) {
            const value = input[key];
            if (value !== undefined) {
                if (value !== null && typeof value !== "string") {
                    throw new InvalidParamsError(`${key} is text`);
                }
                changes[key] = value ?? "";
                undo_input[key] = session[key];
            }
        }
        if (input["duration_min"] !== undefined) {
            changes.duration_min = ToolInput.optional_number(input, "duration_min");
            undo_input["duration_min"] = session.duration_min;
        }
    }

    private session_exercises(document: HealthDocument, input: JsonObject, key: string, unit: WeightUnit): SessionExercise[] | undefined {
        return ToolInput.objects(input, key, "an object with exercise and sets")?.map((entry: JsonObject) => {
            const exercise = ExerciseLibrary.resolve(document.list_exercises, ToolInput.string(entry, "exercise"));
            return {
                id: HealthModel.new_id("item"),
                exercise_id: exercise.id,
                note: ToolInput.optional_string(entry, "note") ?? "",
                list_sets: WorkoutTools.sets(entry, unit, exercise),
            };
        });
    }

    private session_view(document: HealthDocument, session: Session): JsonObject {
        const list_records = WorkoutStats.record_events(document).filter((event: RecordEvent) => event.session_id === session.id);
        return {
            id: session.id,
            date: session.date,
            started_at: session.started_at,
            title: WorkoutModel.session_title(document, session),
            duration_min: session.duration_min,
            note: session.note,
            volume_kg: WorkoutStats.session_volume(session),
            work_sets: WorkoutStats.session_sets(session),
            exercises: session.list_exercises.map((item: SessionExercise) => {
                const exercise = ExerciseLibrary.find(document.list_exercises, item.exercise_id);
                const progression = WorkoutStats.progression(document, session, item);
                return {
                    item_id: item.id,
                    exercise_id: item.exercise_id,
                    name: exercise?.name ?? item.exercise_id,
                    zh: exercise?.zh ?? "",
                    summary: SetNotation.format(item.list_sets, "kg"),
                    sets: item.list_sets.map((set: WorkSet) => WorkoutTools.set_view(set)),
                    volume_kg: WorkoutStats.volume(item.list_sets),
                    note: item.note,
                    against_last_time: {
                        direction: progression.direction,
                        change_percent: progression.change === null ? null : Math.round(progression.change * 1000) / 10,
                        compared_by: progression.basis,
                        last_date: progression.previous?.session.date ?? null,
                    },
                };
            }),
            records: list_records.map((event: RecordEvent) => this.record_view(document, event)),
        };
    }

    private record_view(document: HealthDocument, event: RecordEvent): JsonObject {
        const exercise = ExerciseLibrary.find(document.list_exercises, event.exercise_id);
        return {
            date: event.date,
            workout_id: event.session_id,
            exercise_id: event.exercise_id,
            name: exercise?.name ?? event.exercise_id,
            zh: exercise?.zh ?? "",
            record: WorkoutTools.MAP_METRIC_TITLES[event.metric],
            metric: event.metric,
            value: event.value,
            previous_best: event.previous,
            unit: WorkoutTools.MAP_METRIC_UNITS[event.metric],
        };
    }

    private describe(document: HealthDocument, session: Session): string {
        const sets = WorkoutStats.session_sets(session);
        return `${WorkoutModel.session_title(document, session)} on ${HealthTime.short(session.date)} (${ToolInput.count_text(session.list_exercises.length, "exercise")}, ${ToolInput.count_text(sets, "set")})`;
    }

    private clock(): JsonObject {
        return {
            today: HealthTime.date_key(this.repository.now()),
            display_unit: this.repository.weight_unit(),
        };
    }

    private sessions_to_delete(document: HealthDocument, input: JsonObject): Session[] {
        const list_ids = ToolInput.strings(input, "ids") ?? [];
        const single = ToolInput.optional_string(input, "id");
        if (single !== undefined) {
            list_ids.push(single);
        }
        if (list_ids.length === 0) {
            throw new InvalidParamsError("name the workout with id, or several with ids");
        }
        return list_ids.map((id: string) => this.require_session(document, id));
    }

    private require_session(document: HealthDocument, id: string): Session {
        const session = HealthModel.session(document, id.trim());
        if (session === undefined) {
            throw new HealthError(`there is no workout ${id}; find it with list_workouts`);
        }
        return session;
    }

    private static sets(entry: JsonObject, unit: WeightUnit, exercise: Exercise): WorkSet[] {
        const notation = ToolInput.optional_string(entry, "notation");
        if (notation !== undefined) {
            return SetNotation.parse(notation, unit);
        }
        const list_raw = ToolInput.objects(entry, "sets", "an object with reps and weight, or duration_min and distance_km");
        if (list_raw === undefined || list_raw.length === 0) {
            throw new InvalidParamsError(`give ${exercise.name}'s sets, as a list or as notation such as 80kg 5x5 or 5 km in 28 min`);
        }
        return list_raw.map((raw: JsonObject) => {
            const duration_min = ToolInput.optional_number(raw, "duration_min");
            const distance_km = ToolInput.optional_number(raw, "distance_km");
            const is_timed = duration_min !== null || distance_km !== null;
            const reps = raw["reps"] ?? (is_timed ? 0 : undefined);
            if (typeof reps !== "number" || !Number.isInteger(reps) || reps < 0) {
                throw new InvalidParamsError(is_timed ? "a set's reps is a whole number" : "give a set's reps, or for cardio its duration_min or distance_km");
            }
            const weight = ToolInput.optional_number(raw, "weight");
            return WorkoutModel.check_set({
                reps,
                weight_kg: weight === null ? null : Weight.to_kg(weight, unit),
                rir: ToolInput.optional_number(raw, "rir"),
                kind: raw["warmup"] === true ? "warmup" : "work",
                duration_min,
                distance_km,
            });
        });
    }

    private static exercise_input(item: SessionExercise): JsonObject {
        return {
            exercise: item.exercise_id,
            note: item.note,
            sets: item.list_sets.map((set: WorkSet) => ({
                reps: set.reps,
                weight: set.weight_kg,
                rir: set.rir,
                warmup: set.kind === "warmup",
                duration_min: set.duration_min,
                distance_km: set.distance_km,
            })),
        };
    }

    private static exercise_view(exercise: Exercise): JsonObject {
        return {
            id: exercise.id,
            name: exercise.name,
            zh: exercise.zh,
            body_part: exercise.body_part,
            target: exercise.target,
            equipment: exercise.equipment,
            custom: exercise.is_custom,
        };
    }

    private static set_view(set: WorkSet): JsonObject {
        const view: JsonObject = WorkoutModel.is_timed(set) ? {} : { reps: set.reps };
        view["weight_kg"] = set.weight_kg;
        if (set.duration_min !== null) {
            view["duration_min"] = set.duration_min;
        }
        if (set.distance_km !== null) {
            view["distance_km"] = set.distance_km;
        }
        if (set.duration_min !== null && set.distance_km !== null) {
            view["pace"] = SetNotation.pace_text(set.duration_min, set.distance_km);
        }
        if (set.rir !== null) {
            view["rir"] = set.rir;
        }
        if (set.kind === "warmup") {
            view["warmup"] = true;
        }
        return view;
    }

    private static records_view(records: ExerciseRecords): JsonObject {
        const exercise = ExerciseLibrary.library().get(records.exercise_id);
        return {
            exercise_id: records.exercise_id,
            name: exercise?.name ?? records.exercise_id,
            zh: exercise?.zh ?? "",
            heaviest_kg: records.weight,
            best_e1rm_kg: records.e1rm,
            best_set_kg: records.set_volume,
            most_reps: records.reps,
            farthest_km: records.distance,
            longest_min: records.duration,
            workouts: records.sessions,
            last_done: records.last_date,
        };
    }
}
