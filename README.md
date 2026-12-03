# Dalaran: the city in a globe

Day 3 of [Advent of AI Slop](https://advent-of-slop.quesma.com), "Snow globe".

**Page:** https://ogrodmichal.github.io/advent-of-slop-03-snow-globe/

A pixel-art snow globe holding Dalaran, the floating city of mages. The glass is a violet arcane barrier, and shaking
the globe sends loose mana drifting around instead of snow.

- Drag the globe (or press Space, or shake your phone) to shake it. Drag beside it, or use the arrow keys, to turn it.
- Ronin gives the speech about Algalon's defeat in the plaza, and has things to say about being shaken.
- Visitors fly in through the barrier and land on the terrace.
- Underneath, a drain sticks out of the rock. Now and then somebody leaves that way.

## Sources

- [three.js](https://threejs.org) for the 3D scene, rendered at a low resolution and scaled up for the pixel look.
- Dalaran, Algalon and the speech come from [World of Warcraft](https://worldofwarcraft.blizzard.com) by Blizzard
  Entertainment: the speech Rhonin gives in Dalaran after Algalon the Observer is defeated in
  [Ulduar](https://warcraft.wiki.gg/wiki/Ulduar). No external pictures, sounds or data; the scene is drawn in code.

## How it was made

Built with Claude Code (Claude Fable 5.2, with the repository set up by Claude Opus 5.5). Token count not recorded.

```sh
pnpm install
pnpm dev      # http://localhost:5173/
pnpm build
```
