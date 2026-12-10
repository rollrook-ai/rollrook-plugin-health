import { HealthError } from "./health-error.js";
import type { WeightUnit } from "./weight.js";
import { Weight } from "./weight.js";
import type { WorkSet } from "./workout-model.js";
import { WorkoutModel } from "./workout-model.js";

/**
 * Sets as people write them, read into sets: `80kg 5x5`, `5×5 @ 80`,
 * `3x8-12 60 kg rir 2`, `12,10,8 @ 20`, `bw 3x12`, `5组5次 80公斤`, and
 * several groups joined by `;`, `+` or commas, such as `60x5, 80x3, 100x1`
 * (weight x reps, one set each). Cardio and timed sets are read by their
 * time and distance: `5 km in 28 min`, `27:30 5k`, `45 min`, `1.5 h`,
 * `6x400m`, `3x60s`, `3 mi`, `跑步5公里28分钟`, `骑车 45 分钟`.
 */
export class SetNotation {
    private static readonly GROUP_SEPARATOR = /[;；+\n]/;

    private static readonly LIST_SEPARATOR = /[,，]/;

    /** What marks a piece between commas as a group of its own, as `80x3` in `60x5, 80x3`. */
    private static readonly GROUP_MARK = /[x×＊*✕组]/i;

    private static readonly CHINESE_SETS = /(\d+)\s*组\s*(?:每组)?\s*(\d+)\s*(?:次|个|下)?/;

    private static readonly RIR = /\brir\s*(\d+(?:\.5)?)/;

    private static readonly WEIGHT_WITH_UNIT = /(\d+(?:\.\d+)?)\s*(kg|kgs|lb|lbs)\b/;

    private static readonly BODYWEIGHT = /\b(bw|bodyweight|body weight)\b|自重|徒手/;

    private static readonly SETS_BY_REPS = /(\d+)\s*x\s*(\d+)(?:\s*-\s*(\d+))?/;

    private static readonly REP_LIST = /(\d+(?:\s*,\s*\d+)+)/;

    private static readonly BARE_NUMBER = /@?\s*(\d+(?:\.\d+)?)/;

    private static readonly WARMUP = /\b(warm ?up|wu)\b|热身/;

    private static readonly CLOCK = /(\d+):([0-5]\d)(?::([0-5]\d))?/;

    private static readonly HOURS = /(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hours?)\b/;

    private static readonly MINUTES = /(\d+(?:\.\d+)?)\s*(?:min|mins|minutes?)\b/;

    private static readonly SECONDS = /(\d+)\s*(?:s|sec|secs|seconds?)\b/;

    private static readonly KILOMETRES = /(\d+(?:\.\d+)?)\s*(?:km|k|kilometres?|kilometers?)\b/;

    private static readonly MILES = /(\d+(?:\.\d+)?)\s*(?:mi|miles?)\b/;

    private static readonly METRES = /(\d+(?:\.\d+)?)\s*(?:m|metres?|meters?)\b/;

    /** How many sets of the time or distance: `6x` in `6x400m`, `4组` in `4组5分钟`. */
    private static readonly TIMED_COUNT = /(\d+)\s*(?:x|组)/;

    static readonly MINUTES_PER_HOUR = 60;

    static readonly SECONDS_PER_MINUTE = 60;

    static readonly METRES_PER_KM = 1000;

    static readonly KM_PER_MILE = 1.609344;

    /**
     * @param text - one or more groups of sets
     * @param unit - the unit of a weight written without one
     * @returns the sets, in order
     * @throws HealthError when a group cannot be read
     */
    static parse(text: string, unit: WeightUnit): WorkSet[] {
        const list_sets: WorkSet[] = [];
        for (const group of text.split(SetNotation.GROUP_SEPARATOR)) {
            const list_pieces = group.split(SetNotation.LIST_SEPARATOR);
            const is_list_of_groups = list_pieces.filter((piece: string) => SetNotation.GROUP_MARK.test(piece)).length > 1;
            for (const piece of is_list_of_groups ? list_pieces : [group]) {
                if (piece.trim() !== "") {
                    list_sets.push(...SetNotation.group(piece, unit));
                }
            }
        }
        if (list_sets.length === 0) {
            throw new HealthError(`${text} names no sets; write them as 80kg 5x5`);
        }
        return list_sets;
    }

