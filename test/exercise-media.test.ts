import { events } from "@rollrook-ai/sdk";
import { afterEach, describe, expect, it } from "vitest";
import type { Exercise } from "../src/exercise-library.js";
import { ExerciseLibrary } from "../src/exercise-library.js";
import { ExerciseMedia } from "../src/ui/exercise-media.js";

function bench(): Exercise {
    const exercise = ExerciseLibrary.find([], "0025");
    if (exercise === undefined) {
        throw new Error("the library lost the bench press");
    }
    return exercise;
}

function source(holder: HTMLElement): string | null {
    return holder.querySelector("img")?.getAttribute("src") ?? null;
}

describe("ExerciseMedia", () => {
    afterEach(() => {
        events.dispatch("visibility", { isShown: true });
        document.body.replaceChildren();
    });

    it("holds a card's still until the pointer rests on the card", () => {
        const card = document.createElement("button");
        card.append(ExerciseMedia.picture(bench(), "exercise-card-media"));
        ExerciseMedia.play_on_hover(card);
        document.body.append(card);
        expect(source(card)).toBe("media/0025.jpg");
        card.dispatchEvent(new PointerEvent("pointerenter"));
        expect(source(card)).toBe("media/0025.gif");
        card.dispatchEvent(new PointerEvent("pointerleave"));
        expect(source(card)).toBe("media/0025.jpg");
    });

    it("plays an open sheet's picture only while the page shows", () => {
        const holder = ExerciseMedia.moving_picture(bench(), "exercise-sheet-media");
        document.body.append(holder);
        expect(source(holder)).toBe("media/0025.gif");
        events.dispatch("visibility", { isShown: false });
        expect(source(holder)).toBe("media/0025.jpg");
        events.dispatch("visibility", { isShown: true });
        expect(source(holder)).toBe("media/0025.gif");
    });

    it("drops a hovered card to its still when the page hides and keeps it there", () => {
        const card = document.createElement("button");
        card.append(ExerciseMedia.picture(bench(), "exercise-card-media"));
        ExerciseMedia.play_on_hover(card);
        document.body.append(card);
        card.dispatchEvent(new PointerEvent("pointerenter"));
        events.dispatch("visibility", { isShown: false });
        expect(source(card)).toBe("media/0025.jpg");
        events.dispatch("visibility", { isShown: true });
        expect(source(card)).toBe("media/0025.jpg");
    });
});
