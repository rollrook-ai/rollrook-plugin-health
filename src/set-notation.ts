import type { WeightUnit } from "./weight.js";
import { Weight } from "./weight.js";
import { WorkoutError } from "./workout-error.js";
import type { WorkSet } from "./workout-model.js";
import { WorkoutModel } from "./workout-model.js";

/**
 * Sets as people write them, read into sets: `80kg 5x5`, `5×5 @ 80`,
 * `3x8-12 60 kg rir 2`, `12,10,8 @ 20`, `bw 3x12`, `5组5次 80公斤`, and
 * several groups joined by `;`, `+` or commas, such as `60x5, 80x3, 100x1`
 * (weight x reps, one set each).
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

    /**
     * @param text - one or more groups of sets
     * @param unit - the unit of a weight written without one
     * @returns the sets, in order
     * @throws WorkoutError when a group cannot be read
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
            throw new WorkoutError(`${text} names no sets; write them as 80kg 5x5`);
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
        const is_uniform = list_work.every((set: WorkSet) => set.reps === first.reps && set.weight_kg === first.weight_kg);
        if (is_uniform) {
            const load = first.weight_kg === null ? "" : ` @ ${Weight.format(first.weight_kg, unit)}`;
            return `${list_work.length} × ${first.reps}${load}`;
        }
        return list_work.map((set: WorkSet) => set.weight_kg === null ? `${set.reps}` : `${Weight.number(Weight.from_kg(set.weight_kg, unit))} × ${set.reps}`).join(", ");
    }

    private static group(raw: string, unit: WeightUnit): WorkSet[] {
        let text = raw.toLowerCase()
            .replace(/[×＊*✕]/g, "x")
            .replace(/，/g, ",")
            .replace(/公斤|千克/g, "kg")
            .replace(/磅/g, "lb");
        const kind = SetNotation.WARMUP.test(text) ? "warmup" : "work";
        text = text.replace(SetNotation.WARMUP, " ");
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
            throw new WorkoutError(`${raw.trim()} gives no sets and reps; write them as 5x5`);
        }
        if (list_reps.length > WorkoutModel.MAX_SETS) {
            throw new WorkoutError(`${raw.trim()} is more sets than one exercise holds`);
        }
        return list_reps.map((reps: number) => WorkoutModel.check_set({ reps, weight_kg, rir, kind }));
    }
}
