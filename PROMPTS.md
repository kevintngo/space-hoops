# Space Hoops: the prompts

[Space Hoops](README.md) was built by talking to Claude. These are the prompts that shaped it, as they were typed, typos and all, apart from a few names that are left out or made general. Small fixes and one-word replies are left out too. Six pictures along the way show what the prompts changed.

[The idea](#the-idea) · [The hero](#the-hero) · [The first court](#the-first-court) · [More courts](#more-courts) · [The space level](#the-space-level) · [A team of agents](#a-team-of-agents) · [Rook](#rook) · [The making-of](#the-making-of) · [Shipping](#shipping)

## The idea

> I want to make a game demo, controls and gameplay mechanics of popular basketball games on Roblox, but perhaps chibi characters that represent basketball players (not too chibi).
>
> it's meant to be a game demo so it doesn't need to be 5v5.  do you think 1v1 is ok?
>
> Single player
>
> anything we could cut out of scope?

## The hero

> how best to make the characters?
>
> could they be this style and proportion (but wearing basketball) - not the clothes).
>
> it should be a AAA quality game demo
>
> Could you generate front back sides of a character on plain background with image 2.6 (sunburst)?
>
> maybe cel shaded

<sub>With a reference picture attached.</sub>

> how should we best do face expressions?  since tripo comes out as one face only

> what about hands?  do they need to be simplified?

> should it be a box or no.  can you show me the turn aroudn again?
>
> Also we're going to do the cel shading outside of tripo.  so make this concept art like 3d
>
> faceless with the best hands for this

> can you do anything now to draw on his face perfectly, with various facial expressions?  doesn't need to be a lot, but we need to cover blinks and such.
>
> could keep it simple
>
> Maybe use the new nano banana 3 on fal

> for textures, could we add textures via an image model?  or blender?
>
> i'm thinking there would be realistic clothing texture like this

<sub>With three reference pictures attached.</sub>

<p align="center"><img src="docs/media/prompts/hero.jpg" width="100%" alt="The hero three ways: a drawing of four views with no face, a sheet of nine faces, and the finished player in the game."></p>

## The first court

> can you make concept image of the basketball court now?
>
> remember that this is more of a version like popular basketball games on Roblox, but our own.  not overly complex, but we'll be adding tetxures on the ground and other surfaces

> can you start building it?
>
> Based on the concept images.
>
> No text/hud for now
>
> just one character with the ball and the basket.  Same controls/gameplay mechanics as popular basketball games on Roblox
>
> do what you can to make it AAA game.  Look at voidlight-vigil folder for our tech stack and setup and how it was build.
>
> Except everything is blender in our game, except the character.
>
> just the court and the basketball hoop and the character and bball for now.
>
> Playable in browser (mobile friendly - but focus on this later)
>
> Save in a new folder in games folder

<p align="center"><img src="docs/media/prompts/court.jpg" width="100%" alt="The first court two ways: the concept picture, and the first build in the game."></p>

> he still runs kind of funny though.  do we want to use mixamo?

## More courts

> let's have fantasy levels.
>
> so for now, keep this level but remove the background like the grass and trees and building.
>
> I'm thinking we have multiple levels, so organize the codebase to be ready for that
>
> and multiple 1v1 opponents.  So it's a first to X, and then you go to another opponent's home court
>
> and they'll be like fantasy courts, like a beautiful lava court or a snow mountain court or a space court.  with fantasy villain basketball players (not much taller than the main character, but like in monster form (humanoid) in jerseys
>
> Maybe make concept images first with nano banana 3
>
> of the courts and the characters

## The space level

> Analyze this game. Can you focus on making the space level from our concepts?
>
> You can use tripo3d h3.5 for props  if needed.
>
> Make a very beautiful hoop too that fits with the theme
>
> Do not have saturn planet or anything

> we're supposed to do the industrial indoor basketball court for this

> but a bit more unique .  use web search on concepts like this and see if there's any beautiful interior design for this type of sci fi level we could get influence from

> we're just going to do one level: the space level.  let's focus on it, make sure it's AAA, with amazing design, props and lighting

<p align="center"><img src="docs/media/prompts/space.jpg" width="100%" alt="The space level three ways: the concept picture, the first pass in the game, and the level as it is now."></p>

> \[…\] how about you (fable 5.2) make them in  blender

<sub>About the props in the bay.</sub>

> you can make textures for them with nano banana 3

> on the floor, let's have the fal.ai logo (like pro homecourt style)

> z-fighting on the hoop backboard, i think.  also,  let's make the hoop look better.  maybe translucuent doesnt look good here
>
> Also let's focus some energy into making the plants ont he left look good. maybe add texture to them and redo their models
>
> let's make the space in the back just a bit dark.  and the space station to be better looking and textured, and moving a bit
>
> huge fire explosion vfx when you hit a perfect shot with 'E'
>
> some of the light grey text needs better contrast ratio
>
> let's also generate a logo for this game. and rename the game to space hoops.
>
> All of this should be done with opus 5.5 sub agents