    /**
     * @param list_sets - sets
     * @param unit - kg or lb
     * @returns them written short: 5 × 5 @ 80 kg, or 80 × 5, 85 × 3 when they differ
     */
    static format(list_sets: readonly WorkSet[], unit: WeightUnit): string {
        const list_work = list_sets.filter((set: WorkSet) => set.kind === "work");
        const first = list_work[0];
        if (first === undefined) {
            return list_sets.length === 0 ? "" : `${list_sets.length} warm-up`;
        }
        if (list_work.some((set: WorkSet) => WorkoutModel.is_timed(set))) {
            const is_same = list_work.every((set: WorkSet) => set.duration_min === first.duration_min && set.distance_km === first.distance_km && set.weight_kg === first.weight_kg);
            if (is_same) {
                return list_work.length === 1 ? SetNotation.set_text(first, unit) : `${list_work.length} × ${SetNotation.set_text(first, unit)}`;
            }
            return list_work.map((set: WorkSet) => SetNotation.set_text(set, unit)).join(", ");
        }
        const is_uniform = list_work.every((set: WorkSet) => set.reps === first.reps && set.weight_kg === first.weight_kg);
        if (is_uniform) {
            const load = first.weight_kg === null ? "" : ` @ ${Weight.format(first.weight_kg, unit)}`;
            return `${list_work.length} × ${first.reps}${load}`;
        }
        return list_work.map((set: WorkSet) => set.weight_kg === null ? `${set.reps}` : `${Weight.number(Weight.from_kg(set.weight_kg, unit))} × ${set.reps}`).join(", ");
    }

    /**
     * @param set - a set
     * @param unit - kg or lb
     * @returns it written out: 5 km in 28 min, 45 min, 400 m, or 8 @ 80 kg
     */
    static set_text(set: WorkSet, unit: WeightUnit): string {
        const load = set.weight_kg === null ? "" : ` @ ${Weight.format(set.weight_kg, unit)}`;
        if (set.distance_km !== null && set.duration_min !== null) {
            return `${SetNotation.distance_text(set.distance_km)} in ${SetNotation.duration_text(set.duration_min)}${load}`;
        }
        if (set.distance_km !== null) {
            return `${SetNotation.distance_text(set.distance_km)}${load}`;
        }
        if (set.duration_min !== null) {
            return `${SetNotation.duration_text(set.duration_min)}${load}`;
        }
        return `${set.reps}${load}`;
    }

    /**
     * @param minutes - a length of time
     * @returns it written out: 45 min, 1 h 5 min, 27:30, 1:02:15, 45 s
     */
    static duration_text(minutes: number): string {
        const seconds_total = Math.round(minutes * SetNotation.SECONDS_PER_MINUTE);
        const hours = Math.floor(seconds_total / (SetNotation.MINUTES_PER_HOUR * SetNotation.SECONDS_PER_MINUTE));
        const whole_minutes = Math.floor(seconds_total / SetNotation.SECONDS_PER_MINUTE) % SetNotation.MINUTES_PER_HOUR;
        const seconds = seconds_total % SetNotation.SECONDS_PER_MINUTE;
        const two = (value: number): string => String(value).padStart(2, "0");
        if (seconds !== 0) {
            if (hours === 0 && whole_minutes === 0) {
                return `${seconds} s`;
            }
            return hours > 0 ? `${hours}:${two(whole_minutes)}:${two(seconds)}` : `${whole_minutes}:${two(seconds)}`;
        }
        if (hours === 0) {
            return `${whole_minutes} min`;
        }
        return whole_minutes === 0 ? `${hours} h` : `${hours} h ${whole_minutes} min`;
    }

    /**
     * @param minutes - a set's time
     * @returns it as typed in a set's field: 28, 27:30 or 1:05:00
     */
    static clock_text(minutes: number): string {
        const seconds_total = Math.round(minutes * SetNotation.SECONDS_PER_MINUTE);
        const hours = Math.floor(seconds_total / (SetNotation.MINUTES_PER_HOUR * SetNotation.SECONDS_PER_MINUTE));
        const whole_minutes = Math.floor(seconds_total / SetNotation.SECONDS_PER_MINUTE) % SetNotation.MINUTES_PER_HOUR;
        const seconds = seconds_total % SetNotation.SECONDS_PER_MINUTE;
        const two = (value: number): string => String(value).padStart(2, "0");
        if (hours > 0) {
            return `${hours}:${two(whole_minutes)}:${two(seconds)}`;
        }
        return seconds === 0 ? String(whole_minutes) : `${whole_minutes}:${two(seconds)}`;
    }

