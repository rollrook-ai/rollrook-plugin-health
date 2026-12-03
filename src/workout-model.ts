import type { BodyPart, CustomExercise } from "./exercise-library.js";
import { ExerciseLibrary } from "./exercise-library.js";
import { Weight } from "./weight.js";
import { WorkoutError } from "./workout-error.js";
import { WorkoutTime } from "./workout-time.js";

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
}

/** One exercise done in a workout, with its sets in order. */
export interface SessionExercise {
    id: string;
    exercise_id: string;
    note: string;
    list_sets: WorkSet[];
}

/** Where a workout came from. */
export type SessionSource = "manual" | "assistant";

/** One workout on one day. */
export interface Session {
    id: string;
    /** YYYY-MM-DD. */
    date: string;
    /** HH:MM, or null when not said. */
    started_at: string | null;
    /** What was trained, as the user names it: Push, 胸+背, Legs. */
    title: string;
    duration_min: number | null;
    note: string;
    /** The template it was started from, or null. */
    template_id: string | null;
    list_exercises: SessionExercise[];
    source: SessionSource;
    created_at: string;
    updated_at: string;
}

/** One exercise of a template, with the sets planned. */
export interface TemplateItem {
    exercise_id: string;
    sets: number;
    reps: number;
    weight_kg: number | null;
    /** The rest between sets in seconds, or null. */
    rest_s: number | null;
}

/** A routine the user starts workouts from. */
export interface Template {
    id: string;
    name: string;
    note: string;
    /** #rrggbb. */
    color: string;
    list_items: TemplateItem[];
    created_at: string;
    updated_at: string;
}

/** Body measurements on one day; any may be missing. */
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
    list_templates: Template[];
    list_measurements: Measurement[];
}

/** Everything the plugin keeps, in `workout.json`. */
export interface WorkoutDocument {
    version: number;
    /** Goes up by one with every change. */
    revision: number;
    list_sessions: Session[];
    list_templates: Template[];
    list_exercises: CustomExercise[];
    list_measurements: Measurement[];
    list_trash: TrashEntry[];
}

/** The fields of a workout a change may set. */
export type SessionChanges = Partial<Omit<Session, "id" | "created_at" | "updated_at" | "source">>;

/** The fields of a template a change may set. */
export type TemplateChanges = Partial<Omit<Template, "id" | "created_at" | "updated_at">>;

/** The fields of a measurement a change may set. */
export type MeasurementChanges = Partial<Omit<Measurement, "id">>;

/** A change to the document; ids are chosen by whoever makes it, so it applies the same everywhere. */
export type WorkoutOp =
    | { kind: "add_session"; session: Session }
    | { kind: "update_session"; id: string; changes: SessionChanges }
    | { kind: "delete_sessions"; list_ids: string[]; trash_id: string }
    | { kind: "add_template"; template: Template }
    | { kind: "update_template"; id: string; changes: TemplateChanges }
    | { kind: "delete_template"; id: string; trash_id: string }
    | { kind: "add_exercise"; exercise: CustomExercise }
    | { kind: "add_measurement"; measurement: Measurement }
    | { kind: "update_measurement"; id: string; changes: MeasurementChanges }
    | { kind: "delete_measurement"; id: string; trash_id: string }
    | { kind: "restore"; trash_id: string };

/**
 * The workout document and the changes made to it: workouts with their
 * exercises and sets, templates, the exercises the user added, body
 * measurements and the trash. Every change goes through `apply`, which
 * checks it and returns a new document.
 */
export class WorkoutModel {
    static readonly VERSION = 1;

    /** How many deletions the trash keeps. */
    static readonly TRASH_LIMIT = 50;

    static readonly MAX_REPS = 1000;

    static readonly MAX_RIR = 10;

    static readonly MAX_SETS = 100;

    static readonly MAX_DURATION_MIN = 24 * 60;

    static readonly COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;

    /** A color for each template in turn. */
    static readonly LIST_PALETTE = ["#8b7cf6", "#ef6f8e", "#2fbf9b", "#5aa9f0", "#e36bd0", "#4cc3e0", "#6f86f7", "#58d0b5"];