<p align="center"><img src="docs/media/prompts/fixes.jpg" width="100%" alt="Two fixes, before and after: the hoop's see-through backboard became a solid one, and the plants went from plain shapes to new models with textures."></p>

## A team of agents

> you could use subagents (opus 5.5) to do the work if needed. You are the planner and advisor.  Let's have opus 5.5 subagents as the implementers

> let's have some subagents (opus 5.5) work on other parts of the game too:
>
> \* one make the HUD/UI. loosely wcag 2.2-aa compliant but doesn't get in the way of the look and feel of the game.  look up popular basketball games on Roblox for the HUD inspiration and the controls.  We should also have the controls somewhere, maybe menu\
> \* one work on beautiful vfx.  Like some lightning when doing slam dunk or other effects.  See how \[…/ashgate\] does lightning effect for example\
> \* one fix the character's animation, his run with the arms and hands still looks weird.  when dunking, one arm looks messed up.   really make sure his runs

> one opus 5.5 agent should be working on the gameplay for the 1v1 to make sure the system works properly (if the other agent isn't already working on this)
>
> new opus 5.5 agent will work closely with gemini 4 neon.  we have neon via the agy cli.  so the agent will use that. it will be make sounds with elevenlabs and music (music should be fitting but not overly distracting).  and gemini will listen carefully to make sure that that sound effects are great
>
> new opus 5.5 agent will implement the loading screen for the game.  it will be simple loading, like black screen but it has a loading in the center, tastefully animated.

## Rook

> let's spin up a subagent opus 5.5 .  tell it how to build an opponent for this 1v1. and make the opponent, it's a space mech character wearing a faceless helmet. same cel sharing and textures process
>
> maybe he has a core body made with tripo (so using the same bones and animations as the main character), but also using tripo to generate various parts of his armor separately so taht it's not one mesh

> mech opponent should have a jersey if possible

<p align="center"><img src="docs/media/prompts/rook.jpg" width="100%" alt="Before, the rival was a second copy of the hero. After, the rival is Rook, a robot in a red jersey."></p>

> can you make the rival a bit easier (since it's a demo, i don't want to look too bad)

> can you paint the eyes/expression in the black part of his visor, with some ways to make it look digital
>
> add a bit more texture on his gear
>
> make a subagent opus 5.5 to polish and refine details in the game (just the look, maybe the level, and lighting and any other AAA quality game things that i'm not aware of that would make our game look more aaa)

> it shoudl be similar to popular basketball games on Roblox where the rival has his own ball and he's practicing, shooting free throwws, layups, dunks etc.  and then you can go up and challenge, and then the 1v1 starts.  not at the beginning
>
> make an opus 5.5 agent that does that
>
> also an opus 5.5 that does short cinematic at the beginning to show the stage.  and a cinematic when you challenge the opponent .  just very quick ones but AAA camera work.  skippable with holding spacebar.  you are the best cinematic director.  again make it quick , just to set the stage

<p align="center"><img src="docs/media/prompts/visor.jpg" width="100%" alt="Rook's visor three ways: black at first, then a sheet of faces drawn in lights, then one of those faces in the game."></p>

## The making-of

> when you're done, i want you to look at \[…/howto-kit\]
>
> This game is meant as a demo on how we used fal.
>
> I want you to create a button inside this game, when I click it (maybe on main menu and also in escape menu), it becomes a presentation (exitable).  but no elevenlabs voice.  I'm going to be presenting this.  clicking thru and it moves to different scenes .  about how we created this game.  AAA quality, interactive experience.  showing the things like services used on fal (this is a fal demo).  and how we used tripo, nano banana 3, and so on.  it shows the meshes and so on.  similar to howto-kit, but it's completely in this 3d space with moving camera and completely interactiev and beautiful.  it has some text (easy to read for a presentation, and other UI like arrows and such that makes it very intutive and easy to understand
>
> you can also use fal for anything to make this interactive experience. AAA quality

> we don't need the json part because it's a less tehcnical audience. (each job is just...)
>
> Also for the "one sheet in", i guess we only need nano banana 3 one.  the other one doesn't really make sense
>
> for the triangles one, we should be able to zoom in to see the triangles
>
> For a lot of the scenes, i shoudl b eable to zoom and pan
>
> ther eshould be more than 8 steps though.  like concept art for the place and other interesting things

> let's replace the "made with fal " slide at the end with just a "Thank you" slide, with the fal logo.
>
> make it look good, maybe with the robot waving and the character holding a 3d fal logo (pink, just the symbol).

> his hands look off holding the fal logo, fix that.  also the robot's arms and waves look off.  maybe see if mixamo has anything we could use, maybe the robot is dancing, like locking hip hop dance from mixamo.

## Shipping

> maybe make music just slightly louder by default.  once all done, have an opus 5.5 subagent clean up the codebase, removing all code and files we don't need.  all our generations and concept images should stay tho (they should be in a separate folder i think). remove all comments in code.
>
> tell opus 5.5 subagent to add a nice opengraph image and then push here: https://github.com/kevintngo/space-hoops.git
>
> i'm going to host on vercel (http://space-hoops-demo.vercel.app/)

> host our space hoops game on github pages.  make sure it has opengraph and favicon