    /**
     * @param text - a time as typed: minutes (28, 27.5), m:ss (27:30) or h:mm:ss (1:05:00)
     * @returns it in minutes, or null when blank
     * @throws HealthError when it is not a time
     */
    static read_clock(text: string): number | null {
        const trimmed = text.trim().replace(/：/g, ":");
        if (trimmed === "") {
            return null;
        }
        const list_parts = trimmed.split(":");
        if (list_parts.length > 3 || list_parts.some((part: string) => !/^\d+(?:\.\d+)?$/.test(part))) {
            throw new HealthError(`${text} is not a time; write it as 28 or 27:30`);
        }
        const list_numbers = list_parts.map(Number);
        const minutes = list_numbers.length === 3
            ? (list_numbers[0] ?? 0) * SetNotation.MINUTES_PER_HOUR + (list_numbers[1] ?? 0) + (list_numbers[2] ?? 0) / SetNotation.SECONDS_PER_MINUTE
            : list_numbers.length === 2
                ? (list_numbers[0] ?? 0) + (list_numbers[1] ?? 0) / SetNotation.SECONDS_PER_MINUTE
                : (list_numbers[0] ?? 0);
        if (minutes <= 0) {
            throw new HealthError(`${text} is not a time; write it as 28 or 27:30`);
        }
        return minutes;
    }

    /**
     * @param km - a distance
     * @returns it written out: 400 m under a kilometre, else 5 km or 21.1 km
     */
    static distance_text(km: number): string {
        if (km < 1) {
            return `${Math.round(km * SetNotation.METRES_PER_KM)} m`;
        }
        return `${Number(km.toFixed(2))} km`;
    }

    /**
     * @param duration_min - a time
     * @param distance_km - the distance covered in it
     * @returns the pace, as minutes and seconds per kilometre: 5:36 /km
     */
    static pace_text(duration_min: number, distance_km: number): string {
        const seconds_per_km = Math.round((duration_min * SetNotation.SECONDS_PER_MINUTE) / distance_km);
        const minutes = Math.floor(seconds_per_km / SetNotation.SECONDS_PER_MINUTE);
        const seconds = seconds_per_km % SetNotation.SECONDS_PER_MINUTE;
        return `${minutes}:${String(seconds).padStart(2, "0")} /km`;
    }

    private static group(raw: string, unit: WeightUnit): WorkSet[] {
        let text = raw.toLowerCase()
            .replace(/[×＊*✕]/g, "x")
            .replace(/，/g, ",")
            .replace(/：/g, ":")
            .replace(/公斤|千克/g, "kg")
            .replace(/磅/g, "lb")
            .replace(/公里|千米/g, "km")
            .replace(/英里/g, "mi")
            .replace(/米/g, "m")
            .replace(/小时/g, "h")
            .replace(/分钟|分/g, "min")
            .replace(/秒/g, "s");
        const kind = SetNotation.WARMUP.test(text) ? "warmup" : "work";
        text = text.replace(SetNotation.WARMUP, " ");
        const timed = SetNotation.timed(text, kind);
        if (timed !== null) {
            return timed;
        }
        const chinese = SetNotation.CHINESE_SETS.exec(text);
        if (chinese !== null) {
            text = text.replace(chinese[0], ` ${chinese[1]}x${chinese[2]} `);
        }
        let rir: number | null = null;
        const rir_match = SetNotation.RIR.exec(text);
        if (rir_match !== null) {
            rir = Number(rir_match[1]);
            text = text.replace(rir_match[0], " ");
        }
        let weight_kg: number | null = null;
        let has_weight = false;
        if (SetNotation.BODYWEIGHT.test(text)) {
            has_weight = true;
            text = text.replace(SetNotation.BODYWEIGHT, " ");
        }
        const with_unit = SetNotation.WEIGHT_WITH_UNIT.exec(text);
        if (with_unit !== null) {
            const written_unit: WeightUnit = with_unit[2]?.startsWith("lb") === true ? "lb" : "kg";
            weight_kg = Weight.to_kg(Number(with_unit[1]), written_unit);
            has_weight = true;
            text = text.replace(with_unit[0], " ");
        }
        let list_reps: number[] = [];
        const sets_by_reps = SetNotation.SETS_BY_REPS.exec(text);
        if (sets_by_reps !== null) {
            const first = Number(sets_by_reps[1]);
            const second = Number(sets_by_reps[2]);
            const high = sets_by_reps[3] === undefined ? second : Number(sets_by_reps[3]);
            const reps = Math.round((second + high) / 2);
            const leftover = text.replace(sets_by_reps[0], " ");
            if (!has_weight && SetNotation.BARE_NUMBER.test(leftover)) {
                list_reps = Array.from({ length: first }, () => reps);
            } else if (!has_weight && first > WorkoutModel.MAX_SETS / 4 && second <= WorkoutModel.MAX_SETS / 4) {
                weight_kg = Weight.to_kg(first, unit);
                has_weight = true;
                list_reps = [second];
            } else {
                list_reps = Array.from({ length: first }, () => reps);
            }
            text = leftover;
        } else {
            const rep_list = SetNotation.REP_LIST.exec(text);
            if (rep_list !== null) {
                list_reps = (rep_list[1] ?? "").split(",").map((part: string) => Number(part.trim()));
                text = text.replace(rep_list[0], " ");
            }
        }
        if (!has_weight) {
            const bare = SetNotation.BARE_NUMBER.exec(text);
            if (bare !== null) {
                weight_kg = Weight.to_kg(Number(bare[1]), unit);
                text = text.replace(bare[0], " ");
            }
        }
        if (list_reps.length === 0) {
            throw new HealthError(`${raw.trim()} gives no sets and reps; write them as 5x5`);
        }
        if (list_reps.length > WorkoutModel.MAX_SETS) {
            throw new HealthError(`${raw.trim()} is more sets than one exercise holds`);
        }
        return list_reps.map((reps: number) => WorkoutModel.check_set({ reps, weight_kg, rir, kind, duration_min: null, distance_km: null }));
    }

