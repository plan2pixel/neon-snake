# Neon Snake 2

Snake in pink and cyan, rebuilt so it's easy to play on a phone.

**Play it:** https://plan2pixel.github.io/neon-snake/

![Neon Snake 2](docs/screenshot.png)

## How to play

Eat the cyan dots to grow. Every fifth dot brings a gold bonus star worth 5 points, but it only stays for 6 seconds. Don't bite your own tail.

Pick your controls on the start screen:

- **Tap sides:** tap the left half of the screen to turn left and the right half to turn right. Best on phones, with no swiping needed.
- **Arrow pad:** big on-screen arrow buttons.
- **Swipe:** swipe in the direction you want to go.
- Arrow keys and WASD always work too.

Pick your edges:

- **Wrap around:** go off one side and come back on the other. Easier.
- **Walls:** touch the edge and it's game over.

Press the pause button, P or Esc to pause. The game also pauses when you switch tabs.

## How it's made

- TypeScript and an HTML canvas, built with [Vite](https://vite.dev). No other libraries.
- The board size adapts to the screen, so it fits a phone held upright, a laptop, or a small 16:9 box.
- Sounds are made in code with the Web Audio API.
- Best scores are saved in your browser with `localStorage`.
- Made with AI (Claude) for [Tinkerbin](https://tinkerbin.co.uk).

## Run it yourself

```bash
npm install
npm run dev     # local dev server
npm run build   # static site in dist/
```

Every push to `main` builds the site and publishes it to GitHub Pages (see `.github/workflows/pages.yml`).

## Licence

MIT
