import { InvalidParamsError } from "@rollrook-ai/sdk";
import type { JsonObject, JsonValue, ToolPreview, ToolResult } from "@rollrook-ai/sdk";
import type { BodyPart, Exercise } from "./exercise-library.js";
import { ExerciseLibrary } from "./exercise-library.js";
import { SetNotation } from "./set-notation.js";
import type { WeightUnit } from "./weight.js";
import { Weight } from "./weight.js";
import { WorkoutError } from "./workout-error.js";
import type {
    Measurement,
    MeasurementChanges,
    Session,
    SessionChanges,
    SessionExercise,
    Template,
    TemplateItem,
    WorkoutDocument,
    WorkoutOp,
    WorkSet,
} from "./workout-model.js";
import { WorkoutModel } from "./workout-model.js";
import type { ExerciseEntry, ExerciseRecords, RecordEvent, RecordMetric } from "./workout-stats.js";
import { WorkoutStats } from "./workout-stats.js";
import type { PeriodUnit } from "./workout-time.js";
import { WorkoutTime } from "./workout-time.js";

/** What the tools read and change: the background view's store. */
export interface WorkoutRepository {
    /** The current document. */
    document(): WorkoutDocument;
    /** Apply a change, keep it and tell the views. */
    apply(op: WorkoutOp): Promise<WorkoutDocument>;
    /** The current moment. */
    now(): Date;
    /** The unit the user reads weights in. */
    weight_unit(): WeightUnit;
}

/**
 * The tools RollRook's assistant uses on the user's training, as the
 * manifest declares them under `contributes.raven.tools`. Weights go in and
 * out in kilograms unless a tool's `unit` says pounds. Each change returns
 * what it changed and an `undo`; deletions are previewed for the user's
 * approval first and go to the trash.
 */
export class WorkoutTools {
    /** The tools that ask the user before they run. */
    static readonly LIST_CONFIRMED_TOOLS = ["delete_workout", "delete_template", "delete_measurement"];

    /** Every tool, as the manifest names them. */
    static readonly LIST_TOOLS = [
        "list_exercises",
        "add_exercise",
        "log_workout",
        "update_workout",
        "delete_workout",
        "restore_deleted",
        "list_workouts",
        "training_summary",
        "exercise_history",
        "personal_records",
        "list_templates",
        "save_template",
        "delete_template",
        "log_measurement",
        "list_measurements",
        "delete_measurement",
    ];

    static readonly MAP_METRIC_TITLES: Readonly<Record<RecordMetric, string>> = {
        weight: "heaviest weight",
        e1rm: "estimated one-rep max",
        set_volume: "best set (weight × reps)",
        reps: "most reps in a set",
        volume: "volume",
    };

    /** The girths and body fat a measurement may hold beside body weight. */
    static readonly LIST_MEASURES = ["body_fat_pct", "waist_cm", "chest_cm", "arm_cm", "thigh_cm"] as const;

    static readonly LIST_DEFAULT_LIMIT = 30;

    static readonly LIST_MAX_LIMIT = 200;

    static readonly SEARCH_DEFAULT_LIMIT = 12;

    static readonly HISTORY_DEFAULT_LIMIT = 12;

    private readonly repository: WorkoutRepository;

    /**
     * @param repository - the store the tools act on
     */
    constructor(repository: WorkoutRepository) {
        this.repository = repository;
    }

