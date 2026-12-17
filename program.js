/*
  AP Gains: the training program.

  This is the only file you need to edit to change the plan. The app reads it
  as-is; nothing else has to change.

  How to edit safely
  ------------------
  - Change any text between quotes: name, machine, why, cues, day, focus.
  - Change sets, repsLow and repsHigh to change the target (5 sets of 6 to 8 is
    sets: 5, repsLow: 6, repsHigh: 8).
  - Reorder lifts by moving a whole { ... } block up or down. Keep the comma
    after each block.
  - To replace a lift with a different lift, give the new one a NEW id. The id
    is how the app files your past updates, so a new id starts a clean history
    and the old lift's history stays available under History.
  - Do not change the id of a lift you are keeping, or its history will look
    empty on the Workout screen (it is still saved, under the old id).
  - Every id must be different from every other id in this file.
  - optional: "Some label" makes a lift optional. It still gets a checkbox.
  - target: "3 rounds" replaces the sets x reps text when a lift is not
    counted in sets and reps.
*/
window.PROGRAM = {

  workouts: [

    /* ------------------------------ Lower A ------------------------------ */
    {
      id: "lower-a",
      name: "Lower A",
      tag: "heavy",
      day: "Monday",
      focus: "Quads · Calves",
      lifts: [
        {
          id: "la-band-jumps",
          name: "Band jumps",
          muscle: "Quads",
          bodyweight: true,
          optional: "Optional primer",
          machine: "",
          sets: 3, repsLow: 5, repsHigh: 5
        },
        {
          id: "la-pendulum-squat",
          name: "Pendulum squat",
          muscle: "Quads",
          machine: "Hammer Strength Plate Loaded Pendulum Squat",
          sets: 5, repsLow: 6, repsHigh: 8,
          why: "Deepest, most stable quad lift available",
          cues: "Full depth, controlled lowering, do not bounce out of the bottom"
        },
        {
          id: "la-standing-calf-raise",
          name: "Standing calf raise",
          muscle: "Calves",
          machine: "Hammer Strength Select Standing Calf",
          sets: 4, repsLow: 8, repsHigh: 10,
          why: "Straight-knee calf work grows the calf more than seated",
          cues: "Pause in the bottom stretch on every rep"
        },
        {
          id: "la-seated-hamstring-curl",
          name: "Seated hamstring curl (per leg)",
          muscle: "Hamstrings",
          machine: "Select or Insignia Seated Leg Curl",
          sets: 4, repsLow: 8, repsHigh: 10,
          why: "Seated beats lying because the hamstrings are stretched at the hip",
          cues: "One leg at a time, stay pinned to the seat, control the way back up"
        },
        {
          id: "la-leg-extension",
          name: "Leg extension (per leg)",
          muscle: "Quads",
          machine: "Select or Insignia Leg Extension",
          sets: 3, repsLow: 10, repsHigh: 12,
          why: "Squats barely train the rectus femoris and this does",
          cues: "One leg at a time, recline the seat back if adjustable, squeeze at the top"
        },
        {
          id: "la-glute-drive",
          name: "Glute Drive",
          muscle: "Glutes",
          machine: "Hammer Strength Plate-Loaded Glute Drive",
          sets: 3, repsLow: 8, repsHigh: 10,
          why: "Direct glute work that is more efficient than single-leg kickbacks",
          cues: "Chin tucked, ribs down, pause at the top"
        }
      ]
    },

    /* ------------------------------ Upper A ------------------------------ */
    {
      id: "upper-a",
      name: "Upper A",
      tag: "heavy",
      day: "Tuesday",
      focus: "Chest · Flat Press",
      lifts: [
        {
          id: "ua-seated-chest-press",
          name: "Seated chest press",
          muscle: "Chest",
          machine: "Seated chest press machine (Select Chest Press, Iso Lateral Horizontal Bench Press, or Insignia Chest Press Dual Axis)",
          sets: 5, repsLow: 6, repsHigh: 8,
          why: "Heaviest stable press for the main body of the chest",
          cues: "Shoulder blades back and down, full stretch at the bottom"
        },
        {
          id: "ua-row-elbows-tucked",
          name: "Chest-supported row, elbows tucked",
          muscle: "Back",
          machine: "Hammer Strength Iso Lateral Low Row",
          sets: 4, repsLow: 8, repsHigh: 10,
          why: "Lats and mid-back with no lower back load",
          cues: "Chest stays on the pad, pull elbows toward the hips"
        },
        {
          id: "ua-pec-fly",
          name: "Pec fly",
          muscle: "Chest",
          machine: "Select Pectoral Fly or Plate Loaded Super Fly",
          sets: 3, repsLow: 10, repsHigh: 12,
          why: "Loads the chest at full stretch without triceps limiting it",
          cues: "Ease into the stretch, slight bend in the elbows"
        },
        {
          id: "ua-preacher-curl",
          name: "Preacher curl",
          muscle: "Biceps",
          machine: "Hammer Strength Plate Loaded Seated Biceps",
          sets: 4, repsLow: 8, repsHigh: 10,
          why: "Hardest at the bottom where the biceps is lengthened",
          cues: "Go all the way down to straight arms every rep"
        },
        {
          id: "ua-seated-dip",
          name: "Seated dip",
          muscle: "Triceps",
          machine: "Hammer Strength Plate Loaded Seated Dip",
          sets: 3, repsLow: 8, repsHigh: 10,
          why: "Triceps plus extra lower-chest volume",
          cues: "Slight forward lean, lock out fully"
        },
        {
          id: "ua-lateral-raise",
          name: "Lateral raise",
          muscle: "Side Delts",
          machine: "Hammer Strength Select Lateral Raise",
          sets: 3, repsLow: 12, repsHigh: 15,
          why: "Side delts get almost nothing from presses and rows",
          cues: "Lead with the elbows, no shrugging"
        }
      ]
    },

    /* ------------------------------ Lower B ------------------------------ */
    {
      id: "lower-b",
      name: "Lower B",
      tag: "higher rep",
      day: "Friday",
      focus: "Quads · Glutes · Single-Leg",
      lifts: [
        {
          id: "lb-hack-squat",
          name: "Hack squat",
          muscle: "Quads",
          machine: "Hammer Strength Plate Loaded Hack Squat",
          sets: 4, repsLow: 10, repsHigh: 12,
          why: "Second deep quad lift with a different path than the pendulum",
          cues: "Full depth, knees track over toes"
        },
        {
          id: "lb-single-leg-squat",
          name: "Single-leg squat (per leg)",
          muscle: "Quads",
          machine: "Single-leg squat machine (footrest and plate loader)",
          sets: 3, repsLow: 10, repsHigh: 12,
          why: "Deep hip bend loads the glutes stretched and evens out the legs",
          cues: "Sink deep, drive through the whole front foot"
        },
        {
          id: "lb-straight-leg-calf-press",
          name: "Straight-leg calf press",
          muscle: "Calves",
          machine: "Life Fitness Insignia Calf Extension",
          sets: 4, repsLow: 12, repsHigh: 15,
          why: "Second straight-knee calf session because calves are a priority",
          cues: "Knees straight, pause in the bottom stretch"
        },
        {
          id: "lb-seated-hamstring-curl",
          name: "Seated hamstring curl (per leg)",
          muscle: "Hamstrings",
          machine: "Select or Insignia Seated Leg Curl",
          sets: 3, repsLow: 12, repsHigh: 15,
          why: "Hamstring volume without hinging, since RDLs are out",
          cues: "One leg at a time, stay pinned to the seat, control the way back up"
        },
        {
          id: "lb-leg-extension",
          name: "Leg extension (per leg)",
          muscle: "Quads",
          machine: "Select or Insignia Leg Extension",
          sets: 3, repsLow: 12, repsHigh: 15,
          why: "Rectus femoris work that squats do not provide",
          cues: "One leg at a time, recline the seat back if adjustable, squeeze at the top"
        },
        {
          id: "lb-glute-kickback",
          name: "Glute kickback (per leg)",
          muscle: "Glutes",
          machine: "Life Fitness Insignia Glute",
          sets: 3, repsLow: 10, repsHigh: 12,
          why: "Second direct glute session",
          cues: "Do not arch the lower back, push straight back"
        }
      ]
    },

    /* ------------------------------ Upper B ------------------------------ */
    {
      id: "upper-b",
      name: "Upper B",
      tag: "higher rep",
      day: "Saturday",
      focus: "Chest · Incline Press",
      lifts: [
        {
          id: "ub-incline-smith-press",
          name: "Incline Smith press",
          muscle: "Chest",
          aliases: ["Incline Smith Machine Press"],
          machine: "Smith Machine with bench at about 30 degrees",
          sets: 5, repsLow: 10, repsHigh: 12,
          why: "Upper chest, which flat pressing undertrains",
          cues: "Bar to upper chest, shoulder blades pinned back"
        },
        {
          id: "ub-lat-pulldown",
          name: "Lat pulldown",
          muscle: "Back",
          machine: "Hammer Strength Iso Lateral Front Lat Pulldown",
          sets: 4, repsLow: 10, repsHigh: 12,
          why: "The one vertical pull, for lat width",
          cues: "Full stretch at the top, pull elbows down to the ribs"
        },
        {
          id: "ub-decline-press",
          name: "Decline press",
          muscle: "Chest",
          machine: "Hammer Strength Iso Lateral Decline Chest Press",
          sets: 3, repsLow: 10, repsHigh: 12,
          why: "Second chest angle for the day at a lower shoulder cost",
          cues: "Full stretch, do not let the shoulders roll forward"
        },
        {
          id: "ub-row-elbows-flared",
          name: "Chest-supported row, elbows flared",
          muscle: "Back",
          machine: "Hammer Strength Iso Lateral Row",
          sets: 3, repsLow: 10, repsHigh: 12,
          why: "Upper back, rear delts, and traps in one lift",
          cues: "Wide grip, elbows out at shoulder height, chest stays on the pad"
        },
        {
          id: "ub-overhead-triceps-extension",
          name: "Overhead cable triceps extension",
          muscle: "Triceps",
          machine: "Dual Adjustable Pulley with rope",
          sets: 4, repsLow: 12, repsHigh: 15,
          why: "The long head of the triceps grows best when stretched overhead",
          cues: "Face away from the stack, upper arms still, deep stretch behind the head"
        },
        {
          id: "ub-behind-body-cable-curl",
          name: "Behind-the-body cable curl",
          muscle: "Biceps",
          machine: "Dual Adjustable Pulley, single handle, lowest setting",
          sets: 3, repsLow: 12, repsHigh: 15,
          why: "Stretches the biceps at the shoulder, which the preacher curl cannot",
          cues: "Face away from the stack, elbow stays behind the torso, one arm at a time"
        },
        {
          id: "ub-farmer-carries",
          name: "Farmer carries",
          muscle: "Back",
          optional: "Optional finisher",
          machine: "",
          target: "3 rounds"
        }
      ]
    }
  ],

  /* Additional categorized lifts/machines available when swapping. */
  library: [
    { id: "lib-tricep-press", name: "Tricep Press", muscle: "Triceps" },
    { id: "lib-super-squat-press-one-leg", name: "Super Squat Press (One Leg)", muscle: "Glutes" },
    { id: "lib-incline-dumbbell-press", name: "Incline Dumbbell Press", muscle: "Chest" },
    { id: "lib-incline-bench-dumbbell-curl", name: "Incline Bench Dumbbell Curl", muscle: "Biceps" },
    { id: "lib-row-machine", name: "Row Machine", muscle: "Back" },
    { id: "lib-dumbbell-single-leg-squat", name: "Dumbbell Single-Leg Squat", muscle: "Quads", aliases: ["custom-dumbbell-single-leg-squat"] },
    { id: "lib-calf-extension", name: "Calf Extension", muscle: "Calves", aliases: ["custom-calf-extension"] },
    { id: "lib-cable-tricep-extension", name: "Cable Tricep Extension", muscle: "Triceps", aliases: ["custom-cable-tricep-extension"] }
  ],

  /* Shown on the "How to run it" screen, in this order. */
  rules: [
    {
      title: "Warm-up",
      text: "Two lighter ramp-up sets on the first lift of the day only. These are not part of the target sets."
    },
    {
      title: "Effort",
      text: "Stop 1 to 2 reps short of failure on every set except the last set of each lift, which goes to failure."
    },
    {
      title: "Progression",
      text: "When every set reaches the top of the rep range, add weight the next session, using the smallest jump. Otherwise keep the same weight and beat the last session by a rep."
    },
    {
      title: "Weekly layout",
      text: "Suggested. Days can shift as long as the order holds.",
      list: [
        "Monday: Lower A",
        "Tuesday: Upper A",
        "Wednesday: cardio",
        "Thursday: off",
        "Friday: Lower B",
        "Saturday: Upper B",
        "Sunday: off"
      ]
    },
    {
      title: "Phase",
      text: "8 weeks of gaining, then maintenance."
    }
  ]
};
