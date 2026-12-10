import type { BodyPart, Exercise } from "../exercise-library.js";
import { ExerciseLibrary } from "../exercise-library.js";
import { HealthError } from "../health-error.js";
import { HealthTime } from "../health-time.js";
import { SetNotation } from "../set-notation.js";
import { ToolInput } from "../tool-input.js";
import { Weight } from "../weight.js";
import type { Session, SessionExercise, WorkSet } from "../workout-model.js";
import { WorkoutModel } from "../workout-model.js";
import type { RecordEvent, RecordMetric } from "../workout-stats.js";
import { WorkoutStats } from "../workout-stats.js";
import type { BoardControl } from "./board-controls.js";
import { BoardControls } from "./board-controls.js";
import { Dom } from "./dom.js";
import { ExerciseFilter } from "./exercise-filter.js";
import { ExerciseMedia } from "./exercise-media.js";
import { ExercisePicker } from "./exercise-picker.js";
import { ExerciseSheet } from "./exercise-sheet.js";
import { Fields } from "./fields.js";
import type { HealthBoard, WorkoutPane } from "./health-board.js";
import { Icons } from "./icons.js";
import { Segmented } from "./segmented.js";
import { WorkoutLog } from "./workout-log.js";

/**
 * The Workout page. Log: the day's exercises, each with its moving picture,
 * its sets of weight and reps, or of time and distance for cardio, how it compares with last time and any
 * record it set, beside a short history and the latest records. Library:
 * every exercise, searched and filtered by body part, opened in a sheet.
 */
export class WorkoutView {
    static readonly LIST_PANES: readonly { key: WorkoutPane; label: string }[] = [
        { key: "log", label: "Log" },
        { key: "library", label: "Library" },
    ];

    static readonly HISTORY_DAYS = 8;

    static readonly RECORD_COUNT = 6;

    /** The records the Records card lists: those a lifter reads as a best. */
    static readonly SET_SHOWN_RECORDS: ReadonlySet<RecordMetric> = new Set<RecordMetric>(["weight", "e1rm", "reps", "distance", "duration"]);

    /** How many library cards show before Show more. */
    static readonly LIBRARY_PAGE = 48;

    private readonly board: HealthBoard;
    private readonly panes: Segmented;
    private readonly day: BoardControl;
    private readonly log = Dom.element("div", "workout-log");
    private readonly exercises = Dom.element("div", "log-exercises");
    private readonly history = Dom.element("div", "history-list");
    private readonly records = Dom.element("div", "record-list");
    private readonly library = Dom.element("div", "library");
    private readonly grid = Dom.element("div", "library-grid");
    private readonly more = Dom.element("button", "more-button", "Show more");
    private library_shown = WorkoutView.LIBRARY_PAGE;
    private library_key = "";
    private library_drawn = "";
    private log_drawn = "";

    /**
     * @param board - the page's board
     * @param host - the element it draws in
     */
    constructor(board: HealthBoard, host: HTMLElement) {
        this.board = board;
        this.panes = new Segmented({
            label: "Show",
            list_choices: WorkoutView.LIST_PANES,
            class_name: "segmented pane-control",
            on_select: (key: string) => board.select_pane(key === "library" ? "library" : "log"),
        });
        this.day = BoardControls.day(board);
        const add = Dom.element("button", "rr-primary add-button");
        add.type = "button";
        add.append(Dom.icon(Icons.PLUS, "button-icon"), Dom.element("span", "", "Exercise"));
        add.addEventListener("click", () => this.pick());
        const log_card = Dom.element("section", "card log-card domain-workout");
        const log_header = Dom.element("div", "card-header");
        log_header.append(this.day.element, Dom.element("span", "rr-grow"), add);
        log_card.append(log_header, this.exercises);
        const side = Dom.element("div", "side-stack");
        side.append(WorkoutView.side_card("History", this.history), WorkoutView.side_card("Records", this.records));
        this.log.append(log_card, side);
        const filter = new ExerciseFilter({
            text: board.search_text,
            body_part: board.body_part,
            on_change: (text: string, body_part: BodyPart | null) => {
                board.search_text = text;
                board.select_body_part(body_part);
            },
        });
        this.more.type = "button";
        this.more.addEventListener("click", () => {
            this.library_shown += WorkoutView.LIBRARY_PAGE;
            this.render_library();
        });
        this.library.append(filter.element, this.grid, this.more);
        const top = Dom.element("div", "pane-bar");
        top.append(this.panes.element);
        const page = Dom.element("div", "page-stack");
        page.append(top, this.log, this.library);
        host.append(page);
    }