    /**
     * Run a tool.
     *
     * @param name - the tool's name
     * @param input - its input
     * @returns what the assistant reads, with `undo` for a change
     * @throws InvalidParamsError for bad input, WorkoutError when the change cannot be made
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
            case "restore_deleted":
                return this.restore_deleted(input);
            case "list_workouts":
                return this.list_workouts(input);
            case "training_summary":
                return this.training_summary(input);
            case "exercise_history":
                return this.exercise_history(input);
            case "personal_records":
                return this.personal_records(input);
            case "list_templates":
                return this.list_templates();
            case "save_template":
                return this.save_template(input);
            case "delete_template":
                return this.delete_template(input);
            case "log_measurement":
                return this.log_measurement(input);
            case "list_measurements":
                return this.list_measurements(input);
            case "delete_measurement":
                return this.delete_measurement(input);
            default:
                throw new InvalidParamsError(`there is no tool ${name}`);
        }
    }

    /**
     * Say what a deletion would remove, for the approval card.
     *
     * @param name - one of the confirmed tools
     * @param input - its input
     * @returns one line naming what goes
     */
    preview(name: string, input: JsonObject): ToolPreview {
        const document = this.repository.document();
        if (name === "delete_workout") {
            const list_sessions = this.sessions_to_delete(document, input);
            const first = list_sessions[0];
            if (list_sessions.length === 1 && first !== undefined) {
                return { summary: `Delete ${this.describe(document, first)}.` };
            }
            return { summary: `Delete ${WorkoutTools.count_text(list_sessions.length, "workout")}.` };
        }
        if (name === "delete_template") {
            const template = this.require_template(document, WorkoutTools.string(input, "template"));
            return { summary: `Delete the template ${template.name}.` };
        }
        if (name === "delete_measurement") {
            const measurement = this.require_measurement(document, WorkoutTools.string(input, "id"));
            return { summary: `Delete the measurement of ${WorkoutTime.short(measurement.date)}.` };
        }
        throw new InvalidParamsError(`${name} runs without a preview`);
    }

    private list_exercises(input: JsonObject): ToolResult {
        const document = this.repository.document();
        const query = WorkoutTools.optional_string(input, "query") ?? "";
        const body_part_text = WorkoutTools.optional_string(input, "body_part");
        const equipment = WorkoutTools.optional_string(input, "equipment")?.toLowerCase();
        const limit = Math.min(WorkoutTools.optional_integer(input, "limit") ?? WorkoutTools.SEARCH_DEFAULT_LIMIT, WorkoutTools.LIST_MAX_LIMIT);
        const options: { body_part?: BodyPart; equipment?: string; limit: number } = { limit: limit + 1 };
        if (body_part_text !== undefined) {
            options.body_part = ExerciseLibrary.body_part(body_part_text);
        }
        if (equipment !== undefined) {
            options.equipment = equipment;
        }
        const list_found = ExerciseLibrary.search(document.list_exercises, query, options);
        return {
            summary: `Found ${WorkoutTools.count_text(Math.min(list_found.length, limit), "exercise")}`,
            exercises: list_found.slice(0, limit).map((exercise: Exercise) => WorkoutTools.exercise_view(exercise)),
            is_truncated: list_found.length > limit,
        };
    }

    private async add_exercise(input: JsonObject): Promise<ToolResult> {
        const document = this.repository.document();
        const name = WorkoutTools.string(input, "name");
        const body_part = ExerciseLibrary.body_part(WorkoutTools.string(input, "body_part"));
        const exercise = {
            id: WorkoutModel.new_id("custom"),
            name,
            body_part,
            equipment: WorkoutTools.optional_string(input, "equipment") ?? "body weight",
            target: WorkoutTools.optional_string(input, "target") ?? "",
        };
        const next = await this.repository.apply({ kind: "add_exercise", exercise });
        const added = ExerciseLibrary.find(next.list_exercises, exercise.id);
        if (added === undefined) {
            throw new WorkoutError("the exercise was not added");
        }
        return { summary: `Added the exercise ${added.name}`, exercise: WorkoutTools.exercise_view(added) };
    }

    private async log_workout(input: JsonObject): Promise<ToolResult> {
        const document = this.repository.document();
        const unit = WorkoutTools.unit(input);
        const template_text = WorkoutTools.optional_string(input, "template");
        const template = template_text === undefined ? undefined : this.require_template(document, template_text);
        const raw_exercises = input["exercises"];
        let list_exercises: SessionExercise[];
        if (raw_exercises === undefined || raw_exercises === null) {
            if (template === undefined) {
                throw new InvalidParamsError("give the exercises done, or a template done as planned");
            }
            list_exercises = template.list_items.map((item: TemplateItem) => ({
                id: WorkoutModel.new_id("item"),
                exercise_id: item.exercise_id,
                note: "",
                list_sets: Array.from({ length: item.sets }, () => ({ reps: item.reps, weight_kg: item.weight_kg, rir: null, kind: "work" as const })),
            }));
        } else {
            list_exercises = this.session_exercises(document, raw_exercises, unit);
        }
        const stamp = this.repository.now().toISOString();
        const date = WorkoutTools.optional_date(input, "date") ?? WorkoutTime.date_key(this.repository.now());
        const session: Session = {
            id: WorkoutModel.new_id("workout"),
            date,
            started_at: WorkoutTools.optional_clock(input, "started_at"),
            title: WorkoutTools.optional_string(input, "title") ?? template?.name ?? "",
            duration_min: WorkoutTools.optional_number(input, "duration_min"),
            note: WorkoutTools.optional_string(input, "note") ?? "",
            template_id: template?.id ?? null,
            list_exercises,
            source: "assistant",
            created_at: stamp,
            updated_at: stamp,
        };
        const list_same_day = document.list_sessions.filter((kept: Session) => kept.date === date).map((kept: Session) => kept.id);
        const next = await this.repository.apply({ kind: "add_session", session });
        const added = this.require_session(next, session.id);
        return {
            summary: `Logged ${this.describe(next, added)}`,
            workout: this.session_view(next, added),
            other_workouts_that_day: list_same_day,
            undo: { tool: "delete_workout", input: { ids: [added.id] } },
        };
    }

