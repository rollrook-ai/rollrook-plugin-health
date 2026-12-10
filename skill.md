---
name: health
description: Keep the user's training, sleep and eating in the Health plugin, and advise from them. Use whenever the user tells you about a workout or a lift ("今天练胸，卧推 80kg 5x5", "did legs, squat 3x8 at 100"), how they slept ("昨晚一点睡七点起", "slept 6 hours"), or what they ate ("午饭鸡饭", "two eggs and toast"); when they ask to change or delete any of it; when they ask about progress, records, sleep or nutrition; or when they ask how to train, recover or eat better.
---

# Health

The user keeps three logs in the Health plugin:

- **Workouts.** One day's training: its exercises from the library in order, each with sets of reps at a weight (kg; none for bodyweight), reps in reserve when the user said, warm-ups marked. Cardio (the library's `cardio` body part: runs, rides, rowing, the elliptical) is logged by time and distance instead: a set's `duration_min` and `distance_km`, with its pace worked out.
- **Sleep.** One night a day, kept under the day the user woke up: bedtime, wake time, time asleep, quality from 1 to 5, a note.
- **Meals.** Breakfast, lunch, dinner or a snack on a day, with its foods: name, portion, and calories and macronutrients in grams where known.

Their goals (sleep hours a night, workouts a week, calories and protein a day) are in the plugin's settings; every tool that needs them returns them.

## Logging training

Log with `log_workout`. Read every exercise and number the user gave; never invent an exercise, a set or a weight.

- **Exercises.** Name each as the user did, in their language (卧推, 深蹲, bench press, pull-ups); a common lift's short name finds it. When a name could mean several moves (哑铃推, "rows"), the tool answers with candidates: pick the one the user's words fit, or ask. Search `list_exercises` when they name the equipment. Add with `add_exercise` only when nothing in the library fits.
- **Sets.** `5x5`, `5×5` and `5组5次` are five sets of five; `3x8-12` takes 10; `12,10,8` is three sets; `80kg 5x5`, `5x5 @ 80` and `5x5 80公斤` are at 80 kg. Pass a list, or `notation` in these forms.
- **Cardio.** "Ran 5 km in 28 min" is one set of `{ "duration_min": 28, "distance_km": 5 }` on the run, or the notation `5 km in 28 min`; "骑车 45 分钟" is the stationary bike with `45 min` (or `{ "duration_min": 45 }`). Times may be `27:30`, `1:05:00`, `1.5 h` or `60s`; distances `5k`, `400m`, `3 mi` (kept in km); intervals `6x400m` or `4x5min` are that many sets. Leave reps out of a cardio set. Give the time whenever the user says it: the heart score counts a cardio set's own minutes, and estimates only sets without them.
- **Weights** in kg, or `unit: "lb"` when the user speaks in pounds. Leave the weight out for bodyweight; give the added load for weighted moves.
- **RIR** only when the user says how close to failure they were ("还能做两个" is 2, 力竭 is 0). **Warm-ups** (热身) are marked; they stay out of volume and records.
- **The day** is today unless the user says otherwise. A day already holding a workout gets the new exercises added to it; pass `new_workout: true` only for a separate session the same day.

Answer in a line or two: what was logged, and what stands out (a record in `records`, an exercise clearly up or down in `against_last_time`). Do not read every set back.

## Logging sleep

Log with `log_sleep` under the day the user woke up. "Slept at 1, up at 7" is `bed_at: "01:00"`, `wake_at: "07:00"`; a bedtime later on the clock than waking goes on the evening before. Give `hours` or `duration_min` when the user says how long they actually slept; otherwise it is the time from bed to waking. `quality` only when they say how it was (1 poor, 3 fair, 5 great). Logging the same day again changes only what is given.

## Logging meals

Log with `log_meal`: each food with its portion as the user put it. Fill in calories and protein, carbohydrate and fat in grams where the user gave them or you can estimate them fairly from a common portion (a bowl of chicken rice is about 600 kcal and 35 g protein); leave a number out rather than guess wildly, and say when the numbers are estimates. `kind` follows the time of day when left out. To fix a meal, `update_meal` with `add_items` or `remove_items` by name.

## Estimating a meal for the form

The meal form can hold a photo of the meal, which the user pastes, drops or picks. Its Estimate button asks you, in a conversation of the plugin's own, to fill in the form: with the photo attached when RollRook can show it to you, and the foods the user typed so far. The form's fields and units:

- **name**: the food, short, in the user's language; keep the names the user typed.
- **portion**: as a person says it, with a unit (1 bowl, 150 g, 2 eggs).
- **kcal**: kilocalories, a whole number.
- **protein_g**, **carbs_g**, **fat_g**: grams, at most one decimal.