    /** Draw the page from the board. */
    render(): void {
        this.panes.show(this.board.workout_pane);
        const is_log = this.board.workout_pane === "log";
        this.log.hidden = !is_log;
        this.library.hidden = is_log;
        if (is_log) {
            this.day.render();
            const drawn = `${this.board.document.revision}|${this.board.day}|${this.board.today}|${this.board.weight_unit}`;
            if (drawn !== this.log_drawn) {
                this.log_drawn = drawn;
                this.render_log();
                this.render_history();
                this.render_records();
            }
        } else {
            this.render_library();
        }
        ExerciseMedia.prune();
    }

    private pick(): void {
        const board = this.board;
        ExercisePicker.open(board.document.list_exercises, board.day === board.today ? "Add to today" : `Add to ${HealthTime.short(board.day)}`, (list_ids: string[]) => WorkoutLog.add(board, list_ids));
    }

    private render_log(): void {
        const board = this.board;
        const focus_key = document.activeElement instanceof HTMLElement ? document.activeElement.dataset["focus"] : undefined;
        const list_sessions = WorkoutModel.sessions_on(board.document, board.day);
        const list_cards: HTMLElement[] = [];
        for (const session of list_sessions) {
            for (const item of session.list_exercises) {
                list_cards.push(this.exercise_card(session, item));
            }
        }
        if (list_cards.length === 0) {
            const empty = Dom.element("button", "log-empty");
            empty.type = "button";
            empty.append(Dom.icon(Icons.DUMBBELL, "log-empty-icon"), Dom.element("span", "", board.day === board.today ? "Nothing logged today" : "Nothing logged"));
            empty.addEventListener("click", () => this.pick());
            list_cards.push(empty);
        }
        this.exercises.replaceChildren(...list_cards);
        if (focus_key !== undefined) {
            this.exercises.querySelector<HTMLElement>(`[data-focus="${CSS.escape(focus_key)}"]`)?.focus({ preventScroll: true });
        }
    }

    private exercise_card(session: Session, item: SessionExercise): HTMLElement {
        const board = this.board;
        const exercise = ExerciseLibrary.find(board.document.list_exercises, item.exercise_id);
        const card = Dom.element("article", "log-exercise");
        const head = Dom.element("div", "log-exercise-head");
        const names = Dom.element("button", "log-exercise-names");
        names.type = "button";
        names.title = "Open in the library";
        names.append(Dom.element("span", "log-exercise-name", exercise === undefined ? item.exercise_id : ExerciseLibrary.title(exercise)));
        if (exercise !== undefined) {
            names.append(Dom.element("span", "log-exercise-detail", `${exercise.zh === "" ? "" : `${ExerciseLibrary.english(exercise)} · `}${ExerciseLibrary.capitalize(exercise.target)}`));
            names.addEventListener("click", () => ExerciseSheet.open(board, exercise));
        }
        const badges = Dom.element("div", "log-badges");
        const progression = WorkoutStats.progression(board.document, session, item);
        if (progression.direction !== "first" && progression.change !== null) {
            const percent = Math.round(Math.abs(progression.change) * 100);
            const chip = Dom.element("span", `trend is-${progression.direction}`);
            chip.title = progression.previous === undefined ? "" : `Against ${HealthTime.short(progression.previous.session.date)}`;
            chip.append(
                Dom.icon(progression.direction === "up" ? Icons.ARROW_UP : progression.direction === "down" ? Icons.ARROW_DOWN : Icons.EQUAL, "trend-icon"),
                Dom.element("span", "", progression.direction === "same" ? "Same" : `${percent}%`),
            );
            badges.append(chip);
        }
        const list_records = WorkoutStats.record_events(board.document).filter((event: RecordEvent) => event.session_id === session.id && event.exercise_id === item.exercise_id);
        if (list_records.length > 0) {
            const trophy = Dom.element("span", "record-badge");
            trophy.title = list_records.map((event: RecordEvent) => WorkoutView.record_text(event, board)).join("\n");
            trophy.append(Dom.icon(Icons.TROPHY, "trend-icon"), Dom.element("span", "", "PR"));
            badges.append(trophy);
        }
        const remove = Dom.icon_button(Icons.TRASH, "Remove from the log", "icon-button is-quiet");
        remove.addEventListener("click", () => WorkoutLog.remove(board, session, item.id));
        badges.append(remove);
        head.append(names, badges);
        const body = Dom.element("div", "log-exercise-body");
        body.append(this.sets_table(session, item));
        const media = exercise === undefined ? Dom.element("span", "log-exercise-media") : ExerciseMedia.picture(exercise, "log-exercise-media");
        ExerciseMedia.play_on_hover(media);
        card.append(media, head, body);
        return card;
    }