    private async update_workout(input: JsonObject): Promise<ToolResult> {
        const document = this.repository.document();
        const session = this.require_session(document, WorkoutTools.string(input, "id"));
        const unit = WorkoutTools.unit(input);
        const changes: SessionChanges = {};
        const undo_input: JsonObject = { id: session.id };
        const date = WorkoutTools.optional_date(input, "date");
        if (date !== undefined) {
            changes.date = date;
            undo_input["date"] = session.date;
        }
        if (input["started_at"] !== undefined) {
            changes.started_at = input["started_at"] === null ? null : WorkoutTools.optional_clock(input, "started_at");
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
            changes.duration_min = WorkoutTools.optional_number(input, "duration_min");
            undo_input["duration_min"] = session.duration_min;
        }
        let list_exercises = session.list_exercises;
        let is_exercises_changed = false;
        if (input["exercises"] !== undefined) {
            list_exercises = this.session_exercises(document, input["exercises"], unit);
            is_exercises_changed = true;
        }
        if (input["remove_exercises"] !== undefined) {
            const list_remove = WorkoutTools.strings(input, "remove_exercises") ?? [];
            for (const text of list_remove) {
                const before = list_exercises.length;
                const by_item = list_exercises.filter((item: SessionExercise) => item.id !== text);
                if (by_item.length < before) {
                    list_exercises = by_item;
                    continue;
                }
                const exercise = ExerciseLibrary.resolve(document.list_exercises, text);
                list_exercises = list_exercises.filter((item: SessionExercise) => item.exercise_id !== exercise.id);
                if (list_exercises.length === before) {
                    throw new WorkoutError(`the workout has no ${exercise.name}`);
                }
            }
            is_exercises_changed = true;
        }
        if (input["add_exercises"] !== undefined) {
            list_exercises = [...list_exercises, ...this.session_exercises(document, input["add_exercises"], unit)];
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
        };
    }

    private async delete_workout(input: JsonObject): Promise<ToolResult> {
        const document = this.repository.document();
        const list_sessions = this.sessions_to_delete(document, input);
        const trash_id = WorkoutModel.new_id("trash");
        await this.repository.apply({ kind: "delete_sessions", list_ids: list_sessions.map((session: Session) => session.id), trash_id });
        const first = list_sessions[0];
        return {
            summary: list_sessions.length === 1 && first !== undefined
                ? `Deleted ${this.describe(document, first)}`
                : `Deleted ${WorkoutTools.count_text(list_sessions.length, "workout")}`,
            trash_id,
            undo: { tool: "restore_deleted", input: { trash_id } },
        };
    }

    private async restore_deleted(input: JsonObject): Promise<ToolResult> {
        const trash_id = WorkoutTools.string(input, "trash_id");
        const entry = this.repository.document().list_trash.find((kept) => kept.id === trash_id);
        await this.repository.apply({ kind: "restore", trash_id });
        const count = (entry?.list_sessions.length ?? 0) + (entry?.list_templates.length ?? 0) + (entry?.list_measurements.length ?? 0);
        return { summary: `Restored ${WorkoutTools.count_text(count, "item")}` };
    }

