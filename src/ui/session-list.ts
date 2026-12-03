import { ExerciseLibrary } from "../exercise-library.js";
import { Weight } from "../weight.js";
import type { Session, SessionExercise, WorkoutDocument } from "../workout-model.js";
import { WorkoutModel } from "../workout-model.js";
import type { RecordEvent } from "../workout-stats.js";
import { WorkoutStats } from "../workout-stats.js";
import { WorkoutTime } from "../workout-time.js";
import { Dom } from "./dom.js";
import { Icons } from "./icons.js";
import type { WorkoutBoard } from "./workout-board.js";

/**
 * The workouts, newest first, under a heading for each month with its
 * count and volume. Each row shows what was trained, its size, how many
 * exercises went up or down against last time, and any record.
 */
export class SessionList {
    /** The most rows drawn at once; more come as the list scrolls to its end. */
    static readonly PAGE_SIZE = 80;

    static readonly ENTERING_ROWS = 24;

    private readonly board: WorkoutBoard;
    private readonly host: HTMLElement;
    private readonly is_compact: boolean;
    private shown_count = SessionList.PAGE_SIZE;
    private list_key = "";

    /**
     * @param board - the view's board
     * @param host - the scrolling element the rows go in
     * @param options - whether it is the dock's short list, and how many it shows
     */
    constructor(board: WorkoutBoard, host: HTMLElement, options: { is_compact: boolean; limit?: number }) {
        this.board = board;
        this.host = host;
        this.is_compact = options.is_compact;
        if (options.limit !== undefined) {
            this.shown_count = options.limit;
        }
        this.host.addEventListener("scroll", () => {
            if (!this.is_compact && this.host.scrollTop + this.host.clientHeight > this.host.scrollHeight - 200) {
                this.shown_count += SessionList.PAGE_SIZE;
                this.render();
            }
        });
    }

    /** Draw the rows. */
    render(): void {
        const document = this.board.client.document;
        const list_all = this.board.list_sessions;
        const list_sessions = list_all.slice(0, this.shown_count);
        const selected = this.board.selection?.kind === "session" ? this.board.selection.id : "";
        const ids = list_sessions.map((session: Session) => `${session.id}:${session.updated_at}`).join(",");
        const key = `${document.revision}|${ids}|${selected}|${this.board.weight_unit}`;
        if (key === this.list_key) {
            return;
        }
        const is_new_list = this.list_key.split("|")[1] !== ids;
        this.list_key = key;
        if (list_sessions.length === 0) {
            this.host.replaceChildren(SessionList.empty());
            return;
        }
        const set_record_sessions = new Set(WorkoutStats.record_events(document).map((event: RecordEvent) => event.session_id));
        const fragment = window.document.createDocumentFragment();
        let current_month = "";
        let group: HTMLElement | undefined = undefined;
        list_sessions.forEach((session: Session, index: number) => {
            const month = session.date.slice(0, 7);
            if (month !== current_month || group === undefined) {
                current_month = month;
                group = Dom.element("section", "day-group");
                if (!this.is_compact) {
                    group.append(this.heading(list_all, month));
                }
                fragment.append(group);
            }
            const row = this.row(document, session, set_record_sessions.has(session.id), session.id === selected);
            if (is_new_list && index < SessionList.ENTERING_ROWS && !Dom.is_reduced_motion()) {
                row.classList.add("is-entering");
                row.style.animationDelay = `${index * 16}ms`;
            }
            group.append(row);
        });
        this.host.replaceChildren(fragment);
    }

    private heading(list_all: readonly Session[], month: string): HTMLElement {
        const list_month = list_all.filter((session: Session) => session.date.startsWith(month));
        const volume = list_month.reduce((sum: number, session: Session) => sum + WorkoutStats.session_volume(session), 0);
        const heading = Dom.element("div", "day-heading");
        const title = WorkoutTime.day_start(`${month}-01`).toLocaleDateString("en-GB", { month: "long", year: "numeric" });
        heading.append(
            Dom.element("span", "day-title", title),
            Dom.element("span", "day-total", `${list_month.length} ${list_month.length === 1 ? "workout" : "workouts"} · ${Weight.volume(volume, this.board.weight_unit)}`),
        );
        return heading;
    }

