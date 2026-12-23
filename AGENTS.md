# Repository Guidelines

## Project Structure

- `src/main.tsx` mounts the React app. `src/App.tsx` coordinates canvas interactions and assembles the UI from `src/components/`.
- `src/hooks/useCanvasState.ts` manages canvas state. `src/hooks/useCommandHistory.ts` handles undo and redo.
- `src/types/canvas.ts` defines shared types. Check `src/data/presets.ts` before changing node defaults or connection rules.
- `src/utils/` contains helpers for media storage, alignment guides, and canvas registration.
- Keep imported images in `src/assets/images/`.

## Development Commands

Run these commands from the repository root.

| Command | Purpose |
| --- | --- |
| `npm install` | Install dependencies. |
| `npm run dev` | Start Vite at `http://localhost:3000` on all network interfaces. |
| `npm run lint` | Check TypeScript types with `tsc --noEmit`. |
| `npm run build` | Bundle the production app into `dist/`. |
| `npm run preview` | Serve the latest production build locally. |

## Coding Style and Naming

Use TypeScript with two-space indentation, single quotes, and semicolons. Use PascalCase for component files and props interfaces, such as `CanvasGrid.tsx` and `CanvasGridProps`. Use camelCase for utilities and prefix hooks with `use`. Follow existing Tailwind utility patterns and keep global styles in `src/index.css`. No formatter is configured.

## Testing

Run `npm run lint` and `npm run build` before submitting changes. The repository has no automated test runner, test naming convention, or coverage threshold.

Manually verify affected workflows in the browser. For connection changes, create two compatible nodes, connect them, cut the edge, then undo and redo. Check that the edge disappears and returns as expected. For alignment changes, drag nodes at multiple zoom levels and check guide placement.

## Commits and Pull Requests

History is brief. Follow the scoped example `feat(assets): update AI Studio tutorial and UI screenshots`. Use an imperative summary and choose a scope that identifies the affected area.

In the pull request, describe the behavior change, link related issues, and list checks and manual steps performed. Include before-and-after screenshots or a short recording for visible changes.
