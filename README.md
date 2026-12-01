# AP Gains

A personal, phone-first lifting checklist. Static files only: no build step, no dependencies, no backend. All updates are stored on the phone.

## Files

- `program.js`: the training program. This is the only file to edit when lifts change. Instructions are at the top of the file.
- `index.html`, `styles.css`, `app.js`: the screens.
- `reader.js`: reads weights and reps out of a written update.
- `store.js`: saving on the device, export and import.
- `sw.js`, `manifest.webmanifest`, `icons/`: Home Screen install and offline use.
- `tests/reader.test.js`: tests for the number reader. Run with `node tests/reader.test.js`.

## Changing the program

1. Edit `program.js`.
2. Publish the change (commit and push to `main`; GitHub Pages republishes by itself).
3. On the phone, open the app with signal, then go to Settings and tap "Check for update".

## Backups

Settings has Export and Import. Export is the only backup of the workout history.
