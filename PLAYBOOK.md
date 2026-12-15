# Making games with fal: a playbook for agents

This page is for an AI agent that has been asked to make a game and can call models on [fal](https://fal.ai). It shows how to turn those models into finished game assets: places, characters, surfaces, signs and sprites, a logo, sound effects and music.

The method comes from building [Space Hoops](README.md), the game in this repository: https://github.com/kevintngo/space-hoops . Every script linked below is a file there. That game is 3D and runs in a browser. The page is written to carry over to any game, in any engine and any style. What it says about 2D follows from the same method but was not tried, and is marked so.

**How to read it.** Parts 1 to 4 apply to every game. Part 5 lists the models this game used, with the inputs it sent. Part 6 has one recipe for each kind of asset: the steps, the prompt, then the method its code uses, in numbers. Parts 7 to 9 cover judging the results, what goes wrong, and what to check before shipping.

**How far to trust each statement.** The page keeps three kinds apart.

- **Done here.** What this game did. The script is linked and can be copied.
- **From fal's docs.** This game's tools call fal's queue, and one storage route, over plain HTTP. What the page says about fal's clients, cancelling, the catalog and the model pages was read in fal's documentation in December 2026 and was not exercised here.
- **Not tried here.** Advice that follows from the method but was not tested in this game. Send one test request before you build on it.

**The catalog on fal changes.** Treat every endpoint id and parameter name on this page as a starting point, and read the model's own page before you call it. Part 4 shows how.

[1. The idea](#1-the-idea) · [2. Plan](#2-plan-the-assets-before-you-make-any) · [3. Set up](#3-set-up) · [4. Find a model](#4-find-a-model-and-read-its-schema) · [5. Models used here](#5-the-models-this-game-used) · [6. Recipes](#6-recipes) · [7. Review](#7-review) · [8. What goes wrong](#8-what-goes-wrong) · [9. Before you ship](#9-before-you-ship) · [10. Where to look](#10-where-to-look-in-this-repository)

## 1. The idea

A model gives you raw material: a picture, a mesh, a sound. A game needs assets: a texture that repeats without a join, a body with a skeleton and few enough triangles, a sound that starts on its first sample. Code closes that gap. So every asset is a small pipeline: **a prompt, a model, then a script.**

Seven habits made the difference in this game.

1. **Ask for something code can take apart.** Four views of a character on plain white. Sixteen signs on flat magenta. Eight separate bounces with a pause between each. One request gives many assets, and a script cuts them apart.
2. **Let code do what has to be exact.** Models are good at colour, shape and style. Scripts do what must be exact: repeating without a join, normal maps, sizes, skeletons, loop points, loudness, and anything the gameplay measures, such as the height of a rim or the width of a door.
3. **Attach what you already have.** A screenshot of the game keeps your camera and layout in a new design. The first character's picture keeps the second in the same style. A chosen draft keeps its design through a refining pass.
4. **Make several, keep one, then refine it.** Draw a few directions from one template, look at them side by side, choose, and send the chosen one back for a cleaner pass.
5. **Write down what you want before you judge.** One sentence of intent beside each prompt: what the asset is, where it appears, what it must not be. Judge candidates against that sentence. This game wrote one for every sound. Write one for every asset.
6. **Judge it in the game.** A texture is right when the wall looks right from where the player stands. A sound is right when it sits in the mix under the music.
7. **Make every request repeatable.** Prompts live in files, results are saved to disk at once, and a script skips whatever it already has.

## 2. Plan the assets before you make any

1. **Fix the style in one sentence and the camera in another**, for example: chunky, toy-like 3D with flat clean colours; seen from behind the player. The style sentence goes into every prompt for a concept, a character or a sheet of art. The camera sentence goes into pictures of places and, in a game seen at an angle, into its sheets of things that stand on the floor (6.10). Surfaces are described as materials seen straight on, with neither sentence (6.5).
2. **List what the player sees and hears.** Play one minute of the game in your head and write down the place, each character, each thing that is held or used, each surface, each sign and icon, each screen, each sound, and the music.
3. **Sort the list by recipe** (Part 6). A game needs only a few pipelines, each run many times.
4. **Decide what a model makes and what code makes.** Models give the look: concepts, organic bodies, materials, printed art, sound. Code builds whatever has exact sizes or simple geometry, and whatever the gameplay measures.
5. **Make an anchor first.** One picture that fixes the style, such as the main character or the main place, drawn from words alone. Attach it to later requests so that everything else matches it.
6. **Build the game in grey boxes and silence first**: plain untextured blocks at the real sizes, seen by the real camera. Assets go into a game that already plays, so each one can be judged where it will be used.
7. **Agree a limit with your user** before the first paid request (Part 3).

Then work in this order: the anchor, places, characters, surfaces and sheets, the logo, sound, music. Each stage hands the next its references.

**The same plan for another game.** As a test of this page, agents that had read nothing else used it to plan a different game: a kitchen game for up to four players who cook against the clock, with friendly zombies as the cooks. The plan is on paper and has not been built.

| What the game needs | Recipe | Note |
| :-- | :-- | :-- |
| A style sentence, a camera sentence, the lead cook, the first kitchen | Part 2. The cook's concept by step 1 of 6.2, the kitchen by 6.1 | The cook's picture is the anchor |
| Four cooks | In 3D, 6.2 once and a tint for each player. In 2D, a sheet of parts for each facing (6.10) | Their groans are sound effects, not speech |
| Walking, carrying, chopping, washing | Steps and poses written in code on the rig (Moving, in 6.2) | No model is needed |
| Counters, hobs, chopping boards, a sink, a serving hatch | In 3D, by script (6.4). In 2D, sheets drawn at the game's angle (6.6, 6.10) | The kitchen is one grid that drawing and collision both read |
| Floor and walls | 6.5 | A regular tiled floor is asked for by exact counts and is not cross-faded |
| Each ingredient and dish in every state: whole, chopped, cooked, burnt, plated | In 3D, small models by script (6.4), or a generated mesh for an organic shape (6.10). In 2D, 6.6 with the grid cutter, drawn at the game's angle (6.10) | In 2D, the states of one thing share a sheet, so their sizes match |
| Order tickets, timers, icons, the score | Icons by 6.6. Frames, bars and words are drawn by the game | Check the icons at their real size |
| Steam, smoke, fire, splashes | Drawn by code, or as white on black (6.10) | A key colour cannot cut soft edges |
| Signs, stains, cracks, posters | 6.6 | |
| A logo, an icon, a card for link previews | 6.7 | |
| About thirty sounds: steps, picking up, putting down, chopping, sizzling, boiling, a bell, an alarm, fire, plates, serving, washing, orders, coins, menus, a countdown | 6.8 | Sizzling, boiling, fire and washing are loops |
| Music: a loop for play, a faster one for the last minute, one for the menu | 6.9 | Each is its own request |

## 3. Set up

### The key

- Create a key at https://fal.ai/dashboard/keys and put it in the environment as FAL_KEY. fal's clients read that name.
- Over plain HTTP, every request to fal's own addresses (submit, status, result, cancel) carries a header named Authorization whose value is the word Key, a space, and then the key. A request with a body also carries a header named Content-Type with the value application/json.
- Downloading a result file needs no key. Do not send the key to file addresses.
- The key belongs in the tools that make assets, never in the game. A game made this way ships finished files and calls no model while it runs. If yours must call one, route the calls through a proxy on a server; fal's docs describe one.
- Keep the key out of git.

### Calling a model

Every call goes through a queue: submit, wait, collect, download.

**Over plain HTTP.** This is what this game's tools do, in [tools/lib/fal.mjs](tools/lib/fal.mjs), a file short enough to copy whole.

| Step | Request | What comes back |
| :-- | :-- | :-- |
| Submit | POST to https://queue.fal.run/ followed by the endpoint id, with the model's input as the JSON body | JSON holding request_id, status_url, response_url and cancel_url |
| Wait | GET the status_url every two or three seconds | JSON whose status is IN_QUEUE, IN_PROGRESS or COMPLETED |
| Collect | GET the response_url | The model's output as JSON, holding the address of each file it made |
| Download | GET each file address, with no key | The bytes, which you save to disk at once |

- **Use the addresses in the submit answer.** Do not build the status or result address yourself. fal's docs say that for an endpoint id with more than two parts they leave the later parts out.
- **Write the log line as soon as the submit answers**, with the request id and both addresses. If the run then crashes or runs out of time, collect the result from the logged address. Do not send the request again.
- **COMPLETED means finished, not succeeded.** fal's docs say a failed request also ends as COMPLETED, with fields named error and error_type in the status answer. The collect step then answers with a code other than 200. Treat that as a failure and keep its body. A 422 means the input was wrong, and its body holds a list named detail that gives the field, the reason and the kind of error.
- **A network error while waiting is not a failed request.** Ask again.
- **Results do not stay.** fal's docs say a result can be collected for an hour at most, and for only minutes when it is large, and file addresses can expire. Collect and download in the same run.
- **Requests queue.** An account runs a limited number at once and the rest wait their turn, so several can be sent together.
- **Requests can be slow.** A detailed mesh took this game about four minutes, and the model pages warn that a large picture at the highest settings can take several. This game waits up to half an hour.
- **To cancel**, fal's docs say to send PUT to the cancel_url.

**With fal's client** (from fal's docs). The clients wrap the same steps.

| | JavaScript | Python |
| :-- | :-- | :-- |
| Package | @fal-ai/client, which exports fal | fal-client, imported as fal_client |
| Run and wait | fal.subscribe(endpoint id, { input }) answers with an object whose data is the model's output | fal_client.subscribe(endpoint id, arguments=input) returns the model's output |
| Submit now, collect later | fal.queue.submit(endpoint id, { input }) answers with the request_id. fal.queue.status and fal.queue.result take the endpoint id and that id | fal_client.submit(endpoint id, arguments=input) returns a handle with request_id, status() and get() |
| Upload a local file | fal.storage.upload(file) takes a File or a Blob and returns an address | fal_client.upload_file(path) returns an address |

The endpoint id is a string, such as google/nano-banana-3. The input is an object holding the model's fields (Part 5). For anything slow, submit and collect, so that the request id is in your log before the wait begins. Each model's page for agents (Part 4) shows these calls written out in full.

### Files in

A model takes a picture as an address. fal's docs give three ways to supply one: the client's upload call, which they recommend; any public address; or a data URI, for a file of a few kilobytes at most.

- **What this game does instead.** Its tools use a storage route that fal's public docs do not describe. A POST to https://rest.alpha.fal.ai/storage/upload/initiate, with the key header and a JSON body holding file_name and content_type, answers with upload_url and file_url. The bytes go to upload_url with PUT, with the file's type as the Content-Type and no key, and file_url is handed to the model. It works today and may change, so prefer the client's upload call. Uploading with the client and running the queue over HTTP go together without trouble.
- **Upload again on each run.** Uploaded files and result files may be removed after a time, so do not store an address for later. Within one run, upload each file once and reuse its address.
- **A result address is a public address**, so a fresh one can be handed straight to the next request. This game uploads the saved file instead.

### Build these around the call

- **Save at once.** Download every result in the same run and keep the raw file.
- **Keep three places apart.** Raw results go in a folder that git ignores (here, art). Scripts and their manifests go in tools. Finished files go where the game loads them (here, public/assets).
- **Skip what exists.** Before a request, check for its output file and skip the request unless a flag on the command line forces it. The check looks at the file, not at the prompt, so after changing a prompt, run again with the flag. Where an asset has several candidates, keep an index of which prompt made which file and draw only the prompts that are not in it yet. This game's scripts are uneven here, so do not copy them blindly: the flag is named force in some and again in others, [tools/surfaces.mjs](tools/surfaces.mjs) has the check but no flag, and [tools/concept.mjs](tools/concept.mjs) and [tools/uiart.mjs](tools/uiart.mjs) have no check at all. Give all of yours one check and one flag.
- **Keep a request log with a limit.** A text file with one JSON object on each line, one line for each request: the time, the endpoint, a note saying what it was for, the request id, the status and response addresses, and your estimate of what it cost. Before each request, add the estimates up and stop if this one would pass the limit your user set. If they set none, ask before the first paid request. When you send several together, check the sum of the whole batch first, because no line is written until a submit answers. This game's own log leaves the two addresses out. Put them in yours, so that a request which outlives its run can still be collected.
- **Where an estimate comes from.** The price section of the model's page (Part 4), or a GET with your key to https://api.fal.ai/v1/models/pricing?endpoint_id= followed by the endpoint id, which answers with a unit price and its unit. An estimate is that price times the units you ask for, such as pictures or megapixels, seconds of sound, minutes of music, or meshes. Keep the estimates and the limit in the currency the prices are quoted in.
- **Keep prompts in files.** A prompt typed on a command line is lost. Keep each one in its script, or in a manifest beside it (a JSON file that lists the assets and their settings), so that a fix is an edit and a rerun.
- **Save the answer with the result** for anything slow. This game writes the mesh model's whole answer beside each mesh. Save the input you sent there too.
- **One script for each kind of asset, in steps**, for example draw, cut, pack. Only the steps that call a model cost money. This game's character script has two, the sheet and the mesh; the concept picture was drawn before it. The rest can be rerun freely while you tune them.

The scripts in this game use sharp and Pillow for pictures, NumPy and SciPy for cutting, Blender run without its window for meshes, and the audio converter that comes with macOS (ffmpeg does the same job anywhere).

## 4. Find a model and read its schema

This game used eight endpoints. Yours will need others. Do not trust a remembered endpoint id or parameter name, including the ones on this page. Look them up. Everything in this part is from fal's docs.

| To | Address |
| :-- | :-- |
| Search the catalog by words | https://api.fal.ai/v1/models?q=remove%20background |
| List one category | https://api.fal.ai/v1/models?category=image-to-3d |
| Read one model's page for agents | https://fal.ai/models/tripo3d/h3.5/multiview-to-3d/llms.txt |
| Read one model's schema as OpenAPI | https://fal.ai/api/openapi/queue/openapi.json?endpoint_id=tripo3d/h3.5/multiview-to-3d |
| Read one model's price, with your key | https://api.fal.ai/v1/models/pricing?endpoint_id=tripo3d/h3.5/multiview-to-3d |
| Browse by eye | https://fal.ai/explore |

1. **Search the catalog.** It answers without a key, though only a few times in a row. When it answers 429, wait the number of seconds in its Retry-After header, or send your key in the Authorization header. Each item has an endpoint_id and a metadata block with display_name, category, description, status and license_type. A model that is being withdrawn also has retires_at and replacement.
2. **Read the model's page for agents.** It lists every input with its type, default and allowed values, the output fields, the price and the unit it is quoted in, and working examples.
3. **Check three things before you build on a model.** Its licence allows your use. It is not about to be withdrawn. You know what a request costs: prices are quoted in different units, such as a picture, a megapixel, a token, a second or a minute of audio, or a mesh.
4. **Send one request first**, at low settings, only to confirm the field names and the shape of the answer. Then make the real assets at full quality.

If an endpoint id on this page has gone, look for the replacement named in its catalog entry, or search its category and read the new model's page.

| You need | Search this category |
| :-- | :-- |
| A picture from words | text-to-image |
| A picture changed, or drawn from reference pictures | image-to-image |
| A mesh from one picture or several | image-to-3d |
| A mesh from words | text-to-3d |
| Sound effects or music | text-to-audio |
| A voice reading a line | text-to-speech |
| A moving clip from a still, or from words | image-to-video, text-to-video |
| Audio cleaned, split or changed | audio-to-audio |
| Words from speech | speech-to-text |

For jobs without a category of their own, such as removing a background, enlarging a picture or rigging a mesh, search by words.

fal also runs an MCP server at https://mcp.fal.ai/mcp-relay with tools to search models, read prices, run models and upload files. If your environment has it connected, it does all of the above. fal's own short guide for agents is https://fal.ai/llms.txt , and its docs index is https://fal.ai/docs/llms.txt .

## 5. The models this game used

In the input column, a value is a string unless it is a number or the words true or false.

| Job | Endpoint | Input this game sent | Take from the result |
| :-- | :-- | :-- | :-- |
| Draw a picture, or redraw one from reference pictures: concepts, model sheets, sheets of signs and leaves, four tiles, the logo | **google/nano-banana-3** and, with pictures attached, **google/nano-banana-3/edit** | prompt; image_urls, a list, on the edit endpoint; resolution 2K, or 4K for a model sheet; aspect_ratio 16:9, 1:1 or 4:3; output_format png; thinking_level high | images[0].url |
| Surfaces that repeat, their height maps, and wear masks | **openai/gpt-image-2.6/sunburst/text-to-image** and, with pictures attached, **openai/gpt-image-2.6/sunburst/edit** | prompt; image_urls on the edit endpoint; image_size square_hd; quality high; output_format png; num_images 1 | images[0].url |
| A character's body from four views | **tripo3d/h3.5/multiview-to-3d** | image_urls in the order front, left, back, right; texture true; pbr true; texture_quality detailed; geometry_quality detailed | model_mesh.url, a GLB file |
| One object from one picture. A trial of armour pieces, which did not ship | **tripo3d/h3.5/image-to-3d** | image_url; geometry_quality detailed; face_limit 60000; texture false and pbr false, because only the shape was wanted. For a finished prop, set texture true | model_mesh.url |
| Sound effects | **elevenlabs/sound-effects/v3** | text; duration_seconds, where this game asked for 0.5 to 22; prompt_influence, where this game used 0.5 to 0.7; loop, true for a sound that sustains and false for the rest; output_format mp3_44100_192 | audio.url |
| Music | **elevenlabs/music/v2.5** | prompt; music_length_ms 120000; force_instrumental true; output_format mp3_48000_192 | audio.url |

This game used 16:9 for concepts, model sheets, the logo and a sheet of four posters, 1:1 for tiles, the icon and most sheets of items, and 4:3 for a sheet of four columns and three rows. What came back: 2048 pixels square at 2K and 1:1, 2720 by 1530 at 2K and 16:9, 2336 by 1752 at 2K and 4:3, 5440 by 3060 at 4K and 16:9, and 1024 pixels square for square_hd.

Other models name their outputs differently. The output fields are listed on each model's page.

What the model pages allowed when this was written. Check before you rely on any of it.

| Model | Limits and options |
| :-- | :-- |
| Nano Banana 3 | resolution 1K, 2K, 4K or 8K. aspect_ratio auto, 21:9, 16:9, 3:2, 4:3, 5:4, 1:1, 4:5, 3:4, 2:3, 9:16, 4:1, 1:4, 8:1 or 1:8. num_images 1 to 4. thinking_level minimal, medium or high. A seed. background auto, transparent or opaque, where transparent needs png. A mask_url on the edit endpoint. The last two were not tried here |
| GPT Image 2.6 | image_size as a preset such as square_hd, or as a width and a height in multiples of 16, no edge above 3840, no shape beyond 3 to 1. quality auto, low, medium, high, xhigh or max. num_images 1 to 10. Up to 16 reference pictures on the edit endpoint. No seed |
| Tripo H3.5 | 2 to 4 views on the multiview endpoint, of which the front is required. face_limit 1000 to 5,000,000 on both endpoints. texture_quality standard, detailed or extreme. geometry_quality standard or detailed. Seeds for the mesh and the texture. The result carries a task_id that the page says Tripo's rigging endpoints accept, not tried here |
| ElevenLabs Sound Effects v3 | duration_seconds 0.5 to 30. prompt_influence 0 to 1, default 0.3; higher follows the words more closely, with less variety. loop true or false |
| ElevenLabs Music v2.5 | music_length_ms 3000 to 600000. force_instrumental. A seed. A composition_plan in place of a prompt, not tried here |

How the work was divided here:

- **Nano Banana 3** drew whatever had to match a reference, every sheet of many items or exact lettering, and four tiles from words alone: two with a regular pattern, a crinkled foil and the grain for the interface.
- **GPT Image 2.6** drew the eleven materials that have height maps, turned each one into a height map with the same layout, and drew the wear masks.
- **Tripo H3.5** made the two players' bodies, where organic shape matters most. Props and armour pieces were first tried as generated meshes and then built by script instead, because they had to fit exact sizes, share materials and stay light. Only the armour trial is still in the scripts.
- **ElevenLabs** made every sound file and the music. The game adds a few low tones of its own under its biggest hits.

## 6. Recipes

### How the prompts are written

The same few moves appear in every prompt in this repository.

- **Say what the picture is for**: for 3D modelling, as a cut-out texture, as a title logo. A model draws differently when it knows the use.
- **Say what to keep, then what to change**, when a picture is attached. When two are attached, say which is which: the first picture is the character; the second shows the style to match.
- **Describe with nouns and materials**, not moods: worn gunmetal deck plating with bolted seams, not a cool floor.
- **Fix the view and the light**: flat and front-on, or three-quarters from a little above; soft, even, shadowless light.
- **Fix the background**: plain white for a picture going to a mesh model, one flat key colour for a picture that code will cut out. A key colour is a colour the art does not contain, which code turns into transparency.
- **Quote exact lettering** and say that no other words may appear.
- **End with what must be absent**: no text, no logos, no shadow, no other characters.
- **Use a template with a slot.** One shared paragraph and one line for each item keep a set consistent.
- **Describe the style in your own words.** Never name another game, a film, a brand or an artist in a prompt, even as a style to follow.
- **Ask for full quality on anything code will cut**: PNG output, high resolution, the model's highest thinking or quality setting.

In the patterns below, square brackets mark what you fill in.

### 6.1 A place

You get the look of a level, as a picture the level can be built to match.

1. Take a screenshot of the level as it stands, with the real camera and the real sizes.
2. Send the screenshot to an image-edit model at 16:9. Say what must stay and what to redesign.
3. Build the level to match the picture, by script (6.4).
4. Compare the game with the picture from the same camera, one laid beside the other.

> This is a screenshot of our [style] game: [what the picture shows]. Keep exactly the same camera angle and framing, the same [layout the gameplay depends on], and the same [player character]. Redesign everything else as [the place, in a phrase]. [The place: its floor, walls, structures, light and mood, in concrete nouns.] Everything is built from simple, chunky, hard-edged shapes (slabs, blocks, columns, beams, plates, pipes, chains) of the kind a level artist models by hand from primitives: clean, bold and readable, with no fussy sculpted detail. Keep the same [clean, colourful, slightly toy-like] look as the screenshot: readable shapes, rich materials, beautiful lighting; not photoreal, not grim or gory. The [play area] must stay flat, clear of obstacles and easy to read. No text, no HUD, no logos, no other characters.

The picture comes back framed by your own camera, so every shape in it can be measured against the game. The sentence about simple shapes keeps the design buildable.

This game sent a screenshot of an earlier, finished level and asked the model to keep its look. A screenshot of grey boxes has no look to keep. Drop the sentence that begins Keep the same look, and write instead that the grey blocks are placeholders and that the style to match is the second picture's. Attach your anchor picture as that second picture. That variant was not tried here.

Script: [tools/concept.mjs](tools/concept.mjs).

### 6.2 A character

You get a rigged body the game can animate.

1. **A concept picture** of the character, in the game's style. No script here draws the first one, so there is no prompt to copy. Ask for one whole figure on plain white, in your style sentence.
2. **A four-view model sheet**, by image edit of the concept, at 4K and 16:9.
3. **Cut the sheet** into four pictures of one size, by code.
4. **Multiview to 3D**, with the four pictures in the order front, left, back, right.
5. **Clean and rig by script**, in Blender without its window.
6. **Animate in code.** The game poses the body each frame from a few targets, and a solver places the joints. Steps and actions are written in code, and seven motion-capture clips from Mixamo add the sway of walking and running. No model on fal made the movement (see Moving, below). The catalog lists motion models, not tried here.
7. **Draw the face apart from the body**, as cells of one picture that the game swaps as the mood changes.

The sheet prompt, as this game sent it, with slots. The script says he and his where this says the character.

> Redraw this exact 3D character as a clean four-view model sheet for 3D modelling, keeping its design, proportions, colours, [blank face and simplified chunky hands] exactly as they are.
>
> Four full-body views in one row, evenly spaced with wide empty gaps between them, all at exactly the same scale with feet on the same baseline and heads at the same height, in this order from left to right: 1. FRONT view, facing the camera. 2. LEFT SIDE view: an exact side profile seen from the character's left-hand side, facing the LEFT edge of the picture. 3. BACK view, facing away from the camera. 4. RIGHT SIDE view: an exact side profile seen from the character's right-hand side, facing the RIGHT edge of the picture.
>
> Pose, identical in every view: standing straight in a wide symmetrical A-pose, both arms straight and held out 45 degrees away from the body with a clear wide gap between each arm and the torso, hands well away from the thighs, palms facing down and back, fingers together, thumbs forward; legs straight and slightly apart with a clear gap between them, feet flat and pointing forward. In the two side views the arms hang at the same 45 degree spread, seen edge on.
>
> Completely blank smooth face: no eyes, no eyebrows, no mouth, [no facial hair, only the small nose bump and the ears].
>
> Smooth stylised 3D render, soft even shadowless studio lighting, matte materials, flat clean base colours, no outlines, no ground shadow. Pure plain white background. No text, no labels, no numbers, no logos.

Each part of that prompt is there for a reason.

- **The same scale and baseline** let code cut the four views and hand them to the mesh model as matching pictures.
- **The wide A-pose with clear gaps** is what lets a script find the joints. If the arms touch the body, the mesh fuses them and the rig script stops.
- **The blank face** keeps the face out of the mesh texture, where it could never change. The nose bump stays, because the game places the face from it.
- **Flat, shadowless colour** becomes the body's texture, so any shadow in the sheet would be painted on for good.

**Cutting the sheet, in numbers** ([tools/cast.mjs](tools/cast.mjs)).

- A pixel belongs to a figure if any of its three channels is below 236 out of 255.
- A column of the picture counts if more than 0.4% of its pixels belong to a figure. Runs of such columns closer together than 1.2% of the sheet's width are joined, and a run wider than 4% is a figure. If there are not exactly four, the script stops.
- All four share one top and one bottom, the highest and lowest figure pixels on the sheet, and one square, 1.08 times the larger of that height and the widest figure. Each figure is centred on white in that square and resized to 1536 pixels. One box for all four keeps them at one scale.

**The mesh.** The request is in Part 5. The answer was a GLB file of about five million triangles and about 150 megabytes. Keep it out of git.

**Rigging, in numbers** ([tools/blender/rig-chibi.py](tools/blender/rig-chibi.py)).

- **Prepare.** Join the parts into one skin and weld points that coincide. Stand it on the ground, scale it to the game's height (1.5 units here), centre it, and turn it to face forward; the toes tell which way that is. Cut it down to the target of 30,000 triangles if it has more than a tenth above that.
- **Find the joints from the shape.** The neck is the height, between 50% and 82% of the body, where the body is narrowest. For each arm, start at the hand and move up in thin slices, following the gap between arm and trunk; the armpit is where the gap closes. If no gap is found, the script stops and says the arms must be held away from the body. The shoulder sits on the arm's own axis, under the top of the shoulder. The elbow is 30% and the wrist 60% of the way from shoulder to fingertip. The crotch is the lowest height at which the body crosses the centre line. The hips sit just above it, the ankles at about 10% of the height, and the knees halfway between.
- **Fifteen joints**: hips, torso and head, then an upper arm, forearm, hand, thigh, shin and foot on each side. The torso and the thighs hang from the hips; the head and the upper arms hang from the torso.
- **Weights.** Each joint's share ramps smoothly across its boundary, over a band of about 5% of the height at an elbow or a knee. The shares are then smoothed three times along the mesh's edges and scaled so that each point's shares add up to one.
- **Out.** Textures of 2048 pixels at most. A GLB with the skeleton, Y up, with WebP textures. Beside it, a JSON file with the joint positions, the hands and the way each palm faces, the box round the head, the nose point and the toes, which the game reads instead of measuring the mesh again. And renders of three poses to check: at rest, shooting and crouching.

This rig suits a two-legged body in an A-pose. For another kind of body, write another script, or search the catalog for a rigging model (not tried here).

**Moving, in numbers** ([src/play/figure.ts](src/play/figure.ts), [src/play/clips.ts](src/play/clips.ts), [tools/blender/clip.py](tools/blender/clip.py)).

- **A pose is a set of targets**, not fifteen rotations: where the hips are and how they lean, the turn of the spine and of the head, where each hand and each foot is, which way each elbow and knee points, which way the fingers and the palm face, and how far each foot tips.
- **A solver places the joints** every frame. Each limb is two bones. Given the shoulder and the hand, or the hip and the foot, the elbow or knee goes where the two lengths meet, on the side its hint points to. A target out of reach is pulled in to 99.9% of the limb's length. A hand's target can be an object, so the hand follows what it holds.
- **Actions are poses written in code**: a shot, a dunk, a crouch. The game blends from one pose into the next over a fraction of a second.
- **Steps are code too.** Each foot is planted and lifted in turn, at a rate set by the real speed, so feet do not slide.
- **Motion capture adds the life.** Seven clips (standing, jogging, sprinting, backing up, a sidestep each way, and a dribble) came from Mixamo as FBX files. A Blender script reads fifteen named joints at every frame and writes them as tracks of the same targets: positions as offsets from the rest pose, divided by the length of the source's leg, and directions as vectors of length 1. Stored that way, a clip fits a body of any proportions. The script also takes the forward travel out, so that a clip runs on the spot, starts each walking loop where the left foot lands, and measures its speed from the planted feet. The game takes the lean, the twist and the arm swing from these clips and lays them over its coded steps.
- **For another game**, start with code alone: a stepping walk and one pose for each action, such as carrying, chopping or washing, need no clips. Add motion capture if the movement looks stiff. A walk with no clips at all was not tried here.

**The face.** The first player's face is one picture of 8 columns by 4 rows of cells: a row of eyes, a row of brows, a row of mouths and a row for a beard. The body's material draws one cell of eyes, one of brows and one of mouths on the front of the head, and the beard where a player has one, all placed from the nose point in the rig file ([src/play/figure.ts](src/play/figure.ts)). The game picks the cells by mood, and blinks by swapping the eyes for a moment ([src/play/baller.ts](src/play/baller.ts)). No script here draws the cells. Recipe 6.6 with the grid cutter is the way to make them. Features that never change can stay on the body.

Numbers from this game: the first player's body went from about five million triangles to 30,000. The second is a body of about 22,000 with about 24,000 more in armour built by script.

One option this game did not use on this request: face_limit, which caps the triangles in the answer.

Scripts: [tools/cast.mjs](tools/cast.mjs), [tools/blender/rig-chibi.py](tools/blender/rig-chibi.py), [tools/mocap.mjs](tools/mocap.mjs), [tools/blender/clip.py](tools/blender/clip.py).

### 6.3 More characters in the same style

1. Attach the first character's picture and ask for the same proportions, scale and rendering style.
2. Write one template with slots (clothes, colours, head, details), fill it several ways, and compare the designs side by side. This game filled it four ways and asked for each design three times on one picture: from the front, from three-quarters front and from behind.
3. If the chosen design wears hard parts over a body, such as armour, a helmet or a pack, redraw it stripped to the bare body. Make the four-view sheet from that picture (6.2) and send only the bare body to the mesh model.
4. Build the hard parts by script on the finished skeleton (6.4). Each piece moves with one joint. They stay crisp, and the design picture remains their reference. Soft clothes that hug the body stay in the body's picture.

> Redraw this character as its bare body only, for 3D modelling, keeping exactly its proportions, size, pose spacing and [clothes]: take off ALL of its [armour and helmet]. What remains, and nothing else: [the plain body, described part by part]. Show it ONCE, from the front, centred, facing the camera, standing straight with arms held out about 30 degrees from its sides with a clear gap between each arm and the body, legs slightly apart with a clear gap between them. [The style paragraph shared by every character prompt, ending: pure plain white background, no ground shadow.] The first picture is the character; the second shows the body proportions and rendering style to match.

The trial that did not ship: each armour piece drawn alone from the chosen design, then sent to image to 3D. The pieces had to fit the body exactly, share materials and stay light, so they were built by script instead.

For several players from one body, change the colours in the game's material instead of making a new mesh (not tried here). This game does draw its cloth weaves as neutral grey, so that they can lie over any colour.

Script: [tools/mech.mjs](tools/mech.mjs), with [tools/blender/armor.py](tools/blender/armor.py).

### 6.4 Levels, props and hard parts, by script

Anything with exact sizes, flat faces and repeated parts is cleaner built by code than generated: walls, floors, rails, crates, machines, a hoop, armour plates. fal's part is the concept the script follows and the textures on its faces.

- **A small kit of shapes.** About a dozen builders: a box with bevelled edges, a cylinder, a tube swept along a path, a turned profile, a prism from an outline with holes, a ball, a ring, a flat card, a row of bolts.
- **UVs in real units**, so that a repeating surface has the same grain on every object. UVs are the coordinates that say which part of a picture lands on which face.
- **Gameplay measurements as named constants.** The script that builds the level also writes a JSON file beside the mesh with the measurements, the collision shapes and the walkable area. What you see and what you bump into cannot drift apart.
- **Printed detail as flat cards** that take their rectangles from the atlas files (6.6).
- **Anything that moves is its own named object**, so that the game can find it.
- **Check views rendered by the script itself.** The scripts for the props, the rig and the armour render theirs. The level is checked in the game.

**Building, in numbers** ([tools/blender/kit.py](tools/blender/kit.py), [tools/blender/stationprops.py](tools/blender/stationprops.py)).

- **Run** Blender without its window: its program with the options -b, --factory-startup and --python, then the script, then two hyphens and the script's own arguments. Work in metres.
- **A box** is a cube scaled to its size, with every edge bevelled by 12 mm, or by 45% of its thinnest side if that is less. Shading is smooth, edges sharper than about 45 degrees stay hard, and normals are weighted by face area, so that a flat face stays flat beside its bevel.
- **A tube** is a ring of points swept along a path, with a radius at each point of the path: 20 points round for a pole, 6 to 10 for a bolt or a thin rod. A turned shape is a tube along a straight line.
- **UVs.** Each face is projected along the axis it faces most, at one unit to the metre. Round a tube they run the circumference in metres, and along it the length. A material's grain is then the same size on every object, and the game decides how many metres one repeat of a texture covers.
- **Few materials.** A prop is a function that adds faces to one list for each material. Everything that stands on the floor is merged, across the level, into one mesh for each material, about a dozen in all. Colour is painted on the corners of the faces, so a new colour needs no new material. In the file a material is only a name. The game gives each name its textures (6.5) when it loads the level.
- **Shade baked in.** From each point the script casts 14 rays over the half-sphere above the surface, each 0.55 metres long, and stores how open the point is as the fourth value of its colour. The game's materials read it to darken corners.
- **Collision from the same script.** Beside the visible parts it records solids: a box by two corners, a bar by its two ends and a radius. Each is tagged with what it is made of, which sets how the ball bounces off it and what sound the hit makes. For walking it records round posts and rectangular blocks.
- **Out.** A GLB with modifiers applied and Y up, holding UVs, normals and corner colours, with no cameras or lights. Beside it, the JSON of measurements and solids.
- **Check.** Each prop is rendered alone from two opposite sides, and the script prints its size in metres and its number of triangles.

Scripts: [tools/blender/kit.py](tools/blender/kit.py), [tools/blender/levels/station.py](tools/blender/levels/station.py), [tools/blender/stationprops.py](tools/blender/stationprops.py), [tools/blender/armor.py](tools/blender/armor.py).

### 6.5 Surfaces that repeat

You get a material: colour, a normal map, and roughness, metalness and occlusion. There are two routes.

**An irregular material**, such as worn steel, cloth or stone.

1. **Draw the colour.** Text to image (GPT Image 2.6 here), square, with a fixed opening and one or two sentences for each surface.
2. **Draw the height.** Send the colour picture back through the edit endpoint and ask for its height map: a grey picture in which white is raised and black is sunk.
3. **Finish in code.** Make both pictures repeat, flatten broad patches of colour, work out the normal map from the height, and pack occlusion, roughness and metalness into one picture.
4. **Tune four numbers for each surface** in the script: how deep the relief, how rough, how much the roughness varies, how metallic.

The opening:

> Seamless tileable texture, perfectly flat-on top-down orthographic photograph, flat even shadowless lighting, uniform coverage edge to edge, no objects, no perspective, no vignette, no text, no letters, no markings: [the material seen close, in one or two sentences].

The height prompt, the same for every surface:

> Turn this texture into its height map: a greyscale displacement map with exactly the same layout and the same features in the same places. White is raised, black is recessed: joints, seams, cracks, pits and gaps are dark; raised plates, stones, rivets and ridges are light. No lighting, no shadows, no colour, smooth clean gradients.

A model treats the word seamless as a request. The code pass is what makes it true. Light drawn into the colour would fight the game's own lights, which is why the opening asks for none.

**The code pass, in numbers** ([tools/surfaces.mjs](tools/surfaces.mjs)).

- **Size.** Everything is resized to 1024 pixels square and handled as numbers from 0 to 1, as read from the file, with no gamma conversion.
- **Two terms.** A smooth step turns a fraction t between 0 and 1 into t squared times (3 minus 2t). A blur, wherever this pass uses one, is the average of the pixels within the given radius, run twice across and twice down, wrapping round at the edges.
- **Repeat.** Mix each pixel with the pixel half a tile away. The pixel's own share depends on its distance from the nearer edge: 0 at the edge, rising by a smooth step to 1 at 22% of the width in, and 1 across the middle. The other pixel gets the rest. Before mixing, subtract the picture's mean colour from both, one mean for each channel. After mixing, divide by the length of the two shares (square each share, add the two, take the square root), then add the mean back. Without the division, the blended band comes out flatter than the middle. Do this across, then down.
- **Flatten.** This step is for the colour only. Average it in a grid of 8 by 8 cells, and interpolate between the cell centres with a smooth step, wrapping round at the edges. That gives a copy holding only the broad patches. Subtract 75% of that copy's difference from the overall mean, so that no blotch is left to repeat, and keep the result between 0 and 1.
- **Height.** Take its own broad slope away (a grid of 4 by 4), centre it on mid-grey, and add 35% of the colour's fine detail, so that the relief lines up with what is painted. The fine detail is the colour's brightness (0.2126 of red, 0.7152 of green and 0.0722 of blue) minus a blur of that brightness at radius 3.
- **Normal.** Blur the height at radius 1. Count x to the right and y down the picture. The slope across is the height at x plus 1 minus the height at x minus 1, times the relief setting, times 4. The slope down is the same along y. Red holds minus the slope across, green holds the slope down, and blue holds 1. Scale the three to length 1 and store each as half of itself plus a half. That is the convention three.js expects, with green up. Flip the green channel for an engine that expects the other.
- **The packed picture.** Red is occlusion: 1 less 2.6 times how far the height lies below its surroundings, where the surroundings are the height blurred at radius 9. Green is roughness: the roughness setting, less 4 times the variation setting times how far the height stands above its surroundings, so raised and worn parts shine more. Blue is the metal setting, one value all over. Occlusion is kept between 0 and 1, and roughness between 0.04 and 1. This order is the one glTF and three.js read.
- **Settings this game used**, as relief, roughness, variation, metal. Worn steel plate: 0.9, 0.46, 0.3, 0.8. Red vinyl padding: 1.2, 0.52, 0.16, 0. Steel tread plate: 2.2, 0.45, 0.3, 0.85. Towelling: 2.0, 0.95, 0.04, 0. Across its eleven surfaces, relief ran from 0.5 to 2.4, roughness from 0.38 to 0.95, variation from 0.04 to 0.3 and metal from 0 to 0.9. Start in the middle and tune by looking at the surface in the game.
- **Out.** Three WebP pictures: colour, normal, and the packed one.

**A regular pattern with large units**, such as tiles or panels, a few to the picture. A cross-fade would smear it. Ask for exact counts, with the joints on the outer edges, then only resize.

> A seamless repeating texture swatch, photographed perfectly flat-on, orthographic, no perspective, flat even shadowless lighting, uniform coverage edge to edge, no objects, no vignette, no frame, no text, no letters, no numbers, no logos: [the material]. A regular grid of [rectangular panels], four across and four down, all the same size, separated by straight narrow [seams]; the seams also run exactly along all four outer edges of the picture, so the picture repeats without a join.

This game made two tiles that way with Nano Banana 3 at 1:1, one of four panels across and one of eight cells across ([tools/outside.mjs](tools/outside.mjs)). A fine regular texture is another matter: this game's tread plate, about thirty small lozenges across, went through the cross-fade route above. A simple pattern, such as a chequered floor, is easier drawn by code.

**Wear masks.** Four greyscale pictures. Three are white marks on pure black: chipped paint, scratches, and streaks running down. The fourth, grime, is a soft cloud of greys. Each is made to repeat, its contrast is stretched, and the four are packed into the four channels of one texture. The game's materials lay them over any surface, so a few clean textures serve a whole level without looking new.

**A tile for the interface.** One fine metal grain, turned grey, cut from the middle, shrunk to 256 pixels and centred on mid-grey, so that the game can tint it any colour ([tools/uiart.mjs](tools/uiart.mjs), [tools/uiart.py](tools/uiart.py)).

### 6.6 Sheets: signs, decals, leaves, icons, sprites

You get many small pictures with clean edges, packed in one atlas: one large picture that holds many small ones, with a file saying where each one lies. In a 2D game this is the main pipeline. Items, tiles, characters and interface art all come from it.

1. **One prompt for each sheet.** Give the number of items and the grid, a shared style paragraph, and a numbered line for each item, row by row. A square 2K sheet holds up to sixteen items, four by four. Use fewer when the items are large or carry lettering. This game's sheets held 16, 12, 9, 7 and 4.
2. **One flat key colour behind everything.** This game used magenta, #FF00FF. A sheet whose items were red and purple used cyan, #00FFFF, and the last sentence of its style paragraph changed to match: no cyan, turquoise, teal or blue inside the items.
3. **Cut by code.** The free cutter finds each item wherever it lies, and writes a contact sheet: one picture that shows every cut-out with its name and size. The grid cutter cuts fixed cells that are named by position.
4. **Name the keepers in a manifest**: for each cut-out, the name the game uses and a scale of 1 or less, measured against its size as drawn. Leave the rejects out.
5. **Pack by code** into one atlas, and write each item's rectangle to a JSON file.

The prompt:

> A sheet of sixteen separate [small printed signs and plates for industrial equipment], laid out in a neat grid of four columns and four rows. [The style paragraph.]
>
> Row 1, left to right: 1. [One item: its shape, its colours, its pictogram, and its exact words in quotation marks.] 2. [The next item, and so on, row by row.]

The style paragraph:

> Every item is drawn perfectly flat and front-on, as flat printed artwork ready to be cut out: orthographic, no perspective, no tilt, no shadow, no drop shadow, no glare, no reflections, no wall or surface behind it, not a photograph of a room and not a mock-up. Every item has crisp clean outer edges and sits whole inside the picture; the items do not touch or overlap one another and there are wide, even gaps of plain background between them. The background is one perfectly flat, uniform, pure magenta (#FF00FF) with nothing else on it: no grid lines, no labels, no numbers, no captions. [The design language: period, lettering, inks, wear.] All lettering is sharp and spelled exactly as written here, with no other words added. There is no magenta, pink or purple anywhere inside the items themselves.

- Give lettering in quotation marks, and shapes as proportions, such as four times as wide as it is tall.
- The cutter prints how many items it found. If that is not the number you asked for, look at the contact sheet before going on.

**The free cutter, in numbers** ([tools/baydecals.py](tools/baydecals.py), [tools/plants.py](tools/plants.py)).

- **Key.** With channels from 0 to 255, take the smaller of red and blue and subtract green. For cyan, take the smaller of green and blue and subtract red. Call the result m. A pixel is fully opaque where m is 45 or less and fully clear where m is 120 or more, with a smooth step between. Then take the tint out: subtract m, where it is above 0, from the two key channels. The sign cutter does that only in pixels that are partly clear, the leaf cutter everywhere.
- **Find the items.** Take the pixels that are more than half opaque. Grow that mask by 0.4% of the sheet's width (0.6% for wispy things such as leaves), so that a loose thin part joins its item, and label the connected regions. Drop any region whose area is under about a thousandth of the sheet's.
- **Order.** Sort by vertical centre. An item joins the current row while its centre lies above the bottom of that row's first item. The sign cutter, whose rows sit close, puts that line 35% of the first item's height above its bottom. Within a row, go left to right. Number the items in that order.
- **Each item.** Keep 4 pixels of margin. Give every pixel that is 60% opaque or less the colour of the nearest pixel that is more. This spreading is what stops a fringe of the key colour showing when the game filters the texture. The leaf cutter is stricter: it repaints every pixel that is 92% opaque or less, with colour taken from 4 pixels inside the solid part.
- **Pack.** First resize each item by its scale: multiply colour by opacity, resize, divide back, and spread the edge colour again. Then sort the items tallest first and fill rows from left to right in a square of 2048 pixels, with gaps of 6 pixels (8 between leaves), each new row starting below the tallest item of the row above. Resizing uses a Lanczos filter. Stop with an error if they do not fit. Spread the edge colour over the whole atlas once more. Save it as WebP at quality 92, with the opacity at full quality and with the setting that keeps colour under clear pixels (exact, in Pillow's WebP writer).
- **The rectangle** for each item is its left, top, right and bottom as fractions from 0 to 1, measured from the top-left corner and pulled in by 1.5 pixels, with its width and height in pixels.

**The grid cutter** ([tools/outside.py](tools/outside.py)). In the prompt, say that every item sits whole inside its cell. Take the key out as the free cutter does. Split the sheet evenly into its rows and columns. A table in the script, one list of names for each row, names each cell. In each cell, find the regions that are more than half opaque, drop any smaller than 0.4% of the largest, and crop to the box round the rest. To pack, start at the scale at which the items would cover 62% of the atlas, and shrink by 5% at a time until they all fit. A name never shifts when one item fails. Use it for frames, parts or states of one thing, and trim all of those by one common box, as the four views are in 6.2, so that nothing jumps between them. That use was not tried here.

**One picture on a key colour**, such as a logo ([tools/logo.py](tools/logo.py)). Measure the key colour from the picture's border, and refuse the picture if the border is not the key. Clear only what connects to the border, so that a key-like colour inside the art survives. Drop specks, and repaint the edge band from the nearest sure pixel.

In this game a Blender script reads the rectangles and puts them on flat cards in the level, so the game itself loads only the atlas. In a 2D game, the game reads the same JSON.

Scripts: [tools/baydecals.mjs](tools/baydecals.mjs) with [tools/baydecals.py](tools/baydecals.py), [tools/plants.mjs](tools/plants.mjs) with [tools/plants.py](tools/plants.py), [tools/outside.mjs](tools/outside.mjs) with [tools/outside.py](tools/outside.py).

### 6.7 A logo and an icon

1. **Draw several directions from one template**, at 16:9. The template fixes the name, the palette and the rules. Each direction is one paragraph of idea. This game drew five.
2. **Compare them on a contact sheet**: on dark, on light, over a screenshot of the game, and small.
3. **Refine the chosen one** by sending it back: redraw this same logo as final title art, keep its layout, letterforms and colours, make every edge crisp.
4. **Draw the icon from the logo**, attached as the reference, at 1:1. Ask also for a flat version with solid fills, for the smallest sizes.
5. **Cut and export by code**: the logo at 2000 pixels wide and at half that, the icon at 512, favicons at 32 and 192 from the flat version, a touch icon at 180 on a solid colour, and a card for link previews at 1200 by 630.

The template:

> Design the title logo of a video game called "[NAME]": [the game in one sentence, and its style]. The logo must look like the finished title art of a shipped game: custom, confident letterforms with real character, professionally designed.
>
> The logo's text is exactly "[NAME]", spelled [letter by letter], in capital letters, and nothing else: no other words, no tagline, no subtitle, no numbers, no signature, no watermark.
>
> [Direction: one paragraph of idea.]
>
> Colours only from this palette: [the palette]. A thick, even, [dark] outline runs round the whole logo so that its outer silhouette is one clean, compact shape that reads on any background. Inside that outline the finish can be rich ([the finish]), but nothing at all extends beyond the outline: no outer glow, no drop shadow on the background, no sparkles or stars floating loose, no lens flare.
>
> [Do not draw: whatever this logo must leave out.] It must not resemble the logo of any real sports league, team, brand or existing game.
>
> The background is one perfectly flat pure magenta (#FF00FF) filling the whole picture from edge to edge: no gradient, no vignette, no texture, no shadow, no frame. The logo sits in the middle, whole, with a generous empty margin of magenta on every side, and there is no magenta, pink or purple anywhere in the logo itself.

The outline is what makes the logo cut cleanly. For the icon, add: it must read clearly when shrunk to 32 pixels, as one bold, simple shape with no fine detail.

Scripts: [tools/logo.mjs](tools/logo.mjs), [tools/logo.py](tools/logo.py).

### 6.8 Sound effects

1. **Write a manifest**, with one entry for each sound: its intent (what it is, where it plays, how often, what it must not be), a length, and several prompts in different words. This game wrote two to nine prompts for a sound.
2. **Draw every candidate.** Keep the raw files and an index of which prompt made which.
3. **Listen blind.** Copy the candidates under random names. Give a model that can hear audio the intents and the files, and ask it for a score out of ten for each file against its intent, what is wrong with it, and the best of each group. Save its report.
4. **Choose and cut.** Write the chosen candidates into the manifest. Code trims the silence, cuts a clip of many hits into separate takes (a take is one playable version of a sound), fades the ends, and brings every take to a set loudness.
5. **Pack.** All takes of one sound go into one file, with their positions in JSON.
6. **Check the mix.** Render short scenes, such as a dribble or a drive to the basket, with music and effects together, and listen to those too. Set a gain for each sound in the manifest.

A manifest entry, as this game writes it ([tools/audio.json](tools/audio.json)), holds these fields. Before drawing: intent; dur, the length to ask for in seconds; influence, sent as prompt_influence; prompts, a list; loop, true for a sound that sustains. After listening: use, the chosen candidates; slice, the settings for cutting a clip of many hits; drop, the numbers of the takes to leave out; rms, the loudness target in dB; maxS, the longest a take may be in seconds; lp, a low-pass filter in Hz; gain, the sound's level in the mix in dB.

An intent and one of its prompts, from this game:

> Intent: A basketball bouncing on a steel deck painted as a court. Wanted: separate single bounces, soft to hard. A rubbery thump with a firm slightly metallic tok on the front and a short hollow decay; no long ring. Plays on every dribble, so it must not tire the ear.
>
> Prompt: a single basketball dribbled slowly on a hard steel floor in a large empty hangar, eight separate bounces with a clear pause between each, close mic, no voices

What works in the prompts:

- Name the source, the surface, the room and the microphone.
- Ask for separated repeats. One request then gives many takes.
- Say what must be absent: no voices, no crowd, no reverb, no ringing.
- Ask for a little more time than you need, and trim in code.
- For anything that plays constantly, say so in the intent.
- A prompt is drawn once for each time it appears in the list. Repeat a line to get another take of the same words.

The brief for the listener:

> You are a demanding game sound designer reviewing sound-effect candidates for [the game and its setting]. Judge by LISTENING ONLY: open each audio file so that you hear it. Do not run commands, and do not create, change or delete any files. File names are random and mean nothing; [number] files in all.
>
> For EVERY file give: a score 1-10 against the group's intent; what is wrong (clicks or pops, abrupt or overlong tails, muddiness, harshness, hiss, a cheap stock-library feel, wrong material, too long, unwanted extra sounds such as voices, crowd or music); what is good. Then name the best file of the group and why. Be strict: 8 or more means ready to ship in a polished game. Answer in plain text, one section per group, files in the order listed.
>
> Group 1 "[the sound's name]". Intent: [its intent]. Files: [the random names].

- **Check that it is listening.** Add a spoiled copy to one group and see that it scores lowest. This game muffles the first candidate and adds three clicks. When the cut takes are reviewed, add a duplicate and see that the pair get the same score.
- **Who listens.** This game's listener was Gemini 4 Neon, run from a command-line agent inside the review folder with read-only tools. The script warns if the listener did anything other than read files. Any model that accepts audio files can do the job.
- **If you cannot hear** and no such model is at hand, ask your user to listen. Do not choose by file name or by the shape of the waveform.

**Cutting, in numbers** ([tools/audio.mjs](tools/audio.mjs)).

- **Decode** to one channel at 44.1 kHz and take out any constant offset. Below, level means the root mean square of the samples, and every dB figure is measured against full scale.
- **A single sound.** Cut the start and the end back to the first and last samples within 45 dB of the peak, keeping 2 ms before the start. Fade in over 1.5 ms, and out over the last 30%.
- **Many hits in one clip.** Measure the level of each 2 ms of audio in turn (88 samples). Each is one step. A hit starts at a step whose level is within 30 dB of the clip's loudest step and at least 10 dB above the quietest step of the 30 ms before it, and that comes at least 100 ms after the last start. A take runs from 4 ms before its start to the last step within 40 dB of its own loudest, and no further than 300 ms, or 6 ms before the next hit. Takes shorter than 60 ms are dropped. Each take fades in over 1 ms and out over its last 30%. Each sound can set its own values: the bounce waits 250 ms between starts.
- **Loudness.** Scale each take so that the level of its loudest 50 ms sits at the target. If that would put a sample above -1 dB, use the smaller gain that puts the peak at -1 dB. Nothing is compressed or limited. The default target is -18 dB. This game's targets run from -26 for a menu tick to -11 for its biggest hit.
- **A sound that sustains**, such as fire. Ask for it with loop true. Cut off its last 0.6 seconds and blend them into its first 0.6: the start fades in along a quarter of a sine wave while the cut end fades out along a quarter of a cosine. The loop comes out 0.6 seconds shorter, and it is packed with no silence before or after. The game starts it at a random point and fades it in and out.
- **Pack.** One AAC file for each sound, in one channel at 44.1 kHz and 48 kbit/s: 0.05 seconds of silence, then the takes, each followed by 0.15 seconds of silence. The JSON gives, for each sound, the file, each take's start and length in seconds, and a mark: the time of the first sample at 0.003 of full scale or more, measured in the packed audio before it is encoded.
- **Why the mark.** Encoding shifts the audio by a few milliseconds. After decoding, the game finds the first sample at 0.003 or more again. Its distance from the mark is the shift, and every position moves by it. The tool and the game must share that threshold.

**Playing, in numbers** ([src/core/sound.ts](src/core/sound.ts)).

- A take is picked at random, never the same one twice running. Its pitch moves by up to 0.4 of a semitone either way and its level by up to 1 dB.
- One strength value from the gameplay sets both loudness and a low-pass filter, so that a soft hit is also a duller one.
- Each sound has a shortest gap between plays, 45 ms unless it says otherwise.
- Once a sound has played more than six times in two seconds, each further play is turned down, by up to 4 dB.

Short musical cues, such as a basket scored or a game won, were also made with the sound-effects model. For creature noises such as groans and growls, use it too; they are not speech (not tried here).

Scripts: [tools/audio.mjs](tools/audio.mjs), [tools/audio.json](tools/audio.json), [tools/audio-mix.json](tools/audio-mix.json), [tools/lib/wav.mjs](tools/lib/wav.mjs).

### 6.9 Music

1. **Write the intent**: tempo, instruments, mood, and what to avoid. Music plays for a long time under everything else, so ask for nothing that demands attention.
2. **Prompt** with the genre and tempo, the instruments, and the absences. Set force_instrumental, and ask for about two minutes.
3. **Make the loop in code.** Find the tempo and the beat, start on a beat, end a whole number of bars later (a bar is four beats), cross-fade the end into the start, and set the level.
4. **Listen to the join.** Write a short file of the last 8 seconds followed by the first 8, and play it.
5. **In the game**, keep the music well under the effects, and lower it further under the big moments.

> Instrumental [genre] groove at [tempo] BPM for [where it plays]. [The instruments, each with an adjective or two.] No vocals, no lead melody, no solos, steady and unobtrusive the whole way through, no intro build, no ending fade.

**The loop, in numbers** ([tools/audio.mjs](tools/audio.mjs)).

- **Onsets.** Measure the level of each 10 ms of audio in turn. An onset is a rise in the logarithm of that level from one step to the next; a fall counts as zero.
- **Tempo.** Try every tempo from 70 to 130 beats a minute, in steps of 0.05. Score each one by adding up, over the whole piece, the onset at each step times the onset one beat later, plus half the onset two beats later, plus half the onset four beats later. Keep the tempo with the highest score.
- **Beat.** Try every offset from 0 to one beat, in steps of 5 ms, and keep the one at which beats spaced at that tempo collect the most onset. Count a bar line at that first beat and at every fourth beat after it. The tool does not find where the music's own bars begin, and it does not need to: a loop that is a whole number of bars long joins either way.
- **Loop.** Start on the first bar line at or after 8 seconds. End as many whole bars later as fit with 6 seconds left before the end of the piece. Then try moving the end by up to 30 ms either way. For each place, multiply the two seconds before it, sample by sample, with the two seconds before the start, and add the products up. Keep the place with the largest sum.
- **Join.** Over the loop's last two beats, fade in a straight line from the loop into the two beats that came just before the loop's start. The end then runs on into the start.
- **Level.** Scale the loop so that its loudest second sits at -16 dB, or lower if a peak would pass -1 dB. Keep both channels. The file is AAC at 128 kbit/s.
- **In the game**, the file plays through a gain of its own, on top of the level above. The manifest sets that gain to -17 dB and the music slider scales it, to about -15 dB at the slider's default. It drops a further 4 to 10 dB for half a second to two seconds under a basket, a dunk or a win.

This tool handles one piece, in four beats to the bar, between 70 and 130 beats a minute. A second, faster piece is a second request with its own loop (not tried here).

Script: the music steps in [tools/audio.mjs](tools/audio.mjs).

### 6.10 What this game did not need

Apart from the one marked, none of the following was tried here. The same method carries over, but send one test request and look at the result before you build on any of it.

- **Characters in 2D.** Prefer a sheet of parts to drawn frames. A layout to start from: a grid of four columns and three rows on a key colour, holding the head, body, upper arm, forearm, hand, thigh, shin and foot, with the last four cells for a hat, a tool and other things worn or held. Each part is drawn whole and straight, with rounded ends that will overlap its neighbour. One arm and one leg serve both sides, and a side view is mirrored for the other direction. For the prompt, start from the sheet prompt in 6.6: say that every part sits whole inside its cell, and put your view sentence in place of flat and front-on. Draw one sheet for each facing the game shows (front, back and one side, for a game seen from above), each in one request with the concept attached, and attach the first finished sheet to every later request. Cut with the grid cutter.
- **Characters in 2D, in the game.** Beside each rectangle write a pivot by hand, as a fraction of the part's box: the point that sits on its parent's joint. Code poses the parts, draws them in a fixed order from back to front for each facing, and swaps cells for the face. Where characters share one design, draw the parts whose colour changes in neutral grey and let the game multiply them by each player's colour. A different design is a sheet of its own. For drawn frames instead, ask for an exact grid with one frame centred in each cell, at one scale and on one baseline, and trim every cell by one common box.
- **Art seen at an angle.** The flat, front-on style paragraph is wrong for things that stand on a floor seen from above. Write one view sentence and use it on every such sheet, for example: seen from above and in front at about 60 degrees, lit from the upper left, no cast shadow. Keep flat and front-on for icons, decals and interface art, and draw contact shadows in code.
- **Size and position in 2D.** Fix the number of pixels to a floor tile first. Give each item its size in tiles in the manifest, pack to that size, and never enlarge. Beside each rectangle write an anchor point, the bottom centre unless the manifest says otherwise, and for fixtures a footprint in tiles. Keep the level as one grid in JSON that drawing and collision both read.
- **Tiles that join.** Check every tile as a repeat of three by three. Draw wall and counter runs as middle, end and corner pieces on one sheet.
- **Soft effects.** Steam, smoke, glows and glass cannot be cut on a key colour. Draw them in code from a few soft white shapes, or draw them white on pure black and use brightness as opacity, as the wear masks do.
- **Interface.** Draw frames, bars, timers and all words in code, so that they stay sharp and can be translated. Generate only a tile (6.5) and one sheet of icons, each a single bold flat shape.
- **Props as meshes.** Tried here for props and for armour, and replaced by scripts both times (Part 5), so nothing shipped this way. Image to 3D from one clean picture: the whole object, centred, on plain white, in soft even light, with nothing transparent. Set texture true and cap the triangles with face_limit. It suits organic, one-off shapes best.
- **Moving sprites and cut scenes.** Search image-to-video. Code takes the frames, cuts the background and packs a sheet.
- **Voices.** Search text-to-speech. Keep the lines in a manifest, one file for each line, trimmed and levelled like the effects.
- **Backgrounds and skies.** Text to image at a wide aspect ratio. For layers that scroll at different speeds, draw each layer on its own.
- **Cutting out and enlarging.** Search for remove background and for upscale, or try the transparent background option in Part 5.

## 7. Review

- **Look from fixed viewpoints.** In development builds only, this game takes switches in the address that start it in a chosen state or play one cut scene. A helper on the page then steps the game by a fixed time, holds the camera at a chosen place, lays the frames of a motion side by side, and posts the picture to a route on the development server, which saves it ([src/dev/hoops.ts](src/dev/hoops.ts), [vite.config.ts](vite.config.ts)). Capture the same view before and after every change.
- **Compare with the concept** from the same camera, side by side.
- **Put every batch of candidates on one contact sheet**, with names on it.
- **Keep a before and after pair** for each fix.
- **Let scripts render their own checks**: the rig script renders bent poses, the logo script renders small sizes.
- **Listen blind**, and listen to the mix, not only to single files.
- **Zoom in.** Edges, seams and lettering fail at full size, not in a thumbnail.
- **Leave rejects out of the manifest**, not out of the folder. You may want them back.
- **Show your user the contact sheet** at each real choice of design.

## 8. What goes wrong

| What you see | Why | What to do |
| :-- | :-- | :-- |
| Arms fused to the body in a mesh | The arms in the sheet were too close | A wide A-pose with clear gaps |
| A face that cannot change | It was drawn into the body's texture | Ask for a blank face and draw the face apart |
| Four views at different sizes | Each was cut to its own box | Ask for one scale and one baseline, and cut all four to one common square |
| A mesh too heavy to load | Generated detail | Cut the triangles and shrink the textures by script, or cap them in the request |
| A join or a repeating blotch on a wall | The picture did not truly repeat, or held one large feature | Cross-fade in code, flatten broad colour, ask for uniform coverage |
| A soft, flat band where a tile joins | A plain cross-fade loses contrast | Mix about the mean and rescale, as in 6.5 |
| A regular pattern smeared at the edges | It was cross-faded | Ask for exact counts with the joints on the outer edges, and only resize |
| Shadows that fight the game's lights | Light was drawn into the texture | Ask for flat, even, shadowless light |
| A coloured fringe round a cut-out | The key colour's tint in the edges | Take the tint out, spread the edge colour after every resize, and save with colour kept under clear pixels |
| Holes in a cut-out | The item contained the key colour | Choose a key colour the items lack, and say so in the prompt |
| Two items cut as one, or one as two | They touched, or a thin part stood alone | Ask for wide gaps, tune how far the mask is grown, check the count |
| A name on the wrong item | One item failed, so the numbers shifted | Use the grid cutter |
| Frames of one thing that jump | Each was cropped to its own box | One grid, one common box |
| Misspelt words on a sign | Long or unquoted text | Quote the exact text, keep it short, leave the reject out |
| The style drifts between pictures | Nothing was attached | Attach the picture to match and say what to keep |
| A sound with a slow start or a long tail | It is raw output | Trim, fade, and cut into takes |
| A sound that starts late or runs into the next take | The encoder shifted the audio | Store a mark and correct every position after decoding |
| A sound that grates the tenth time | One take, played often | Several takes, a random pick, a small change of pitch, a lower level when it repeats fast |
| A click where the music loops | The cut was off the beat | Start on a beat, end whole bars later, cross-fade, listen to the join |
| The same request paid for twice | Nothing checked first | Skip files that exist, and keep the request log |
| A paid result lost after a crash | Its addresses were not written down | Log the status and response addresses when the submit answers |
| A result that has gone | It was collected too late | Collect and download in the same run |
| A 422 answer | A wrong field name or value | Read the model's page for agents; the error names the field |

## 9. Before you ship

- Nothing generated shows or names a real person, a real brand, team or league, or another game's characters. Say so in the prompts and check the results.
- No prompt names another game, a film, a brand or an artist, even as a style.
- The game holds no key.
- The raw results, the request log and the key are not in the repository.
- What ships is in the formats your engine reads. Here that is WebP pictures, AAC audio and GLB meshes. The level's mesh is this game's largest file and is not compressed. Compress yours if size matters; the script behind this game's making-of screen does it with meshopt ([tools/show.mjs](tools/show.mjs)).
- Each model's licence allows your use.
- The models are credited.
- Every asset has been seen or heard in the game itself.

## 10. Where to look in this repository

| For | Read |
| :-- | :-- |
| The whole fal client: queue, upload, download, request log | [tools/lib/fal.mjs](tools/lib/fal.mjs) |
| A place from a screenshot | [tools/concept.mjs](tools/concept.mjs) |
| Characters | [tools/cast.mjs](tools/cast.mjs), [tools/mech.mjs](tools/mech.mjs), [tools/blender/rig-chibi.py](tools/blender/rig-chibi.py), [tools/blender/armor.py](tools/blender/armor.py) |
| The face drawn on the head | [src/play/figure.ts](src/play/figure.ts), [src/play/baller.ts](src/play/baller.ts) |
| Movement | [src/play/figure.ts](src/play/figure.ts), [src/play/clips.ts](src/play/clips.ts), [tools/mocap.mjs](tools/mocap.mjs), [tools/blender/clip.py](tools/blender/clip.py) |
| Surfaces and tiles | [tools/surfaces.mjs](tools/surfaces.mjs), [tools/outside.mjs](tools/outside.mjs), [tools/uiart.mjs](tools/uiart.mjs), [tools/uiart.py](tools/uiart.py) |
| Sheets and atlases | [tools/baydecals.mjs](tools/baydecals.mjs), [tools/baydecals.py](tools/baydecals.py), [tools/baydecals.json](tools/baydecals.json), [tools/plants.mjs](tools/plants.mjs), [tools/plants.py](tools/plants.py), [tools/plants.json](tools/plants.json), [tools/outside.py](tools/outside.py) |
| The rectangles the packers wrote | [tools/blender/decals.json](tools/blender/decals.json), [tools/blender/plants.json](tools/blender/plants.json), [tools/blender/outside-marks.json](tools/blender/outside-marks.json) |
| The logo | [tools/logo.mjs](tools/logo.mjs), [tools/logo.py](tools/logo.py) |
| Making sound and music | [tools/audio.mjs](tools/audio.mjs), [tools/audio.json](tools/audio.json), [tools/audio-mix.json](tools/audio-mix.json), [tools/lib/wav.mjs](tools/lib/wav.mjs) |
| Playing sound in the game | [src/core/sound.ts](src/core/sound.ts) |
| The level and its props, by script | [tools/blender/kit.py](tools/blender/kit.py), [tools/blender/levels/station.py](tools/blender/levels/station.py), [tools/blender/stationprops.py](tools/blender/stationprops.py) |
| Fixed views and captures | [src/dev/hoops.ts](src/dev/hoops.ts), [vite.config.ts](vite.config.ts) |
| What the person asked for, prompt by prompt | [PROMPTS.md](PROMPTS.md) |