    /** Read a group of time or distance, or return null when it names neither. */
    private static timed(raw: string, kind: WorkSet["kind"]): WorkSet[] | null {
        let text = raw;
        const take = (pattern: RegExp): RegExpExecArray | null => {
            const match = pattern.exec(text);
            if (match !== null) {
                text = text.replace(match[0], " ");
            }
            return match;
        };
        let duration_min: number | null = null;
        const add_minutes = (minutes: number): void => {
            duration_min = (duration_min ?? 0) + minutes;
        };
        const clock = take(SetNotation.CLOCK);
        if (clock !== null) {
            const list_parts = [clock[1], clock[2], clock[3]].filter((part: string | undefined): part is string => part !== undefined).map(Number);
            const [first = 0, second = 0, third = 0] = list_parts;
            add_minutes(list_parts.length === 3 ? first * SetNotation.MINUTES_PER_HOUR + second + third / SetNotation.SECONDS_PER_MINUTE : first + second / SetNotation.SECONDS_PER_MINUTE);
        }
        const hours = take(SetNotation.HOURS);
        if (hours !== null) {
            add_minutes(Number(hours[1]) * SetNotation.MINUTES_PER_HOUR);
        }
        const minutes = take(SetNotation.MINUTES);
        if (minutes !== null) {
            add_minutes(Number(minutes[1]));
        }
        const seconds = take(SetNotation.SECONDS);
        if (seconds !== null) {
            add_minutes(Number(seconds[1]) / SetNotation.SECONDS_PER_MINUTE);
        }
        let distance_km: number | null = null;
        const kilometres = take(SetNotation.KILOMETRES);
        const miles = kilometres === null ? take(SetNotation.MILES) : null;
        const metres = kilometres === null && miles === null ? take(SetNotation.METRES) : null;
        if (kilometres !== null) {
            distance_km = Number(kilometres[1]);
        } else if (miles !== null) {
            distance_km = Number(miles[1]) * SetNotation.KM_PER_MILE;
        } else if (metres !== null) {
            distance_km = Number(metres[1]) / SetNotation.METRES_PER_KM;
        }
        if (duration_min === null && distance_km === null) {
            return null;
        }
        let weight_kg: number | null = null;
        const with_unit = take(SetNotation.WEIGHT_WITH_UNIT);
        if (with_unit !== null) {
            weight_kg = Weight.to_kg(Number(with_unit[1]), with_unit[2]?.startsWith("lb") === true ? "lb" : "kg");
        }
        const count_match = take(SetNotation.TIMED_COUNT);
        const count = count_match === null ? 1 : Number(count_match[1]);
        if (count < 1 || count > WorkoutModel.MAX_SETS) {
            throw new HealthError(`${raw.trim()} is more sets than one exercise holds`);
        }
        const set = WorkoutModel.check_set({ reps: 0, weight_kg, rir: null, kind, duration_min, distance_km });
        return Array.from({ length: count }, () => ({ ...set }));
    }
}