    private sets_table(session: Session, item: SessionExercise): HTMLElement {
        if (WorkoutModel.is_cardio(this.board.document, item.exercise_id)) {
            return this.cardio_table(session, item);
        }
        const board = this.board;
        const unit = board.weight_unit;
        const table = Dom.element("div", "sets");
        const header = Dom.element("div", "set-row is-header");
        header.append(Dom.element("span", "", "Set"), Dom.element("span", "", unit), Dom.element("span", "", "Reps"), Dom.element("span"));
        table.append(header);
        let work_index = 0;
        item.list_sets.forEach((set: WorkSet, index: number) => {
            const row = Dom.element("div", set.kind === "warmup" ? "set-row is-warmup" : "set-row");
            const kind = Dom.element("button", "set-index", set.kind === "warmup" ? "W" : String(++work_index));
            kind.type = "button";
            kind.title = set.kind === "warmup" ? "Make it a work set" : "Make it a warm-up";
            kind.addEventListener("click", () => this.write_set(session, item, index, { ...set, kind: set.kind === "warmup" ? "work" : "warmup" }));
            const weight = Fields.number(set.weight_kg === null ? null : Weight.round(Weight.from_kg(set.weight_kg, unit)), "0.5");
            weight.className = "set-input";
            weight.placeholder = "BW";
            weight.dataset["focus"] = `${item.id}-${index}-weight`;
            weight.setAttribute("aria-label", `Set ${index + 1} weight`);
            const reps = Fields.number(set.reps, "1");
            reps.className = "set-input";
            reps.dataset["focus"] = `${item.id}-${index}-reps`;
            reps.setAttribute("aria-label", `Set ${index + 1} reps`);
            weight.addEventListener("change", () => {
                const value = Fields.read_number(weight);
                this.write_set(session, item, index, { ...set, weight_kg: value === null || value <= 0 ? null : Weight.to_kg(value, unit) });
            });
            reps.addEventListener("change", () => {
                const value = Fields.read_number(reps);
                if (value === null || value < 0 || !Number.isInteger(value)) {
                    Fields.shake(reps);
                    return;
                }
                this.write_set(session, item, index, { ...set, reps: value });
            });
            const remove = Dom.icon_button(Icons.MINUS, "Remove the set", "icon-button is-quiet set-remove");
            remove.addEventListener("click", () => WorkoutLog.change_sets(board, session, item.id, item.list_sets.filter((_kept: WorkSet, kept_index: number) => kept_index !== index)));
            row.append(kind, weight, reps, remove);
            table.append(row);
        });
        const add = Dom.element("button", "add-set");
        add.type = "button";
        add.append(Dom.icon(Icons.PLUS, "button-icon"), Dom.element("span", "", "Set"));
        add.addEventListener("click", () => {
            const last = item.list_sets.at(-1) ?? WorkoutModel.NEW_SET;
            WorkoutLog.change_sets(board, session, item.id, [...item.list_sets, { ...last, kind: "work" }]);
        });
        table.append(add);
        return table;
    }