    /** The templates a new user starts with: a push, pull and legs split and a full-body day. */
    static readonly LIST_SEED_TEMPLATES: readonly { name: string; list_items: readonly [string, number, number][] }[] = [
        { name: "Push", list_items: [["0025", 4, 6], ["0426", 3, 8], ["0314", 3, 10], ["0334", 3, 15], ["0201", 3, 12]] },
        { name: "Pull", list_items: [["0652", 4, 8], ["0027", 4, 8], ["0861", 3, 10], ["0203", 3, 15], ["0294", 3, 12]] },
        { name: "Legs", list_items: [["0043", 4, 6], ["0085", 3, 8], ["0739", 3, 12], ["0586", 3, 12], ["0605", 4, 15]] },
        { name: "Full body", list_items: [["0043", 3, 8], ["0025", 3, 8], ["0027", 3, 8], ["0426", 2, 10], ["0472", 3, 12]] },
    ];

    /**
     * @returns a document with nothing in it
     */
    static empty(): WorkoutDocument {
        return {
            version: WorkoutModel.VERSION,
            revision: 0,
            list_sessions: [],
            list_templates: [],
            list_exercises: [],
            list_measurements: [],
            list_trash: [],
        };
    }

    /**
     * @param now - the current moment
     * @returns the document a new user starts with: no workouts, the seed templates
     */
    static initial(now: Date): WorkoutDocument {
        const document = WorkoutModel.empty();
        const stamp = now.toISOString();
        document.list_templates = WorkoutModel.LIST_SEED_TEMPLATES.map((seed, index: number) => ({
            id: `template-${seed.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
            name: seed.name,
            note: "",
            color: WorkoutModel.LIST_PALETTE[index % WorkoutModel.LIST_PALETTE.length] ?? "#8b7cf6",
            list_items: seed.list_items.map(([exercise_id, sets, reps]) => ({ exercise_id, sets, reps, weight_kg: null, rest_s: null })),
            created_at: stamp,
            updated_at: stamp,
        }));
        return document;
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
     * @throws WorkoutError when the change cannot be made
     */
    static apply(document: WorkoutDocument, op: WorkoutOp, now: Date): WorkoutDocument {
        const next: WorkoutDocument = structuredClone(document);
        const stamp = now.toISOString();
        switch (op.kind) {
            case "add_session":
                WorkoutModel.add_session(next, structuredClone(op.session));
                break;
            case "update_session":
                WorkoutModel.update_session(next, op.id, op.changes, stamp);
                break;
            case "delete_sessions":
                WorkoutModel.delete_sessions(next, op.list_ids, op.trash_id, stamp);
                break;
            case "add_template":
                WorkoutModel.add_template(next, structuredClone(op.template));
                break;
            case "update_template":
                WorkoutModel.update_template(next, op.id, op.changes, stamp);
                break;
            case "delete_template":
                WorkoutModel.delete_template(next, op.id, op.trash_id, stamp);
                break;
            case "add_exercise":
                WorkoutModel.add_exercise(next, structuredClone(op.exercise));
                break;
            case "add_measurement":
                WorkoutModel.add_measurement(next, structuredClone(op.measurement));
                break;
            case "update_measurement":
                WorkoutModel.update_measurement(next, op.id, op.changes);
                break;
            case "delete_measurement":
                WorkoutModel.delete_measurement(next, op.id, op.trash_id, stamp);
                break;
            case "restore":
                WorkoutModel.restore(next, op.trash_id);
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
    static session(document: WorkoutDocument, id: string): Session | undefined {
        return document.list_sessions.find((session: Session) => session.id === id);
    }

    /**
     * @param document - the document
     * @param id - a template's id
     * @returns the template, or undefined
     */
    static template(document: WorkoutDocument, id: string): Template | undefined {
        return document.list_templates.find((template: Template) => template.id === id);
    }

    /**
     * @param document - the document
     * @param id - a measurement's id
     * @returns the measurement, or undefined
     */
    static measurement(document: WorkoutDocument, id: string): Measurement | undefined {
        return document.list_measurements.find((measurement: Measurement) => measurement.id === id);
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
    static session_title(document: WorkoutDocument, session: Session): string {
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
     * @param document - the document
     * @param session - a workout
     * @returns the body part it trained most, by sets, or undefined when it has no exercise
     */
    static main_body_part(document: WorkoutDocument, session: Session): BodyPart | undefined {
        const map_sets = new Map<BodyPart, number>();
        for (const item of session.list_exercises) {
            const exercise = ExerciseLibrary.find(document.list_exercises, item.exercise_id);
            if (exercise !== undefined) {
                map_sets.set(exercise.body_part, (map_sets.get(exercise.body_part) ?? 0) + Math.max(item.list_sets.length, 1));
            }
        }
        let best: BodyPart | undefined = undefined;
        let best_count = 0;
        for (const [part, count] of map_sets) {
            if (count > best_count) {
                best = part;
                best_count = count;
            }
        }
        return best;
    }

    /**
     * @param document - the document
     * @returns the colour the next template takes
     */
    static next_color(document: WorkoutDocument): string {
        return WorkoutModel.LIST_PALETTE[document.list_templates.length % WorkoutModel.LIST_PALETTE.length] ?? "#8b7cf6";
    }

    /**
     * Check a set and round its numbers as kept.
     *
     * @param set - the set
     * @returns the set as kept
     * @throws WorkoutError when it is not a set
     */
    static check_set(set: WorkSet): WorkSet {
        if (!Number.isInteger(set.reps) || set.reps < 0 || set.reps > WorkoutModel.MAX_REPS) {
            throw new WorkoutError(`${set.reps} is not a number of reps`);
        }
        if (set.weight_kg !== null && (!Number.isFinite(set.weight_kg) || set.weight_kg < 0 || set.weight_kg > Weight.MAX_KG)) {
            throw new WorkoutError(`${set.weight_kg} kg is not a weight`);
        }
        if (set.rir !== null && (!Number.isFinite(set.rir) || set.rir < 0 || set.rir > WorkoutModel.MAX_RIR)) {
            throw new WorkoutError(`${set.rir} is not reps in reserve, 0 to ${WorkoutModel.MAX_RIR}`);
        }
        if (set.kind !== "work" && set.kind !== "warmup") {
            throw new WorkoutError(`${String(set.kind)} is not work or warmup`);
        }
        return {
            reps: set.reps,
            weight_kg: set.weight_kg === null ? null : Weight.round(set.weight_kg),
            rir: set.rir === null ? null : Math.round(set.rir * 2) / 2,
            kind: set.kind,
        };
    }

    /**
     * @param item - an exercise of a workout
     * @returns it as a template's plan: its working sets, reps and top weight
     */
    static template_item(item: SessionExercise): TemplateItem {
        const list_work = item.list_sets.filter((set: WorkSet) => set.kind === "work");
        const top = list_work.reduce<WorkSet | undefined>((best: WorkSet | undefined, set: WorkSet) => best === undefined || (set.weight_kg ?? 0) > (best.weight_kg ?? 0) ? set : best, undefined);
        return {
            exercise_id: item.exercise_id,
            sets: Math.max(list_work.length, 1),
            reps: top?.reps ?? 10,
            weight_kg: top?.weight_kg ?? null,
            rest_s: null,
        };
    }

    private static add_session(document: WorkoutDocument, session: Session): void {
        if (WorkoutModel.session(document, session.id) !== undefined) {
            throw new WorkoutError(`a workout with the id ${session.id} exists already`);
        }
        WorkoutModel.check_session(document, session);
        document.list_sessions.push(session);
    }

    private static update_session(document: WorkoutDocument, id: string, changes: SessionChanges, stamp: string): void {
        const session = WorkoutModel.require_session(document, id);
        const updated: Session = { ...session, ...structuredClone(changes), id, updated_at: stamp };
        WorkoutModel.check_session(document, updated);
        Object.assign(session, updated);
    }

    private static check_session(document: WorkoutDocument, session: Session): void {
        session.date = WorkoutTime.read_date(session.date);
        if (session.started_at !== null) {
            session.started_at = WorkoutTime.read_clock(session.started_at);
        }
        session.title = session.title.trim();
        session.note = session.note.trim();
        if (session.duration_min !== null && (!Number.isFinite(session.duration_min) || session.duration_min < 0 || session.duration_min > WorkoutModel.MAX_DURATION_MIN)) {
            throw new WorkoutError(`${session.duration_min} is not a number of minutes`);
        }
        if (session.duration_min !== null) {
            session.duration_min = Math.round(session.duration_min);
        }
        if (session.template_id !== null && WorkoutModel.template(document, session.template_id) === undefined) {
            session.template_id = null;
        }
        const set_ids = new Set<string>();
        for (const item of session.list_exercises) {
            if (set_ids.has(item.id)) {
                throw new WorkoutError(`the workout lists ${item.id} twice`);
            }
            set_ids.add(item.id);
            if (ExerciseLibrary.find(document.list_exercises, item.exercise_id) === undefined) {
                throw new WorkoutError(`there is no exercise ${item.exercise_id}`);
            }
            if (item.list_sets.length > WorkoutModel.MAX_SETS) {
                throw new WorkoutError(`${item.list_sets.length} sets is more than one exercise holds`);
            }
            item.note = item.note.trim();
            item.list_sets = item.list_sets.map((set: WorkSet) => WorkoutModel.check_set(set));
        }
    }

    private static delete_sessions(document: WorkoutDocument, list_ids: readonly string[], trash_id: string, stamp: string): void {
        if (list_ids.length === 0) {
            throw new WorkoutError("name the workouts to delete");
        }
        const set_ids = new Set(list_ids);
        const list_sessions = [...set_ids].map((id: string) => WorkoutModel.require_session(document, id));
        document.list_sessions = document.list_sessions.filter((session: Session) => !set_ids.has(session.id));
        WorkoutModel.put_in_trash(document, { id: trash_id, deleted_at: stamp, list_sessions, list_templates: [], list_measurements: [] });
    }

    private static add_template(document: WorkoutDocument, template: Template): void {
        if (WorkoutModel.template(document, template.id) !== undefined) {
            throw new WorkoutError(`a template with the id ${template.id} exists already`);
        }
        WorkoutModel.check_template(document, template);
        document.list_templates.push(template);
    }

    private static update_template(document: WorkoutDocument, id: string, changes: TemplateChanges, stamp: string): void {
        const template = WorkoutModel.require_template(document, id);
        const updated: Template = { ...template, ...structuredClone(changes), id, updated_at: stamp };
        WorkoutModel.check_template(document, updated);
        Object.assign(template, updated);
    }

    private static check_template(document: WorkoutDocument, template: Template): void {
        template.name = template.name.trim();
        template.note = template.note.trim();
        if (template.name === "") {
            throw new WorkoutError("a template needs a name");
        }
        const other = document.list_templates.find((candidate: Template) => candidate.id !== template.id && candidate.name.toLowerCase() === template.name.toLowerCase());
        if (other !== undefined) {
            throw new WorkoutError(`there is a template ${template.name} already`);
        }
        if (!WorkoutModel.COLOR_PATTERN.test(template.color)) {
            throw new WorkoutError(`${template.color} is not a color such as #8b7cf6`);
        }
        for (const item of template.list_items) {
            if (ExerciseLibrary.find(document.list_exercises, item.exercise_id) === undefined) {
                throw new WorkoutError(`there is no exercise ${item.exercise_id}`);
            }
            if (!Number.isInteger(item.sets) || item.sets < 1 || item.sets > WorkoutModel.MAX_SETS) {
                throw new WorkoutError(`${item.sets} is not a number of sets`);
            }
            const set = WorkoutModel.check_set({ reps: item.reps, weight_kg: item.weight_kg, rir: null, kind: "work" });
            item.weight_kg = set.weight_kg;
            if (item.rest_s !== null && (!Number.isFinite(item.rest_s) || item.rest_s < 0)) {
                throw new WorkoutError(`${item.rest_s} is not a rest in seconds`);
            }
        }
    }

    private static delete_template(document: WorkoutDocument, id: string, trash_id: string, stamp: string): void {
        const template = WorkoutModel.require_template(document, id);
        document.list_templates = document.list_templates.filter((kept: Template) => kept.id !== id);
        WorkoutModel.put_in_trash(document, { id: trash_id, deleted_at: stamp, list_sessions: [], list_templates: [template], list_measurements: [] });
    }

    private static add_exercise(document: WorkoutDocument, exercise: CustomExercise): void {
        exercise.name = exercise.name.trim();
        if (exercise.name === "") {
            throw new WorkoutError("an exercise needs a name");
        }
        if (!exercise.id.startsWith(ExerciseLibrary.CUSTOM_PREFIX) || ExerciseLibrary.find(document.list_exercises, exercise.id) !== undefined) {
            throw new WorkoutError(`${exercise.id} is not a new exercise id`);
        }
        const lowered = exercise.name.toLowerCase();
        const same = ExerciseLibrary.all(document.list_exercises).find((candidate) => candidate.name.toLowerCase() === lowered || candidate.zh === exercise.name);
        if (same !== undefined) {
            throw new WorkoutError(`the library has ${exercise.name} already, as ${same.id}`);
        }
        exercise.body_part = ExerciseLibrary.body_part(exercise.body_part);
        exercise.equipment = exercise.equipment.trim().toLowerCase() || "body weight";
        exercise.target = exercise.target.trim().toLowerCase();
        document.list_exercises.push(exercise);
    }

    private static add_measurement(document: WorkoutDocument, measurement: Measurement): void {
        if (WorkoutModel.measurement(document, measurement.id) !== undefined) {
            throw new WorkoutError(`a measurement with the id ${measurement.id} exists already`);
        }
        WorkoutModel.check_measurement(measurement);
        document.list_measurements.push(measurement);
    }

    private static update_measurement(document: WorkoutDocument, id: string, changes: MeasurementChanges): void {
        const measurement = WorkoutModel.require_measurement(document, id);
        const updated: Measurement = { ...measurement, ...changes, id };
        WorkoutModel.check_measurement(updated);
        Object.assign(measurement, updated);
    }

    private static check_measurement(measurement: Measurement): void {
        measurement.date = WorkoutTime.read_date(measurement.date);
        measurement.note = measurement.note.trim();
        const list_values = [measurement.weight_kg, measurement.body_fat_pct, measurement.waist_cm, measurement.chest_cm, measurement.arm_cm, measurement.thigh_cm];
        if (list_values.every((value: number | null) => value === null)) {
            throw new WorkoutError("a measurement needs at least one number");
        }
        for (const value of list_values) {
            if (value !== null && (!Number.isFinite(value) || value <= 0 || value > Weight.MAX_KG)) {
                throw new WorkoutError(`${value} is not a measurement`);
            }
        }
        if (measurement.body_fat_pct !== null && measurement.body_fat_pct >= 100) {
            throw new WorkoutError(`${measurement.body_fat_pct}% is not a body fat`);
        }
    }

    private static delete_measurement(document: WorkoutDocument, id: string, trash_id: string, stamp: string): void {
        const measurement = WorkoutModel.require_measurement(document, id);
        document.list_measurements = document.list_measurements.filter((kept: Measurement) => kept.id !== id);
        WorkoutModel.put_in_trash(document, { id: trash_id, deleted_at: stamp, list_sessions: [], list_templates: [], list_measurements: [measurement] });
    }

    private static put_in_trash(document: WorkoutDocument, entry: TrashEntry): void {
        document.list_trash.unshift(entry);
        document.list_trash = document.list_trash.slice(0, WorkoutModel.TRASH_LIMIT);
    }

    private static restore(document: WorkoutDocument, trash_id: string): void {
        const entry = document.list_trash.find((kept: TrashEntry) => kept.id === trash_id);
        if (entry === undefined) {
            throw new WorkoutError(`nothing in the trash has the id ${trash_id}`);
        }
        for (const template of entry.list_templates) {
            WorkoutModel.add_template(document, template);
        }
        for (const session of entry.list_sessions) {
            WorkoutModel.add_session(document, session);
        }
        for (const measurement of entry.list_measurements) {
            WorkoutModel.add_measurement(document, measurement);
        }
        document.list_trash = document.list_trash.filter((kept: TrashEntry) => kept.id !== trash_id);
    }

    private static require_session(document: WorkoutDocument, id: string): Session {
        const session = WorkoutModel.session(document, id);
        if (session === undefined) {
            throw new WorkoutError(`there is no workout ${id}`);
        }
        return session;
    }

    private static require_template(document: WorkoutDocument, id: string): Template {
        const template = WorkoutModel.template(document, id);
        if (template === undefined) {
            throw new WorkoutError(`there is no template ${id}`);
        }
        return template;
    }

    private static require_measurement(document: WorkoutDocument, id: string): Measurement {
        const measurement = WorkoutModel.measurement(document, id);
        if (measurement === undefined) {
            throw new WorkoutError(`there is no measurement ${id}`);
        }
        return measurement;
    }
}