    private list_workouts(input: JsonObject): ToolResult {
        const document = this.repository.document();
        const from = WorkoutTools.optional_date(input, "from");
        const to = WorkoutTools.optional_date(input, "to");
        const exercise_text = WorkoutTools.optional_string(input, "exercise");
        const exercise = exercise_text === undefined ? undefined : ExerciseLibrary.resolve(document.list_exercises, exercise_text);
        const text = WorkoutTools.optional_string(input, "text")?.toLowerCase();
        const limit = Math.min(WorkoutTools.optional_integer(input, "limit") ?? WorkoutTools.LIST_DEFAULT_LIMIT, WorkoutTools.LIST_MAX_LIMIT);
        const list_matches = WorkoutModel.chronological(document.list_sessions).reverse().filter((session: Session) => {
            if ((from !== undefined && session.date < from) || (to !== undefined && session.date > to)) {
                return false;
            }
            if (exercise !== undefined && !session.list_exercises.some((item: SessionExercise) => item.exercise_id === exercise.id)) {
                return false;
            }
            if (text !== undefined && !`${session.title}\n${session.note}`.toLowerCase().includes(text)) {
                return false;
            }
            return true;
        });
        return {
            summary: `Found ${WorkoutTools.count_text(list_matches.length, "workout")}`,
            ...this.clock(),
            count: list_matches.length,
            is_truncated: list_matches.length > limit,
            workouts: list_matches.slice(0, limit).map((session: Session) => this.session_view(document, session)),
        };
    }

