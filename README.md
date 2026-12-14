<p align="center">
  <a href="https://kevintngo.github.io/space-hoops/"><img src="docs/media/banner.jpg" width="100%" alt="Space Hoops. The hero shoots over Rook, a robot, in the cargo bay of a space station."></a>
</p>

<h1 align="center">Space Hoops</h1>

<p align="center">
  One-on-one basketball in the cargo bay of a space station. It plays in your browser.<br>
  The art and the sound were made with models on <a href="https://fal.ai">fal</a>.
</p>

<p align="center">
  <a href="https://kevintngo.github.io/space-hoops/"><b>Play it</b></a>
  &nbsp;·&nbsp; <a href="#how-fal-was-used">How fal was used</a>
  &nbsp;·&nbsp; <a href="PROMPTS.md">The prompts</a>
</p>

<p align="center">
  <img src="docs/media/dunk.webp" width="49%" alt="The hero drives past Rook and dunks.">
  <img src="docs/media/fire.webp" width="49%" alt="A perfect release sets the ball on fire, and the basket ends in a fireball.">
</p>

## The game

You are the guard in green. Rook, the robot, is already on the court, running his drills. Walk up to him and press <kbd>F</kbd> to play him to 11. Let go of a shot at the perfect moment and the ball catches fire.

| To | Press |
| :-- | :-- |
| Move | <kbd>W</kbd> <kbd>A</kbd> <kbd>S</kbd> <kbd>D</kbd>, with <kbd>Shift</kbd> to sprint |
| Shoot | Hold <kbd>E</kbd> and let go in the green |
| Dunk or lay up | <kbd>Space</kbd>, near the rim |
| Dribble | <kbd>Z</kbd> and <kbd>C</kbd> are your two hands. <kbd>X</kbd> steps back, <kbd>R</kbd> fakes |
| Defend | <kbd>E</kbd> or <kbd>Space</kbd> to block, <kbd>Z</kbd> or <kbd>C</kbd> to steal |

On a phone it plays with touch buttons.

## How fal was used

Claude wrote the code, from the prompts in [PROMPTS.md](PROMPTS.md). Models on fal made the art and the sound, and scripts turned what came back into game assets. Each row below is one of those pipelines, read from left to right.

<p align="center">
  <img src="docs/media/fig-pipeline.jpg" width="100%" alt="Five pipelines, each from a fal model’s output to the game: the place, the players, surfaces, printed detail and sound.">
</p>

| Model | What it made |
| :-- | :-- |
| [Nano&nbsp;Banana&nbsp;3](https://fal.ai/models/google/nano-banana-3) | The look of the bay, both players’ model sheets, Rook’s design, the signs, the garden’s leaves, the hull outside the window and the logo |
| [GPT&nbsp;Image&nbsp;2.6](https://fal.ai/models/openai/gpt-image-2.6/sunburst/text-to-image) | The repeating surfaces, each with its height map, and the wear masks |
| [Tripo&nbsp;H3.5](https://fal.ai/models/tripo3d/h3.5/multiview-to-3d) | The two players’ bodies, each from four views |
| [ElevenLabs&nbsp;Sound&nbsp;Effects&nbsp;v3](https://fal.ai/models/elevenlabs/sound-effects/v3) | The sound effects |
| [ElevenLabs&nbsp;Music&nbsp;v2.5](https://fal.ai/models/elevenlabs/music/v2.5) | The music |

### What worked

- **Ask for something code can take apart.** Four views of a character on plain white, or a sheet of signs on flat magenta. Code cuts them apart, so one picture becomes many assets.
- **Let code do what has to be exact.** The models drew colour and height. Scripts made the surfaces repeat without a join, worked out their normal maps and rigged the bodies.
- **Attach what you already have.** A screenshot of the game kept our camera and court lines in the new design. The hero’s picture kept Rook in the same style.
- **Write down what you want before you judge.** Every sound has its intent written beside its prompt, and Gemini 4 Neon scored the takes blind against it.

The game also explains itself, in [How it was made](https://kevintngo.github.io/space-hoops/?show) on its title screen.

## Run it

```bash
git clone https://github.com/kevintngo/space-hoops.git
cd space-hoops
npm install
npm run dev
```

It needs Node 20.19 or newer and a browser with WebGL 2. The game is in [`src/`](src). The scripts that call fal, with the prompts they send, are in [`tools/`](tools).

## Credits

Models through [fal](https://fal.ai). Code by Claude. Listening by Gemini 4 Neon. Movement from Mixamo. Built with three.js, TypeScript, Vite and Blender.