    private cardio_table(session: Session, item: SessionExercise): HTMLElement {
        const board = this.board;
        const table = Dom.element("div", "sets is-cardio");
        const header = Dom.element("div", "set-row is-header");
        header.append(Dom.element("span", "", "Set"), Dom.element("span", "", "Time"), Dom.element("span", "", "km"), Dom.element("span", "", "Pace"), Dom.element("span"));
        table.append(header);
        let work_index = 0;
        item.list_sets.forEach((set: WorkSet, index: number) => {
            const row = Dom.element("div", set.kind === "warmup" ? "set-row is-warmup" : "set-row");
            const kind = Dom.element("button", "set-index", set.kind === "warmup" ? "W" : String(++work_index));
            kind.type = "button";
            kind.title = set.kind === "warmup" ? "Make it a work set" : "Make it a warm-up";
            kind.addEventListener("click", () => this.write_set(session, item, index, { ...set, kind: set.kind === "warmup" ? "work" : "warmup" }));
            const time = Fields.input(set.duration_min === null ? "" : SetNotation.clock_text(set.duration_min), "min");
            time.className = "set-input";
            time.inputMode = "decimal";
            time.title = "Minutes, or minutes and seconds as 27:30";
            time.dataset["focus"] = `${item.id}-${index}-time`;
            time.setAttribute("aria-label", `Set ${index + 1} time`);
            time.addEventListener("change", () => {
                let duration_min: number | null;
                try {
                    duration_min = SetNotation.read_clock(time.value);
                } catch (err: unknown) {
                    if (err instanceof HealthError) {
                        Fields.shake(time);
                        return;
                    }
                    throw err;
                }
                this.write_set(session, item, index, { ...set, duration_min });
            });
            const distance = Fields.number(set.distance_km, "0.01");
            distance.className = "set-input";
            distance.placeholder = "–";
            distance.dataset["focus"] = `${item.id}-${index}-distance`;
            distance.setAttribute("aria-label", `Set ${index + 1} distance in kilometres`);
            distance.addEventListener("change", () => {
                const value = Fields.read_number(distance);
                if (value !== null && value < 0) {
                    Fields.shake(distance);
                    return;
                }
                this.write_set(session, item, index, { ...set, distance_km: value === null || value === 0 ? null : value });
            });
            const pace = Dom.element("span", "set-pace", set.duration_min !== null && set.distance_km !== null ? SetNotation.pace_text(set.duration_min, set.distance_km) : "–");
            const remove = Dom.icon_button(Icons.MINUS, "Remove the set", "icon-button is-quiet set-remove");
            remove.addEventListener("click", () => WorkoutLog.change_sets(board, session, item.id, item.list_sets.filter((_kept: WorkSet, kept_index: number) => kept_index !== index)));
            row.append(kind, time, distance, pace, remove);
            table.append(row);
        });
        const add = Dom.element("button", "add-set");
        add.type = "button";
        add.append(Dom.icon(Icons.PLUS, "button-icon"), Dom.element("span", "", "Set"));
        add.addEventListener("click", () => {
            const last = item.list_sets.at(-1) ?? WorkoutModel.NEW_CARDIO_SET;
            WorkoutLog.change_sets(board, session, item.id, [...item.list_sets, { ...last, kind: "work" }]);
        });
        table.append(add);
        return table;
    }

    private write_set(session: Session, item: SessionExercise, index: number, set: WorkSet): void {
        WorkoutLog.change_sets(this.board, session, item.id, item.list_sets.map((kept: WorkSet, kept_index: number) => kept_index === index ? set : kept));
    }

    private render_history(): void {
        const board = this.board;
        const list_sessions = WorkoutModel.chronological(board.document.list_sessions).reverse();
        const list_days: string[] = [];
        for (const session of list_sessions) {
            if (!list_days.includes(session.date)) {
                list_days.push(session.date);
            }
            if (list_days.length >= WorkoutView.HISTORY_DAYS) {
                break;
            }
        }
        this.history.replaceChildren(...list_days.map((date: string) => {
            const list_day = list_sessions.filter((session: Session) => session.date === date);
            const row = Dom.element("button", "history-row");
            row.type = "button";
            row.classList.toggle("is-selected", date === board.day);
            const sets = list_day.reduce((sum: number, session: Session) => sum + WorkoutStats.session_lifted_sets(session), 0);
            const volume = list_day.reduce((sum: number, session: Session) => sum + WorkoutStats.session_volume(session), 0);
            const minutes = list_day.reduce((sum: number, session: Session) => sum + WorkoutStats.session_set_minutes(session), 0);
            const distance = list_day.reduce((sum: number, session: Session) => sum + WorkoutStats.session_distance(session), 0);
            const list_details: string[] = [];
            if (sets > 0) {
                list_details.push(ToolInput.count_text(sets, "set"));
                if (volume > 0) {
                    list_details.push(Weight.volume(volume, board.weight_unit));
                }
            }
            if (distance > 0) {
                list_details.push(SetNotation.distance_text(distance));
            }
            if (minutes > 0) {
                list_details.push(SetNotation.duration_text(minutes));
            }
            const day = HealthTime.day_start(date);
            const badge = Dom.element("span", "date-badge");
            badge.append(
                Dom.element("span", "date-badge-day", String(day.getDate())),
                Dom.element("span", "date-badge-month", day.toLocaleDateString("en-GB", { month: "short" })),
            );
            const words = Dom.element("span", "history-words");
            words.append(
                Dom.element("span", "history-title", list_day.map((session: Session) => WorkoutModel.session_title(board.document, session)).join(" · ")),
                Dom.element("span", "history-detail", list_details.join(" · ")),
            );
            row.append(badge, words);
            row.addEventListener("click", () => board.select_day(date));
            return row;
        }));
        if (list_days.length === 0) {
            this.history.append(Dom.element("div", "empty", "No workouts yet"));
        }
    }