    private row(document: WorkoutDocument, session: Session, has_record: boolean, is_selected: boolean): HTMLElement {
        const row = Dom.element("div", "tx-row session-row");
        row.tabIndex = 0;
        row.setAttribute("role", "button");
        row.classList.toggle("is-selected", is_selected);
        const open = (): void => this.board.select({ kind: "session", id: session.id });
        row.addEventListener("click", open);
        row.addEventListener("keydown", (event: KeyboardEvent) => {
            if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                open();
            }
        });
        row.append(SessionList.mark(document, session));
        const body = Dom.element("div", "tx-body");
        const title_line = Dom.element("div", "tx-title-line");
        title_line.append(Dom.element("span", "tx-title", WorkoutModel.session_title(document, session)));
        if (has_record) {
            const trophy = Dom.icon(Icons.TROPHY, "row-trophy");
            trophy.title = "Set a record";
            title_line.append(trophy);
        }
        body.append(title_line, this.meta(document, session));
        row.append(body);
        const figures = Dom.element("div", "tx-amount-box");
        figures.append(
            Dom.element("div", "tx-amount", Weight.volume(WorkoutStats.session_volume(session), this.board.weight_unit)),
            Dom.element("div", "tx-time", SessionList.when(session)),
        );
        row.append(figures);
        return row;
    }

    private meta(document: WorkoutDocument, session: Session): HTMLElement {
        const meta = Dom.element("div", "tx-meta");
        const sets = WorkoutStats.session_sets(session);
        const parts = [`${sets} ${sets === 1 ? "set" : "sets"}`];
        if (!this.is_compact) {
            parts.unshift(`${session.list_exercises.length} ${session.list_exercises.length === 1 ? "exercise" : "exercises"}`);
            if (session.duration_min !== null) {
                parts.push(`${session.duration_min} min`);
            }
        }
        meta.append(Dom.element("span", "", parts.join(" · ")));
        let up = 0;
        let down = 0;
        for (const item of session.list_exercises) {
            const direction = WorkoutStats.progression(document, session, item).direction;
            up += direction === "up" ? 1 : 0;
            down += direction === "down" ? 1 : 0;
        }
        if (up > 0) {
            meta.append(SessionList.trend(up, true));
        }
        if (down > 0) {
            meta.append(SessionList.trend(down, false));
        }
        return meta;
    }

    private static trend(count: number, is_up: boolean): HTMLElement {
        const chip = Dom.element("span", is_up ? "trend-chip is-up" : "trend-chip is-down");
        chip.append(Dom.icon(is_up ? Icons.ARROW_UP : Icons.ARROW_DOWN, "trend-icon"), Dom.element("span", "", String(count)));
        chip.title = `${count} ${count === 1 ? "exercise" : "exercises"} ${is_up ? "up" : "down"} on last time`;
        return chip;
    }

    private static when(session: Session): string {
        const now = new Date();
        const today = WorkoutTime.date_key(now);
        const day = session.date === today
            ? "Today"
            : session.date === WorkoutTime.shift_key(today, -1)
                ? "Yesterday"
                : WorkoutTime.day_start(session.date).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
        return session.started_at === null ? day : `${day}, ${session.started_at}`;
    }

    private static empty(): HTMLElement {
        const empty = Dom.element("div", "list-empty");
        empty.append(Dom.icon(Icons.DUMBBELL, "empty-icon"), Dom.element("div", "empty-text", "No workouts yet"));
        return empty;
    }

    /**
     * @param document - the document
     * @param session - a workout
     * @returns its round mark, in the color of the body part it trained most
     */
    static mark(document: WorkoutDocument, session: Session): HTMLElement {
        const body_part = WorkoutModel.main_body_part(document, session);
        const mark = Dom.icon(Icons.DUMBBELL, body_part === undefined ? "tx-mark is-plain" : "tx-mark");
        if (body_part !== undefined) {
            mark.style.setProperty("--tag-color", ExerciseLibrary.MAP_BODY_PART_COLORS[body_part]);
        }
        return mark;
    }

    /**
     * @param document - the document
     * @param item - an exercise of a workout
     * @returns its name in the views
     */
    static item_title(document: WorkoutDocument, item: SessionExercise): string {
        const exercise = ExerciseLibrary.find(document.list_exercises, item.exercise_id);
        return exercise === undefined ? item.exercise_id : ExerciseLibrary.title(exercise);
    }
}
