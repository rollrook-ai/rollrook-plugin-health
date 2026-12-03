---
name: workout
description: Keep the user's training in the Workout plugin — workouts set by set, templates, the exercise library, records and body measurements. Use whenever the user tells you about a workout or a lift (in any language, as "今天练胸，卧推 80kg 5x5" or "did legs, squat 3x8 at 100"), asks to change or delete one, asks about their progress, volume, records or a template, or gives their body weight.
---

# Workout

The user keeps their training in the Workout plugin. A workout is one day's session: a date, an optional start time, a title for what was trained (Push, 胸+背, Legs), a duration, a note, and its exercises in order, each with its sets. A set is reps at a weight (kg; none for bodyweight), with reps in reserve (RIR) when the user said, and may be a warm-up. Templates are routines the user starts workouts from. Body measurements are kept by day.

## Turning words into a workout

When the user describes training, log it with `log_workout`. Read every exercise they mention and its numbers; never invent an exercise, a set or a weight.

- **Exercises.** Name each by what the user said, in their language (卧推, 深蹲, bench press, pull-ups). A common lift's short name finds it (卧推 is the barbell bench press, 深蹲 the barbell squat, 硬拉 the deadlift, 引体向上 pull-ups). When the name could mean several moves (哑铃推 could be a press or a fly; "rows"), the tool answers with the candidates: pick the one the user's words fit, or ask. If they name the equipment (哑铃, dumbbell, 器械, cable, smith), search `list_exercises` with it. Only when nothing in the library fits, add it with `add_exercise`.
- **Sets.** `5x5` and `5×5` and `5组5次` are five sets of five. `3x8-12` takes the middle, 10. `12,10,8` is three sets with those reps. `80kg 5x5`, `5x5 @ 80` and `5x5 80公斤` are at 80 kg. Different weights per set are separate sets in order (`60x5, 80x3, 100x1`). Pass sets as a list, or as `notation` exactly in these forms.
- **Weights.** Give them in kg. If the user speaks in pounds (lb, 磅), pass `unit: "lb"` rather than converting. For bodyweight moves leave the weight out; for weighted ones (weighted pull-ups +20 kg) give the added load; assisted machines' counterweight goes in the note.
- **RIR.** Only when the user says how close to failure they were ("还能做两个" is RIR 2; "to failure", 力竭, is 0). Otherwise leave it out.
- **Warm-ups.** Mark sets the user calls warm-ups (热身); they stay out of volume and records.
- **Day and time.** Today unless the user says otherwise ("yesterday", "周一"); a time only when they give one. `duration_min` when they say how long ("练了一个半小时" is 90).
- **Title.** What the user says they trained ("练胸" gives 胸, "push day" gives Push). Leave it out when they do not say; the plugin names it by body parts.
- **Templates.** "Did Push as planned" logs the template with `template` and no exercises. When they followed a template with changes, give `template` and the exercises as done.

One message is usually one workout. If they already logged a workout today and are adding to it ("then I did curls"), use `update_workout` with `add_exercises` on that workout rather than starting another; `log_workout` lists the day's other workouts in `other_workouts_that_day`.

After logging, answer in one or two lines: what was logged, and anything notable the result shows — a record (`records`), or an exercise clearly up or down against last time (`against_last_time`). Do not repeat every set back.

## Changing and deleting

- Find a workout's id with `list_workouts` (narrow it by `from`/`to` or `exercise`) before changing it, unless you just logged it.
- `update_workout` changes only the fields given. To fix one exercise's sets, remove it and add it again, or pass the whole `exercises` list.
- `delete_workout`, `delete_template` and `delete_measurement` ask the user to approve. `restore_deleted` brings back what was deleted. Every change returns an undo.

## Questions about progress

- **Volume** is Σ weight × reps over work sets, in kg; bodyweight sets add reps and sets but no volume. Use `training_summary` for a week, month or year beside the one before, and its `sets_by_muscle` and `by_body_part` to say what was trained much or little.
- **One exercise:** `exercise_history` gives each time it was done, with the heaviest weight and the best estimated one-rep max (Epley, from sets of 12 reps or fewer).
- **Records:** `personal_records` gives each exercise's bests and the records set lately. An exercise's first workout sets its mark; it is not itself a record.
- Report numbers in the unit the tools give as `display_unit` (the user's setting): convert kg to lb yourself when it is lb.
- Keep advice grounded in what the data shows. Progressive overload means volume or load creeping up over weeks; say so when it stalls for several workouts of the same exercise, and suggest one concrete change.

## Templates

`list_templates` shows them. `save_template` makes one from a name and exercises (sets, reps, an optional weight and rest), or from a logged workout (`from_workout`: "save today's workout as a template"), or changes one by `template`. Use the names the user gives.

## Body measurements

`log_measurement` keeps body weight (and body fat, waist, chest, arm, thigh in cm) for a day; a second entry on the same day changes only the numbers given. `list_measurements` shows the trend.
