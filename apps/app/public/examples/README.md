Bundled example ZIPs live in this folder:

- `starter-project.zip` (`/demo`)
- `demo_backup.zip` (`/demo_backup`)
- `demo_offgrid.zip` (`/demo_offgrid`)
- `demo_domotica.zip` (`/demo_domotica`): villa with KNX, DALI, sub-panels, solar and battery
- `demo_industrial.zip` (`/demo_industrial`): three-phase woodworking shop with machines and an office

The list of demos is `DEMO_PROJECTS` in `src/lib/demoProject.ts`. It drives the routes, the example
picker on Home, the analytics value and the development "update demo" tool. To add a demo, follow the
comment above that list.

How to create or update a ZIP:

1. Build the project in the app and use "Download project" from the home card menu, or build it with
   the headless project-command CLI (`npm run condui:cmd`), whose `--out` writes the same
   `project-with-assets` ZIP.
2. Give the file the name used by its `DEMO_PROJECTS` entry and put it in `apps/app/public/examples/`.
3. Add the file to the orphan check in `src/lib/demoProject.integrity.test.ts`.

Runtime behavior:

- "Open Example project" on Home opens a picker with every demo; the choice imports its ZIP.
- The hosted demo routes import their ZIP directly in disposable demo mode.
- If a user never opens a demo, nothing is imported.
