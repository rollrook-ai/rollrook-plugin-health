import { InvalidParamsError } from "@rollrook-ai/sdk";
import type { JsonObject, ToolPreview, ToolResult } from "@rollrook-ai/sdk";
import { HealthError } from "./health-error.js";
import type { HealthDocument } from "./health-model.js";
import { HealthModel } from "./health-model.js";
import { HealthTime } from "./health-time.js";
import type { HealthRepository } from "./health-tools.js";
import type { SleepChanges, SleepEntry } from "./sleep-model.js";
import { SleepModel } from "./sleep-model.js";
import type { SleepPoint } from "./sleep-stats.js";
import { SleepStats } from "./sleep-stats.js";
import { ToolInput } from "./tool-input.js";

/**
 * The assistant's tools on the user's sleep: a night logged, changed or
 * deleted, the nights listed, and a period's averages and regularity
 * against the goal. A night belongs to the day the user woke up; one night
 * a day. Each change returns an `undo`; deleting asks the user first.
 */
export class SleepTools {
    /** The tools that ask the user before they run. */
    static readonly LIST_CONFIRMED_TOOLS = ["delete_sleep"];

    /** Every sleep tool, as the manifest names them. */
    static readonly LIST_TOOLS = ["log_sleep", "update_sleep", "delete_sleep", "list_sleep", "sleep_summary"];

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
            case "log_sleep":
                return this.log_sleep(input);
            case "update_sleep":
                return this.update_sleep(input);
            case "delete_sleep":
                return this.delete_sleep(input);
            case "list_sleep":
                return this.list_sleep(input);
            case "sleep_summary":
                return this.sleep_summary(input);
            default:
                throw new InvalidParamsError(`there is no tool ${name}`);
        }
    }

    /**
     * Say what deleting a night would remove, for the approval card.
     *
     * @param input - delete_sleep's input
     * @returns one line naming the night
     */
    preview(input: JsonObject): ToolPreview {
        const entry = this.find(this.repository.document(), input);
        return { summary: `Delete the night up to ${HealthTime.short(entry.date)} (${HealthTime.duration_text(entry.duration_min)}).` };
    }

    private async log_sleep(input: JsonObject): Promise<ToolResult> {
        const document = this.repository.document();
        const date = this.date_of(input);
        const existing = HealthModel.sleep_on(document, date);
        if (existing !== undefined) {
            return this.change(existing, { ...input, date }, `Updated the night up to ${HealthTime.short(date)}`);
        }
        const times = SleepTools.times(input, date, { bed_at: null, wake_at: null });
        const duration = SleepTools.duration(input) ?? SleepModel.window_min(times);
        if (duration === null) {
            throw new InvalidParamsError("give the bed and wake times, or how long the user slept");
        }
        const stamp = this.repository.now().toISOString();
        const entry: SleepEntry = {
            id: HealthModel.new_id("sleep"),
            date,
            ...times,
            duration_min: duration,
            quality: ToolInput.optional_number(input, "quality"),
            note: ToolInput.optional_string(input, "note") ?? "",
            source: "assistant",
            created_at: stamp,
            updated_at: stamp,
        };
        const next = await this.repository.apply({ kind: "add_sleep", entry });
        const added = this.require(next, entry.id);
        return {
            summary: `Logged the night up to ${HealthTime.short(added.date)}: ${HealthTime.duration_text(added.duration_min)}`,
            night: this.night_view(added),
            undo: { tool: "delete_sleep", input: { id: added.id } },
            open: { state: { tab: "sleep", date: added.date } },
        };
    }

    private async update_sleep(input: JsonObject): Promise<ToolResult> {
        const entry = this.find(this.repository.document(), input);
        return this.change(entry, input, `Updated the night up to ${HealthTime.short(entry.date)}`);
    }

    private async change(entry: SleepEntry, input: JsonObject, summary: string): Promise<ToolResult> {
        const changes: SleepChanges = {};
        const undo_input: JsonObject = { id: entry.id };
        const is_times_given = input["bed_at"] !== undefined || input["wake_at"] !== undefined;
        const target_date = ToolInput.optional_date(input, "date") ?? entry.date;
        if (is_times_given || target_date !== entry.date) {
            const times = SleepTools.times(input, target_date, SleepTools.moved(entry, target_date));
            changes.bed_at = times.bed_at;
            changes.wake_at = times.wake_at;
            changes.date = target_date;
            undo_input["bed_at"] = entry.bed_at;
            undo_input["wake_at"] = entry.wake_at;
            undo_input["date"] = entry.date;
        }
        const duration = SleepTools.duration(input) ?? (is_times_given ? SleepModel.window_min({ bed_at: changes.bed_at ?? null, wake_at: changes.wake_at ?? null }) : null);
        if (duration !== null) {
            changes.duration_min = duration;
            undo_input["duration_min"] = entry.duration_min;
        }
        if (input["quality"] !== undefined) {
            changes.quality = ToolInput.optional_number(input, "quality");
            undo_input["quality"] = entry.quality;
        }
        if (input["note"] !== undefined) {
            changes.note = ToolInput.optional_string(input, "note") ?? "";
            undo_input["note"] = entry.note;
        }
        if (Object.keys(changes).length === 0) {
            throw new InvalidParamsError("name something to change");
        }
        const next = await this.repository.apply({ kind: "update_sleep", id: entry.id, changes });
        const updated = this.require(next, entry.id);
        return {
            summary,
            night: this.night_view(updated),
            undo: { tool: "update_sleep", input: undo_input },
            open: { state: { tab: "sleep", date: updated.date } },
        };
    }

    private async delete_sleep(input: JsonObject): Promise<ToolResult> {
        const entry = this.find(this.repository.document(), input);
        const trash_id = HealthModel.new_id("trash");
        await this.repository.apply({ kind: "delete_sleep", id: entry.id, trash_id });
        return {
            summary: `Deleted the night up to ${HealthTime.short(entry.date)}`,
            trash_id,
            undo: { tool: "restore_deleted", input: { trash_id } },
        };
    }

    private list_sleep(input: JsonObject): ToolResult {
        const document = this.repository.document();
        const from = ToolInput.optional_date(input, "from");
        const to = ToolInput.optional_date(input, "to");
        const limit = ToolInput.limit(input);
        const list_matches = document.list_sleep
            .filter((entry: SleepEntry) => (from === undefined || entry.date >= from) && (to === undefined || entry.date <= to))
            .sort((first: SleepEntry, second: SleepEntry) => second.date.localeCompare(first.date));
        return {
            summary: `Found ${ToolInput.count_text(list_matches.length, "night")}`,
            today: HealthTime.date_key(this.repository.now()),
            goal_min: this.repository.goals().sleep_min,
            count: list_matches.length,
            is_truncated: list_matches.length > limit,
            nights: list_matches.slice(0, limit).map((entry: SleepEntry) => this.night_view(entry)),
        };
    }

    private sleep_summary(input: JsonObject): ToolResult {
        const document = this.repository.document();
        const goal_min = this.repository.goals().sleep_min;
        const period = ToolInput.period(input, this.repository.now());
        const summary = SleepStats.summary(document, period, goal_min);
        return {
            summary: `${ToolInput.count_text(summary.nights, "night")}, ${summary.avg_duration_min === null ? "no average" : `${HealthTime.duration_text(summary.avg_duration_min)} on average`}`,
            today: HealthTime.date_key(this.repository.now()),
            ...ToolInput.span(period),
            goal_min,
            nights: summary.nights,
            avg_duration_min: summary.avg_duration_min,
            avg_bedtime: summary.avg_bed,
            avg_wake_time: summary.avg_wake,
            bedtime_spread_min: summary.bed_spread_min,
            wake_spread_min: summary.wake_spread_min,
            nights_on_goal: summary.nights_on_goal,
            avg_quality: summary.avg_quality,
            previous: {
                from: HealthTime.date_key(summary.previous.start),
                nights: summary.previous_nights,
                avg_duration_min: summary.previous_avg_duration_min,
            },
            [period.unit === "year" ? "by_week" : "by_night"]: summary.list_points
                .filter((point: SleepPoint) => point.nights > 0)
                .map((point: SleepPoint) => ({
                    date: point.start,
                    duration_min: point.duration_min,
                    bedtime: point.bed_offset === null ? null : SleepStats.offset_clock(point.bed_offset),
                    wake_time: point.wake_offset === null ? null : SleepStats.offset_clock(point.wake_offset),
                    quality: point.quality,
                })),
        };
    }

    private night_view(entry: SleepEntry): JsonObject {
        const goal_min = this.repository.goals().sleep_min;
        return {
            id: entry.id,
            date: entry.date,
            bed_at: entry.bed_at,
            wake_at: entry.wake_at,
            duration_min: entry.duration_min,
            in_bed_min: SleepModel.window_min(entry),
            against_goal_min: entry.duration_min - goal_min,
            quality: entry.quality,
            note: entry.note,
        };
    }

    private date_of(input: JsonObject): string {
        const date = ToolInput.optional_date(input, "date");
        if (date !== undefined) {
            return date;
        }
        const wake = ToolInput.optional_string(input, "wake_at");
        if (wake !== undefined && wake.length > 5) {
            return HealthTime.read_moment(wake).slice(0, 10);
        }
        return HealthTime.date_key(this.repository.now());
    }

    private find(document: HealthDocument, input: JsonObject): SleepEntry {
        const id = ToolInput.optional_string(input, "id");
        if (id !== undefined) {
            return this.require(document, id);
        }
        const date = ToolInput.optional_date(input, "date");
        if (date === undefined) {
            throw new InvalidParamsError("name the night with id, or with date, the day woken up");
        }
        const entry = HealthModel.sleep_on(document, date);
        if (entry === undefined) {
            throw new HealthError(`no night up to ${date} is logged; find one with list_sleep`);
        }
        return entry;
    }

    private require(document: HealthDocument, id: string): SleepEntry {
        const entry = HealthModel.sleep(document, id.trim());
        if (entry === undefined) {
            throw new HealthError(`there is no night ${id}; find it with list_sleep`);
        }
        return entry;
    }

    /** The night's bed and wake moments, from times of day or whole moments, keeping those not given. */
    private static times(input: JsonObject, date: string, kept: { bed_at: string | null; wake_at: string | null }): { bed_at: string | null; wake_at: string | null } {
        const bed_text = ToolInput.optional_string(input, "bed_at");
        const wake_text = ToolInput.optional_string(input, "wake_at");
        const wake_at = wake_text === undefined
            ? input["wake_at"] === null ? null : kept.wake_at
            : wake_text.length > 5 ? HealthTime.read_moment(wake_text) : HealthTime.moment(date, HealthTime.read_clock(wake_text));
        let bed_at = bed_text === undefined ? input["bed_at"] === null ? null : kept.bed_at : null;
        if (bed_text !== undefined) {
            if (bed_text.length > 5) {
                bed_at = HealthTime.read_moment(bed_text);
            } else {
                const wake_clock = wake_at?.slice(11, 16) ?? null;
                bed_at = wake_clock === null
                    ? HealthTime.moment(HealthTime.clock_minutes(HealthTime.read_clock(bed_text)) >= SleepModel.EVENING_FROM_MIN ? HealthTime.shift_key(date, -1) : date, HealthTime.read_clock(bed_text))
                    : SleepModel.night(date, bed_text, wake_clock).bed_at;
            }
        }
        return { bed_at, wake_at };
    }

    /** A night's times moved whole to end on another day. */
    private static moved(entry: SleepEntry, date: string): { bed_at: string | null; wake_at: string | null } {
        const shift = HealthTime.days_between(date, entry.date);
        const move = (moment: string | null): string | null => moment === null ? null : HealthTime.moment(HealthTime.shift_key(moment.slice(0, 10), shift), moment.slice(11, 16));
        return { bed_at: move(entry.bed_at), wake_at: move(entry.wake_at) };
    }

    private static duration(input: JsonObject): number | null {
        const minutes = ToolInput.optional_number(input, "duration_min");
        if (minutes !== null) {
            return minutes;
        }
        const hours = ToolInput.optional_number(input, "hours");
        return hours === null ? null : Math.round(hours * HealthTime.MINUTES_PER_HOUR);
    }
}