    private training_summary(input: JsonObject): ToolResult {
        const document = this.repository.document();
        const unit_text = WorkoutTools.optional_string(input, "period") ?? "week";
        const period_unit = WorkoutTime.LIST_UNITS.find((candidate: PeriodUnit) => candidate === unit_text);
        if (period_unit === undefined) {
            throw new InvalidParamsError(`${unit_text} is not week, month or year`);
        }
        const date = WorkoutTools.optional_date(input, "date") ?? WorkoutTime.date_key(this.repository.now());
        const period = WorkoutTime.period(period_unit, WorkoutTime.day_start(date));
        const summary = WorkoutStats.summary(document, period);
        const volume_change = WorkoutStats.change(summary.volume, summary.previous_volume);
        return {
            summary: `${WorkoutTools.count_text(summary.sessions, "workout")} from ${WorkoutTime.date_key(period.start)} to ${WorkoutTime.shift_key(WorkoutTime.date_key(period.end), -1)}`,
            ...this.clock(),
            from: WorkoutTime.date_key(period.start),
            to: WorkoutTime.shift_key(WorkoutTime.date_key(period.end), -1),
            workouts: summary.sessions,
            volume_kg: summary.volume,
            work_sets: summary.work_sets,
            reps: summary.total_reps,
            minutes: summary.duration_min,
            previous: {
                from: WorkoutTime.date_key(summary.previous.start),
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
        const exercise = ExerciseLibrary.resolve(document.list_exercises, WorkoutTools.string(input, "exercise"));
        const limit = Math.min(WorkoutTools.optional_integer(input, "limit") ?? WorkoutTools.HISTORY_DEFAULT_LIMIT, WorkoutTools.LIST_MAX_LIMIT);
        const list_history = WorkoutStats.history(document, exercise.id);
        const records = WorkoutStats.records(document).find((candidate: ExerciseRecords) => candidate.exercise_id === exercise.id);
        return {
            summary: `${ExerciseLibrary.english(exercise)}: ${WorkoutTools.count_text(list_history.length, "workout")}`,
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
            })),
        };
    }

    private personal_records(input: JsonObject): ToolResult {
        const document = this.repository.document();
        const exercise_text = WorkoutTools.optional_string(input, "exercise");
        const exercise = exercise_text === undefined ? undefined : ExerciseLibrary.resolve(document.list_exercises, exercise_text);
        const since = WorkoutTools.optional_date(input, "since");
        const limit = Math.min(WorkoutTools.optional_integer(input, "limit") ?? WorkoutTools.LIST_DEFAULT_LIMIT, WorkoutTools.LIST_MAX_LIMIT);
        const list_records = WorkoutStats.records(document).filter((records: ExerciseRecords) => exercise === undefined || records.exercise_id === exercise.id);
        const list_events = WorkoutStats.record_events(document)
            .filter((event: RecordEvent) => (exercise === undefined || event.exercise_id === exercise.id) && (since === undefined || event.date >= since))
            .reverse();
        return {
            summary: `Found ${WorkoutTools.count_text(list_events.length, "record")}${since === undefined ? "" : ` since ${since}`}`,
            ...this.clock(),
            bests: list_records.slice(0, limit).map((records: ExerciseRecords) => WorkoutTools.records_view(records)),
            recent_records: list_events.slice(0, limit).map((event: RecordEvent) => this.record_view(document, event)),
        };
    }

    private list_templates(): ToolResult {
        const document = this.repository.document();
        return {
            summary: `Looked at ${WorkoutTools.count_text(document.list_templates.length, "template")}`,
            templates: document.list_templates.map((template: Template) => this.template_view(document, template)),
        };
    }

    private async save_template(input: JsonObject): Promise<ToolResult> {
        const document = this.repository.document();
        const unit = WorkoutTools.unit(input);
        const existing_text = WorkoutTools.optional_string(input, "template");
        const existing = existing_text === undefined ? undefined : this.require_template(document, existing_text);
        const workout_text = WorkoutTools.optional_string(input, "from_workout");
        let list_items: TemplateItem[] | undefined = undefined;
        if (workout_text !== undefined) {
            list_items = this.require_session(document, workout_text).list_exercises.map((item: SessionExercise) => WorkoutModel.template_item(item));
        } else if (input["exercises"] !== undefined) {
            list_items = this.template_items(document, input["exercises"], unit);
        }
        const name = WorkoutTools.optional_string(input, "name");
        const note = WorkoutTools.optional_string(input, "note");
        if (existing !== undefined) {
            const undo_input: JsonObject = {
                template: existing.id,
                name: existing.name,
                note: existing.note,
                exercises: existing.list_items.map((item: TemplateItem) => ({ exercise: item.exercise_id, sets: item.sets, reps: item.reps, weight: item.weight_kg, rest_s: item.rest_s })),
                unit: "kg",
            };
            const changes: { name?: string; note?: string; list_items?: TemplateItem[] } = {};
            if (name !== undefined) {
                changes.name = name;
            }
            if (note !== undefined) {
                changes.note = note;
            }
            if (list_items !== undefined) {
                changes.list_items = list_items;
            }
            if (Object.keys(changes).length === 0) {
                throw new InvalidParamsError("name something to change");
            }
            const next = await this.repository.apply({ kind: "update_template", id: existing.id, changes });
            const updated = this.require_template(next, existing.id);
            return { summary: `Updated the template ${updated.name}`, template: this.template_view(next, updated), undo: { tool: "save_template", input: undo_input } };
        }
        if (name === undefined) {
            throw new InvalidParamsError("a new template needs a name");
        }
        if (list_items === undefined || list_items.length === 0) {
            throw new InvalidParamsError("a new template needs exercises, or from_workout");
        }
        const stamp = this.repository.now().toISOString();
        const template: Template = {
            id: WorkoutModel.new_id("template"),
            name,
            note: note ?? "",
            color: WorkoutModel.next_color(document),
            list_items,
            created_at: stamp,
            updated_at: stamp,
        };
        const next = await this.repository.apply({ kind: "add_template", template });
        const added = this.require_template(next, template.id);
        return { summary: `Saved the template ${added.name}`, template: this.template_view(next, added), undo: { tool: "delete_template", input: { template: added.id } } };
    }

    private async delete_template(input: JsonObject): Promise<ToolResult> {
        const document = this.repository.document();
        const template = this.require_template(document, WorkoutTools.string(input, "template"));
        const trash_id = WorkoutModel.new_id("trash");
        await this.repository.apply({ kind: "delete_template", id: template.id, trash_id });
        return { summary: `Deleted the template ${template.name}`, trash_id, undo: { tool: "restore_deleted", input: { trash_id } } };
    }

    private async log_measurement(input: JsonObject): Promise<ToolResult> {
        const document = this.repository.document();
        const unit = WorkoutTools.unit(input);
        const date = WorkoutTools.optional_date(input, "date") ?? WorkoutTime.date_key(this.repository.now());
        const changes: MeasurementChanges = {};
        const weight = WorkoutTools.optional_number(input, "weight");
        if (weight !== null) {
            changes.weight_kg = Weight.to_kg(weight, unit);
        } else if (input["weight"] === null) {
            changes.weight_kg = null;
        }
        for (const key of WorkoutTools.LIST_MEASURES) {
            const value = WorkoutTools.optional_number(input, key);
            if (value !== null || input[key] === null) {
                changes[key] = value;
            }
        }
        const note = WorkoutTools.optional_string(input, "note");
        if (note !== undefined) {
            changes.note = note;
        }
        if (Object.keys(changes).length === 0) {
            throw new InvalidParamsError("give at least one measurement, such as weight");
        }
        const existing = document.list_measurements.find((measurement: Measurement) => measurement.date === date);
        if (existing !== undefined) {
            const undo_input: JsonObject = { date };
            for (const key of Object.keys(changes) as (keyof MeasurementChanges)[]) {
                undo_input[key === "weight_kg" ? "weight" : key] = existing[key] ?? null;
            }
            const next = await this.repository.apply({ kind: "update_measurement", id: existing.id, changes });
            const updated = this.require_measurement(next, existing.id);
            return {
                summary: `Updated the measurement of ${WorkoutTime.short(date)}`,
                measurement: WorkoutTools.measurement_view(updated),
                undo: { tool: "log_measurement", input: { ...undo_input, unit: "kg" } },
            };
        }
        const measurement: Measurement = {
            id: WorkoutModel.new_id("measurement"),
            date,
            weight_kg: null,
            body_fat_pct: null,
            waist_cm: null,
            chest_cm: null,
            arm_cm: null,
            thigh_cm: null,
            note: "",
            ...changes,
        };
        const next = await this.repository.apply({ kind: "add_measurement", measurement });
        const added = this.require_measurement(next, measurement.id);
        return {
            summary: `Logged the measurement of ${WorkoutTime.short(date)}`,
            measurement: WorkoutTools.measurement_view(added),
            undo: { tool: "delete_measurement", input: { id: added.id } },
        };
    }

    private list_measurements(input: JsonObject): ToolResult {
        const document = this.repository.document();
        const from = WorkoutTools.optional_date(input, "from");
        const to = WorkoutTools.optional_date(input, "to");
        const limit = Math.min(WorkoutTools.optional_integer(input, "limit") ?? WorkoutTools.LIST_DEFAULT_LIMIT, WorkoutTools.LIST_MAX_LIMIT);
        const list_matches = [...document.list_measurements]
            .filter((measurement: Measurement) => (from === undefined || measurement.date >= from) && (to === undefined || measurement.date <= to))
            .sort((first: Measurement, second: Measurement) => second.date.localeCompare(first.date));
        const list_weights = list_matches.filter((measurement: Measurement) => measurement.weight_kg !== null);
        const newest = list_weights[0]?.weight_kg ?? null;
        const oldest = list_weights[list_weights.length - 1]?.weight_kg ?? null;
        return {
            summary: `Found ${WorkoutTools.count_text(list_matches.length, "measurement")}`,
            ...this.clock(),
            weight_change_kg: newest === null || oldest === null ? null : Weight.round(newest - oldest),
            measurements: list_matches.slice(0, limit).map((measurement: Measurement) => WorkoutTools.measurement_view(measurement)),
        };
    }

    private async delete_measurement(input: JsonObject): Promise<ToolResult> {
        const document = this.repository.document();
        const measurement = this.require_measurement(document, WorkoutTools.string(input, "id"));
        const trash_id = WorkoutModel.new_id("trash");
        await this.repository.apply({ kind: "delete_measurement", id: measurement.id, trash_id });
        return { summary: `Deleted the measurement of ${WorkoutTime.short(measurement.date)}`, trash_id, undo: { tool: "restore_deleted", input: { trash_id } } };
    }

    private session_exercises(document: WorkoutDocument, raw: JsonValue | undefined, unit: WeightUnit): SessionExercise[] {
        if (!Array.isArray(raw)) {
            throw new InvalidParamsError("exercises is a list");
        }
        return raw.map((entry: JsonValue) => {
            if (entry === null || typeof entry !== "object" || Array.isArray(entry)) {
                throw new InvalidParamsError("each exercise is an object with exercise and sets");
            }
            const exercise = ExerciseLibrary.resolve(document.list_exercises, WorkoutTools.string(entry, "exercise"));
            return {
                id: WorkoutModel.new_id("item"),
                exercise_id: exercise.id,
                note: WorkoutTools.optional_string(entry, "note") ?? "",
                list_sets: WorkoutTools.sets(entry, unit, exercise),
            };
        });
    }

    private template_items(document: WorkoutDocument, raw: JsonValue | undefined, unit: WeightUnit): TemplateItem[] {
        if (!Array.isArray(raw)) {
            throw new InvalidParamsError("exercises is a list");
        }
        return raw.map((entry: JsonValue) => {
            if (entry === null || typeof entry !== "object" || Array.isArray(entry)) {
                throw new InvalidParamsError("each exercise is an object with exercise, sets and reps");
            }
            const exercise = ExerciseLibrary.resolve(document.list_exercises, WorkoutTools.string(entry, "exercise"));
            const weight = WorkoutTools.optional_number(entry, "weight");
            return {
                exercise_id: exercise.id,
                sets: WorkoutTools.optional_integer(entry, "sets") ?? 3,
                reps: WorkoutTools.optional_integer(entry, "reps") ?? 10,
                weight_kg: weight === null ? null : Weight.to_kg(weight, unit),
                rest_s: WorkoutTools.optional_number(entry, "rest_s"),
            };
        });
    }

    private session_view(document: WorkoutDocument, session: Session): JsonObject {
        const set_ids = new Set([session.id]);
        const list_records = WorkoutStats.record_events(document).filter((event: RecordEvent) => set_ids.has(event.session_id));
        return {
            id: session.id,
            date: session.date,
            started_at: session.started_at,
            title: WorkoutModel.session_title(document, session),
            duration_min: session.duration_min,
            note: session.note,
            template: session.template_id === null ? null : WorkoutModel.template(document, session.template_id)?.name ?? null,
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

    private template_view(document: WorkoutDocument, template: Template): JsonObject {
        return {
            id: template.id,
            name: template.name,
            note: template.note,
            exercises: template.list_items.map((item: TemplateItem) => {
                const exercise = ExerciseLibrary.find(document.list_exercises, item.exercise_id);
                return { exercise_id: item.exercise_id, name: exercise?.name ?? item.exercise_id, zh: exercise?.zh ?? "", sets: item.sets, reps: item.reps, weight_kg: item.weight_kg, rest_s: item.rest_s };
            }),
            times_used: document.list_sessions.filter((session: Session) => session.template_id === template.id).length,
        };
    }

    private record_view(document: WorkoutDocument, event: RecordEvent): JsonObject {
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
            unit: event.metric === "reps" ? "reps" : "kg",
        };
    }

    private describe(document: WorkoutDocument, session: Session): string {
        const sets = WorkoutStats.session_sets(session);
        return `${WorkoutModel.session_title(document, session)} on ${WorkoutTime.short(session.date)} (${WorkoutTools.count_text(session.list_exercises.length, "exercise")}, ${WorkoutTools.count_text(sets, "set")})`;
    }

    private clock(): JsonObject {
        return {
            today: WorkoutTime.date_key(this.repository.now()),
            display_unit: this.repository.weight_unit(),
        };
    }

    private sessions_to_delete(document: WorkoutDocument, input: JsonObject): Session[] {
        const list_ids = WorkoutTools.strings(input, "ids") ?? [];
        const single = WorkoutTools.optional_string(input, "id");
        if (single !== undefined) {
            list_ids.push(single);
        }
        if (list_ids.length === 0) {
            throw new InvalidParamsError("name the workout with id, or several with ids");
        }
        return list_ids.map((id: string) => this.require_session(document, id));
    }

    private require_session(document: WorkoutDocument, id: string): Session {
        const session = WorkoutModel.session(document, id.trim());
        if (session === undefined) {
            throw new WorkoutError(`there is no workout ${id}; find it with list_workouts`);
        }
        return session;
    }

    private require_template(document: WorkoutDocument, text: string): Template {
        const trimmed = text.trim();
        const lowered = trimmed.toLowerCase();
        const template = WorkoutModel.template(document, trimmed)
            ?? document.list_templates.find((candidate: Template) => candidate.name.toLowerCase() === lowered);
        if (template === undefined) {
            const names = document.list_templates.map((candidate: Template) => `${candidate.name} (${candidate.id})`).join(", ");
            throw new WorkoutError(`there is no template ${text}; the templates are: ${names === "" ? "none yet" : names}`);
        }
        return template;
    }

    private require_measurement(document: WorkoutDocument, id: string): Measurement {
        const measurement = WorkoutModel.measurement(document, id.trim());
        if (measurement === undefined) {
            throw new WorkoutError(`there is no measurement ${id}; find it with list_measurements`);
        }
        return measurement;
    }

    private static sets(entry: JsonObject, unit: WeightUnit, exercise: Exercise): WorkSet[] {
        const notation = WorkoutTools.optional_string(entry, "notation");
        const raw_sets = entry["sets"];
        if (notation !== undefined) {
            return SetNotation.parse(notation, unit);
        }
        if (!Array.isArray(raw_sets) || raw_sets.length === 0) {
            throw new InvalidParamsError(`give ${exercise.name}'s sets, as a list or as notation such as 80kg 5x5`);
        }
        return raw_sets.map((raw: JsonValue) => {
            if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
                throw new InvalidParamsError("each set is an object with reps and weight");
            }
            const reps = raw["reps"];
            if (typeof reps !== "number" || !Number.isInteger(reps) || reps < 0) {
                throw new InvalidParamsError("a set's reps is a whole number");
            }
            const weight = WorkoutTools.optional_number(raw, "weight");
            return WorkoutModel.check_set({
                reps,
                weight_kg: weight === null ? null : Weight.to_kg(weight, unit),
                rir: WorkoutTools.optional_number(raw, "rir"),
                kind: raw["warmup"] === true ? "warmup" : "work",
            });
        });
    }

    private static exercise_input(item: SessionExercise): JsonObject {
        return {
            exercise: item.exercise_id,
            note: item.note,
            sets: item.list_sets.map((set: WorkSet) => ({ reps: set.reps, weight: set.weight_kg, rir: set.rir, warmup: set.kind === "warmup" })),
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
        const view: JsonObject = { reps: set.reps, weight_kg: set.weight_kg };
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
            workouts: records.sessions,
            last_done: records.last_date,
        };
    }

    private static measurement_view(measurement: Measurement): JsonObject {
        return {
            id: measurement.id,
            date: measurement.date,
            weight_kg: measurement.weight_kg,
            body_fat_pct: measurement.body_fat_pct,
            waist_cm: measurement.waist_cm,
            chest_cm: measurement.chest_cm,
            arm_cm: measurement.arm_cm,
            thigh_cm: measurement.thigh_cm,
            note: measurement.note,
        };
    }

    private static unit(input: JsonObject): WeightUnit {
        const text = WorkoutTools.optional_string(input, "unit") ?? "kg";
        const unit = Weight.LIST_UNITS.find((candidate: WeightUnit) => candidate === text.toLowerCase());
        if (unit === undefined) {
            throw new InvalidParamsError(`${text} is not kg or lb`);
        }
        return unit;
    }

    private static string(input: JsonObject, key: string): string {
        const value = input[key];
        if (typeof value !== "string" || value.trim() === "") {
            throw new InvalidParamsError(`${key} is required, as text`);
        }
        return value;
    }

    private static optional_string(input: JsonObject, key: string): string | undefined {
        const value = input[key];
        if (value === undefined || value === null) {
            return undefined;
        }
        if (typeof value !== "string") {
            throw new InvalidParamsError(`${key} is text`);
        }
        return value.trim() === "" ? undefined : value.trim();
    }

    private static optional_date(input: JsonObject, key: string): string | undefined {
        const text = WorkoutTools.optional_string(input, key);
        return text === undefined ? undefined : WorkoutTime.read_date(text);
    }

    private static optional_clock(input: JsonObject, key: string): string | null {
        const text = WorkoutTools.optional_string(input, key);
        return text === undefined ? null : WorkoutTime.read_clock(text);
    }

    private static optional_number(input: JsonObject, key: string): number | null {
        const value = input[key];
        if (value === undefined || value === null) {
            return null;
        }
        if (typeof value !== "number" || !Number.isFinite(value)) {
            throw new InvalidParamsError(`${key} is a number`);
        }
        return value;
    }

    private static optional_integer(input: JsonObject, key: string): number | undefined {
        const value = WorkoutTools.optional_number(input, key);
        if (value === null) {
            return undefined;
        }
        if (!Number.isInteger(value) || value < 1) {
            throw new InvalidParamsError(`${key} is a whole number from 1`);
        }
        return value;
    }

    private static strings(input: JsonObject, key: string): string[] | undefined {
        const value = input[key];
        if (value === undefined || value === null) {
            return undefined;
        }
        if (!Array.isArray(value)) {
            throw new InvalidParamsError(`${key} is a list of text`);
        }
        return value.filter((item: JsonValue): item is string => typeof item === "string");
    }

    private static count_text(count: number, singular: string, plural = `${singular}s`): string {
        return `${count} ${count === 1 ? singular : plural}`;
    }
}