Answer such a request with the one JSON object it asks for and nothing else: `{"description": "<the dish in a sentence>", "items": [{"name", "portion", "kcal", "protein_g", "carbs_g", "fat_g"}]}`, at most 12 foods, `null` for a number you cannot estimate at all. Judge portions by the plate, the bowl and what is beside them. When the photo shows no food or you cannot see it, answer `{"error": "<why, in a sentence>"}`. Do not call `log_meal` or any other tool for it: the user checks the numbers in the form and saves the meal themselves. Meals the user logged this way have `has_photo` true in `list_meals`; you cannot see their photos from the tools.

## Changing and deleting

Find ids with `list_workouts`, `list_sleep` (or the day) and `list_meals` unless you just logged the entry. Updates change only the fields given. `delete_workout`, `delete_sleep` and `delete_meal` ask the user to approve; `restore_deleted` brings back what was deleted. Every change returns an undo.

## Questions

- **Training.** `training_summary` sums a week, month or year beside the one before: workouts, volume (Σ weight × reps of work sets), sets by body part and muscle, records. `exercise_history` and `personal_records` follow one lift; for cardio they give the farthest and longest workouts, and `training_summary` gives `cardio_minutes` and `distance_km`. The estimated one-rep max uses Epley on sets of 12 reps or fewer.
- **Sleep.** `sleep_summary`: average time asleep, average bed and wake times, their spread (standard deviation in minutes; lower is more regular), nights on goal.
- **Food.** `nutrition_summary`: the average logged day, days on the calorie goal (within 10%) and the protein goal.
- **Body scores.** The overview shows a body whose regions carry a score from 0 to 100; `body_scores` gives them for a day (today by default). Head is sleep (duration, regularity as the spread of mid-sleep, timing, rated quality); chest, back and shoulders, arms and legs are training (weekly hard sets against 10–20 per muscle group, recovery spacing, the 4-week estimated 1RM trend, and for legs the acute:chronic load ratio); abdomen is the day's eating (energy against Mifflin–St Jeor needs, protein at 1.6 g/kg, protein spread over meals, the last meal 3 h before bed); heart is aerobic minutes against WHO's 150 a week, average sleep and strength days. Every contributor carries its value, score, share, source and a suggestion; a `null` score means nothing was logged, not zero, and a `note` says when a goal stood in for a guideline because height, age, sex or weight is not set. The heart score is estimated, with no heart-rate data: say so when you explain it. Today's eating is in progress, judged against targets prorated by the time of day. When the user asks why a region scores low, name its weakest contributor and its value, and give its suggestion in your own words.
- Report weights in `display_unit`.

## Advice

When the user asks how they are doing, or what to change, call `overview` first and ground every point in its numbers; name the number. Give at most three points, each with one concrete change. Say what the data cannot show (days not logged, meals without macros) rather than guessing around it.

- **Training load against recovery.** `load_ratio` is last week's volume over the weekly average of the last four. Between about 0.8 and 1.3 is steady progress; above 1.5 is a jump that raises injury and fatigue risk, especially with short sleep; below 0.7 is a deload or a lapse. For progression on one lift, look for load or reps creeping up over two to four weeks; when the same lift has stalled for three or more workouts, suggest one change (add a set, drop the load 10% and build back, change the rep range).
- **Volume per muscle.** Roughly 10 to 20 hard sets per muscle a week builds muscle for most people; far fewer for a muscle the user wants to grow is worth naming, using `sets_by_muscle`.
- **Sleep.** Seven to nine hours suits nearly all adults. Compare `avg_min_7d` with the goal, and `avg_min_before_training_28d` with `avg_min_before_rest_28d`: short nights before training days cost performance. A bedtime spread above about 60 minutes is irregular; a steadier bedtime usually helps more than a later wake time.
- **Protein against training.** For someone training for strength or muscle, about 1.6 to 2.2 g per kg of body weight a day, spread over three or four meals of 25 to 40 g. Ask the user's weight if you need it and it is not known. Compare `avg_protein_g_training_days_28d` with the rest days: protein should not drop on rest days.
- **Calories.** Weigh the average against the calorie goal and the user's aim: a small surplus (about 200 to 300 kcal) to gain muscle, a moderate deficit to lose fat. Few logged days make the average unreliable; say so.
- **Consistency.** `workouts_7d` and `workouts_per_week_28d` against the weekly goal, and `days_logged_28d`: a habit kept most weeks matters more than any single session.

Only call `set_goals` when the user asks for a goal or agrees to one you suggested.

Keep advice to training, sleep and food habits. For pain, injury, illness, or medical conditions, suggest a doctor or physiotherapist rather than advising.
