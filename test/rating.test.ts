import { describe, expect, it } from "vitest";
import { HealthBoard } from "../src/ui/health-board.js";
import { Rating } from "../src/ui/rating.js";
import { SleepView } from "../src/ui/sleep-view.js";

const LIST_TITLES = ["Poor", "Restless", "Fair", "Good", "Great"];

function picked(rating: Rating): string[] {
    return [...rating.element.querySelectorAll("button.is-selected")].map((dot) => dot.textContent ?? "");
}

describe("Rating", () => {
    it("picks every value from 1 to 5 by a click", () => {
        const rating = new Rating({ label: "Quality", list_titles: LIST_TITLES, value: null });
        document.body.append(rating.element);
        const list_dots = [...rating.element.querySelectorAll("button")];
        for (const value of [3, 5, 2, 4, 1]) {
            const dot = list_dots[value - 1];
            dot?.click();
            expect(rating.value).toBe(value);
            expect(picked(rating)).toEqual([String(value)]);
            expect(dot?.getAttribute("aria-checked")).toBe("true");
        }
        rating.element.remove();
    });

    it("picks every quality from 1 to 5 in the sleep form", () => {
        const host = document.createElement("div");
        document.body.append(host);
        const view = new SleepView(new HealthBoard(), host);
        view.render();
        for (const value of [3, 5, 2, 4, 1]) {
            host.querySelectorAll<HTMLButtonElement>(".quality-row button")[value - 1]?.click();
            const list_picked = [...host.querySelectorAll(".quality-row button.is-selected")].map((dot) => dot.textContent);
            expect(list_picked).toEqual([String(value)]);
        }
        host.remove();
    });

    it("clears the value when the picked dot is clicked again", () => {
        const rating = new Rating({ label: "Quality", list_titles: LIST_TITLES, value: 4 });
        expect(picked(rating)).toEqual(["4"]);
        rating.element.querySelectorAll("button")[3]?.click();
        expect(rating.value).toBeNull();
        expect(picked(rating)).toEqual([]);
    });

    it("moves with the arrow keys, Home and End, takes digits and clears with Delete", () => {
        expect(Rating.after_key(null, "ArrowRight", 5)).toBe(1);
        expect(Rating.after_key(3, "ArrowRight", 5)).toBe(4);
        expect(Rating.after_key(5, "ArrowUp", 5)).toBe(5);
        expect(Rating.after_key(3, "ArrowLeft", 5)).toBe(2);
        expect(Rating.after_key(1, "ArrowDown", 5)).toBe(1);
        expect(Rating.after_key(null, "ArrowLeft", 5)).toBe(1);
        expect(Rating.after_key(2, "Home", 5)).toBe(1);
        expect(Rating.after_key(2, "End", 5)).toBe(5);
        expect(Rating.after_key(2, "4", 5)).toBe(4);
        expect(Rating.after_key(2, "Delete", 5)).toBeNull();
        expect(Rating.after_key(2, "6", 5)).toBeUndefined();
        expect(Rating.after_key(2, "0", 5)).toBeUndefined();
        expect(Rating.after_key(2, "a", 5)).toBeUndefined();
    });

    it("keeps one dot in the tab order, the picked one, and follows keys pressed on it", () => {
        const rating = new Rating({ label: "Quality", list_titles: LIST_TITLES, value: 2 });
        document.body.append(rating.element);
        const list_dots = [...rating.element.querySelectorAll("button")];
        expect(list_dots.map((dot) => dot.tabIndex)).toEqual([-1, 0, -1, -1, -1]);
        list_dots[1]?.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true }));
        expect(rating.value).toBe(5);
        expect(list_dots.map((dot) => dot.tabIndex)).toEqual([-1, -1, -1, -1, 0]);
        expect(document.activeElement).toBe(list_dots[4]);
        list_dots[4]?.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
        expect(rating.value).toBe(4);
        rating.element.remove();
    });
});
