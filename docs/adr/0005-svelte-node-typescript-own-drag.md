# Svelte 5 + TypeScript frontend, Node + TypeScript backend, our own drag module

The owner wants a lightweight stack that stays close to the platform, with performance and legibility first. The frontend is Svelte 5 + TypeScript built with Vite, with plain CSS and no UI kit. Svelte compiles to small plain JavaScript with no virtual DOM, and the owner already uses it in `zoomreader`. The backend is Node + TypeScript, so the Item and Source data shapes are shared with the frontend. Drag-and-drop is a small module of our own, built on pointer events.

## Considered Options

- **React**: too heavy for this app.
- **Flask + htmx**: htmx assumes the server owns the state, but here the state lives in the browser (ADR 0002), so htmx would have nothing to do.
- **Plain TypeScript with no framework**: the lightest, but every DOM update is written by hand, which is how Nullboard ended up storing its data model in the DOM.
- **A Python backend**: easier for the owner to read, but the data shapes would be defined twice.
- **The browser's built-in drag-and-drop API**: poor on touch, and its ghost image is hard to style.
- **SortableJS**: edits the DOM directly, which fights Svelte's state.
