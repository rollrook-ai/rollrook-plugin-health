import { Weight } from "../weight.js";
import type { Measurement, MeasurementChanges } from "../workout-model.js";
import { WorkoutModel } from "../workout-model.js";
import { WorkoutTime } from "../workout-time.js";
import { Dom } from "./dom.js";
import { Fields } from "./fields.js";
import { Sheet } from "./sheet.js";
import type { WorkoutBoard } from "./workout-board.js";

/** A sheet for a day's body measurements: weight, body fat and girths; a day keeps one. */
export class MeasurementDialog {
    static readonly LIST_GIRTHS: readonly { key: "waist_cm" | "chest_cm" | "arm_cm" | "thigh_cm"; label: string }[] = [
        { key: "waist_cm", label: "Waist" },
        { key: "chest_cm", label: "Chest" },
        { key: "arm_cm", label: "Arm" },
        { key: "thigh_cm", label: "Thigh" },
    ];

    /**
     * Open the sheet on today's measurement, or a new one.
     *
     * @param board - the view's board
     */
    static open(board: WorkoutBoard): void {
        const document = board.client.document;
        const unit = board.weight_unit;
        const today = WorkoutTime.date_key(new Date());
        const find = (date: string): Measurement | undefined => document.list_measurements.find((measurement: Measurement) => measurement.date === date);
        const date = Fields.input(today, "", "date");
        const weight = MeasurementDialog.field(null, unit);
        const body_fat = MeasurementDialog.field(null, "%");
        const map_girths = new Map(MeasurementDialog.LIST_GIRTHS.map((girth) => [girth.key, MeasurementDialog.field(null, "cm")]));
        const fill = (measurement: Measurement | undefined): void => {
            MeasurementDialog.input(weight).value = measurement?.weight_kg === null || measurement?.weight_kg === undefined ? "" : String(Weight.from_kg(measurement.weight_kg, unit));
            MeasurementDialog.input(body_fat).value = measurement?.body_fat_pct?.toString() ?? "";
            for (const girth of MeasurementDialog.LIST_GIRTHS) {
                const holder = map_girths.get(girth.key);
                if (holder !== undefined) {
                    MeasurementDialog.input(holder).value = measurement?.[girth.key]?.toString() ?? "";
                }
            }
        };
        fill(find(today));
        date.addEventListener("change", () => fill(find(date.value)));
        const body = Dom.element("div", "form");
        const pair = Dom.element("div", "form-pair");
        pair.append(Fields.row("Weight", weight), Fields.row("Body fat", body_fat));
        const girths = Dom.element("div", "form-grid");
        for (const girth of MeasurementDialog.LIST_GIRTHS) {
            const holder = map_girths.get(girth.key);
            if (holder !== undefined) {
                girths.append(Fields.row(girth.label, holder));
            }
        }
        body.append(Fields.row("Day", date), pair, girths);
        Sheet.open({
            title: "Body measurements",
            body,
            confirm_label: "Save",
            width: 420,
            on_confirm: () => {
                if (date.value === "") {
                    Fields.shake(date);
                    return false;
                }
                const weight_value = Fields.read_number(MeasurementDialog.input(weight));
                const changes: MeasurementChanges = {
                    weight_kg: weight_value === null || weight_value <= 0 ? null : Weight.to_kg(weight_value, unit),
                    body_fat_pct: Fields.read_number(MeasurementDialog.input(body_fat)),
                };
                for (const girth of MeasurementDialog.LIST_GIRTHS) {
                    const holder = map_girths.get(girth.key);
                    changes[girth.key] = holder === undefined ? null : Fields.read_number(MeasurementDialog.input(holder));
                }
                if (Object.values(changes).every((value) => value === null)) {
                    Fields.shake(MeasurementDialog.input(weight));
                    return false;
                }
                const existing = find(date.value);
                if (existing !== undefined) {
                    return board.send({ kind: "update_measurement", id: existing.id, changes });
                }
                return board.send({
                    kind: "add_measurement",
                    measurement: {
                        id: WorkoutModel.new_id("measurement"),
                        date: date.value,
                        weight_kg: null,
                        body_fat_pct: null,
                        waist_cm: null,
                        chest_cm: null,
                        arm_cm: null,
                        thigh_cm: null,
                        note: "",
                        ...changes,
                    },
                });
            },
        });
        requestAnimationFrame(() => MeasurementDialog.input(weight).focus());
    }

    private static field(value: number | null, accessory: string): HTMLElement {
        const holder = Dom.element("span", "field-with-accessory");
        const input = Fields.number(value, "0.1");
        holder.append(input, Dom.element("span", "field-accessory", accessory));
        return holder;
    }

    private static input(holder: HTMLElement): HTMLInputElement {
        const input = holder.querySelector("input");
        if (input === null) {
            throw new Error("the field has no input");
        }
        return input;
    }
}
