import { visibility } from "@rollrook-ai/sdk";
import type { Exercise } from "../exercise-library.js";
import { ExerciseLibrary } from "../exercise-library.js";
import { Dom } from "./dom.js";
import { Icons } from "./icons.js";

/**
 * Exercise pictures that hold still until someone watches them: each shows
 * its still, lazily loaded, and plays its animation only while the pointer
 * rests on it, or, in an exercise's own sheet, while that sheet is open. While
 * the page does not show, every picture holds its still, so a page left alone
 * decodes no animation.
 */
export class ExerciseMedia {
    private static is_following = false;

    private static readonly set_playing = new Set<HTMLImageElement>();

    private static readonly set_hovered = new Set<HTMLImageElement>();

    /**
     * @param exercise - an exercise
     * @param class_name - the picture's classes
     * @returns its still picture, or a dumbbell for one the user added
     */
    static picture(exercise: Exercise, class_name: string): HTMLElement {
        const media = ExerciseLibrary.media(exercise);
        const holder = Dom.element("span", `${class_name} exercise-media`);
        if (media === undefined) {
            holder.classList.add("is-custom");
            holder.append(Dom.icon(Icons.DUMBBELL, "media-icon"));
            return holder;
        }
        const image = Dom.element("img");
        image.alt = "";
        image.loading = "lazy";
        image.decoding = "async";
        image.draggable = false;
        image.dataset["still"] = media.thumb;
        image.dataset["animation"] = media.animation;
        image.src = media.thumb;
        image.addEventListener("load", () => holder.classList.add("is-loaded"));
        holder.append(image);
        return holder;
    }

    /**
     * @param exercise - an exercise
     * @param class_name - the picture's classes
     * @returns its picture, playing while the page shows, or a dumbbell for one the user added
     */
    static moving_picture(exercise: Exercise, class_name: string): HTMLElement {
        const holder = ExerciseMedia.picture(exercise, class_name);
        ExerciseMedia.prune();
        for (const image of ExerciseMedia.images(holder)) {
            ExerciseMedia.set_playing.add(image);
            ExerciseMedia.show(image);
        }
        ExerciseMedia.follow();
        return holder;
    }

    /**
     * Play the pictures inside an element while the pointer rests on it.
     *
     * @param target - a picture's holder, or a card holding one
     */
    static play_on_hover(target: HTMLElement): void {
        target.addEventListener("pointerenter", () => ExerciseMedia.hover(target, true));
        target.addEventListener("pointerleave", () => ExerciseMedia.hover(target, false));
        ExerciseMedia.follow();
    }

    /** Forget pictures that left the page; the page calls it after each redraw. */
    static prune(): void {
        for (const set_images of [ExerciseMedia.set_playing, ExerciseMedia.set_hovered]) {
            for (const image of set_images) {
                if (!image.isConnected) {
                    set_images.delete(image);
                }
            }
        }
    }

    private static hover(target: HTMLElement, is_hovered: boolean): void {
        for (const image of ExerciseMedia.images(target)) {
            if (is_hovered) {
                ExerciseMedia.set_hovered.add(image);
            } else {
                ExerciseMedia.set_hovered.delete(image);
            }
            ExerciseMedia.show(image);
        }
    }

    private static follow(): void {
        if (ExerciseMedia.is_following) {
            return;
        }
        ExerciseMedia.is_following = true;
        visibility.on_change((is_shown: boolean) => {
            ExerciseMedia.prune();
            const list_images = [...ExerciseMedia.set_playing, ...ExerciseMedia.set_hovered];
            if (!is_shown) {
                ExerciseMedia.set_hovered.clear();
            }
            for (const image of list_images) {
                ExerciseMedia.show(image);
            }
        });
    }

    private static show(image: HTMLImageElement): void {
        const is_playing = (
            visibility.is_shown()
            && !Dom.is_reduced_motion()
            && (ExerciseMedia.set_playing.has(image) || ExerciseMedia.set_hovered.has(image))
        );
        const wanted = is_playing ? image.dataset["animation"] : image.dataset["still"];
        if (wanted !== undefined && image.getAttribute("src") !== wanted) {
            image.src = wanted;
        }
    }

    private static images(target: HTMLElement): HTMLImageElement[] {
        return [...target.querySelectorAll<HTMLImageElement>(".exercise-media img")];
    }
}