    private render_records(): void {
        const board = this.board;
        const list_events = WorkoutStats.record_events(board.document)
            .filter((event: RecordEvent) => WorkoutView.SET_SHOWN_RECORDS.has(event.metric))
            .reverse();
        const list_shown: RecordEvent[] = [];
        for (const event of list_events) {
            if (!list_shown.some((shown: RecordEvent) => shown.exercise_id === event.exercise_id)) {
                list_shown.push(event);
            }
            if (list_shown.length >= WorkoutView.RECORD_COUNT) {
                break;
            }
        }
        this.records.replaceChildren(...list_shown.map((event: RecordEvent) => {
            const exercise = ExerciseLibrary.find(board.document.list_exercises, event.exercise_id);
            const row = Dom.element("button", "record-row");
            row.type = "button";
            row.append(
                Dom.icon(Icons.TROPHY, "record-icon"),
                Dom.element("span", "record-name", exercise === undefined ? event.exercise_id : ExerciseLibrary.title(exercise)),
                Dom.element("span", "record-value", WorkoutView.record_value(event, board)),
            );
            row.title = `${WorkoutView.record_text(event, board)} · ${HealthTime.short(event.date)}`;
            row.addEventListener("click", () => board.select_day(event.date));
            return row;
        }));
        if (list_shown.length === 0) {
            this.records.append(Dom.element("div", "empty", "No records yet"));
        }
    }

    private render_library(): void {
        const board = this.board;
        const list_exercises = board.list_exercises;
        const key = `${board.search_text}|${board.body_part ?? ""}|${board.document.list_exercises.length}`;
        if (key !== this.library_key) {
            this.library_key = key;
            this.library_shown = WorkoutView.LIBRARY_PAGE;
        }
        const drawn = `${key}|${this.library_shown}`;
        if (drawn === this.library_drawn) {
            return;
        }
        this.library_drawn = drawn;
        const list_shown = list_exercises.slice(0, this.library_shown);
        this.grid.replaceChildren(...list_shown.map((exercise: Exercise) => {
            const card = ExerciseFilter.card(exercise);
            card.addEventListener("click", () => ExerciseSheet.open(board, exercise));
            return card;
        }));
        if (list_exercises.length === 0) {
            this.grid.append(Dom.element("div", "empty", "No exercises"));
        }
        this.more.hidden = list_exercises.length <= list_shown.length;
        ExerciseMedia.prune();
    }

    private static side_card(title: string, list: HTMLElement): HTMLElement {
        const card = Dom.element("section", "card side-card domain-workout");
        const header = Dom.element("div", "card-header");
        header.append(Dom.element("span", "card-title", title));
        card.append(header, list);
        return card;
    }

    static readonly MAP_RECORD_NAMES: Readonly<Record<RecordMetric, string>> = {
        weight: "Heaviest",
        e1rm: "Best 1RM",
        set_volume: "Best set",
        reps: "Most reps",
        volume: "Volume",
        distance: "Farthest",
        duration: "Longest",
    };

    private static record_value(event: RecordEvent, board: HealthBoard): string {
        switch (event.metric) {
            case "reps":
                return ToolInput.count_text(event.value, "rep");
            case "distance":
                return SetNotation.distance_text(event.value);
            case "duration":
                return SetNotation.duration_text(event.value);
            default:
                return Weight.format(event.value, board.weight_unit);
        }
    }

    private static record_text(event: RecordEvent, board: HealthBoard): string {
        return `${WorkoutView.MAP_RECORD_NAMES[event.metric]}: ${WorkoutView.record_value(event, board)}`;
    }
}
