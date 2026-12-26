# AMS2 Championship Manager

Runs a mini-championship on the Automobilista 2 dedicated server. The server cycles through your tracks and scores every race. After each race it broadcasts the top 10 results and the standings, congratulates the champion after the final round, and then resets the scores for a new championship.

There are two parts:

| Part | Location | Role |
|---|---|---|
| Lua addon | `championship_manager/addon/ams2_championship/`, installed by the manager into `lua/ams2_championship/` | Runs inside the dedicated server. Sets up each round, scores races, sends chat messages and saves the standings. |
| Manager app | `championship_manager/` | Local web page to pick tracks, session lengths and scoring. It starts and stops the server and shows the standings. |

## Installation

### Requirements

- Windows, with the **Automobilista 2 - Dedicated Server** installed. In Steam it is under *Library → Tools*. The default folder is `C:\Program Files (x86)\Steam\steamapps\common\Automobilista 2 - Dedicated Server`.
- [Node.js](https://nodejs.org) 18 or newer (the LTS version is fine). The manager uses only Node's built-in modules, so there is no `npm install` step.

### Steps

1. **Run the dedicated server once** on its own (`DedicatedServerCmd.exe`) and close it. That makes sure its folders are in place, including `lua/` with the standard addons (`sms_base`, `lib_rotate`) that this addon needs.
2. **Copy the manager**: put the `championship_manager` folder in the dedicated server folder, next to `DedicatedServerCmd.exe`. The manager finds the server through its parent folder, so it must sit there:

   ```
   Automobilista 2 - Dedicated Server\
   ├── DedicatedServerCmd.exe
   ├── server.cfg
   ├── lua\
   │   ├── ams2_championship\   ← the addon, installed by the manager
   │   ├── lib_rotate\
   │   └── sms_base\
   ├── lua_config\
   └── championship_manager\    ← this app (the addon ships in its addon\ folder)
   ```

   Either way works:

   - **Release zip**: download the latest `championship_manager-<version>.zip` and extract it into the dedicated server folder. It already contains the `championship_manager` folder.
   - **Git**: `git clone <repository URL> championship_manager` from inside the dedicated server folder.

   The folder name doesn't matter, only where it sits. The `Program Files` folder needs administrator rights to write to, so extract or clone as administrator, or install the dedicated server somewhere else through Steam.
3. **Start the manager**: double-click `championship_manager\start_manager.bat`. It checks that Node.js is installed, then opens http://127.0.0.1:8090 in your browser. To use another port, run `node server.js --port <port>` instead.

   At startup the manager installs the Lua addon: it copies `championship_manager\addon\ams2_championship\` into the server's `lua\ams2_championship\` folder. There is nothing to copy by hand.

   The first time, the manager starts from `manager_settings-example.json` (the default settings). Your own settings go to `manager_settings.json` when you click **Save**. That file is personal and ignored by git.
4. **Save once before starting the server.** The manager rewrites `server.cfg` so that the server loads the addon (it backs up a hand-written `server.cfg` first) and writes the addon configuration to `lua_config\`.

### Letting players in

Players outside your network can only join if they can reach the server's ports (the **Server** tab; the defaults are 8766, 27015 and 27016):

- Allow `DedicatedServerCmd.exe` through Windows Firewall. Windows usually asks the first time the server starts.
- On your router, forward those ports (TCP and UDP) to the PC running the server.

### Updating

Close the manager and stop the server, then get the new version: extract the new release zip over the `championship_manager` folder (replace the files when asked), or run `git pull`. Start the manager again. It updates the addon in `lua\ams2_championship\` by itself. Your settings (`manager_settings.json`) and the championship data (`lua_config\ams2_championship_data.json`) are kept.

### Making a release

There is no build step: the manager uses only Node's built-in modules, and the addon is plain Lua that the manager installs. A release is a zip of the files git tracks. Build it from a tag with `git archive`, not by zipping the folder, so personal files (`manager_settings.json`, `logs/`, `addon_backups/`, `.claude/`) can't get in:

```
git tag v1.0.0
git archive --format=zip --prefix=championship_manager/ -o championship_manager-v1.0.0.zip v1.0.0
```

`--prefix` puts everything in a `championship_manager/` folder, so users can extract the zip straight into the dedicated server folder. Before tagging, commit your changes; `git archive` packs the tagged commit only.

## Getting started

1. Install everything as described in [Installation](#installation).
2. Double-click `start_manager.bat`. Your browser opens http://127.0.0.1:8090.
3. Set things up across the tabs:
   - **Tracks**: choose the car class, several classes (see [Multiclass championships](#multiclass-championships)) or the vehicle. Then either click tracks to add them as rounds and drag to reorder, or set *Tracks* to *Random draw for every championship* (see [Random tracks](#random-tracks)).
   - **Format & rules**: practice, qualifying and race length. Races can be limited by laps or by time. Also grid size, AI, damage, pit stops (automatic or manual), penalties (*Full* turns on drive-through, pit exit line, track limit and full course yellow penalties; *None* turns them all off), track limit warnings before a penalty (0-5; the server docs say 0 turns track limit penalties off), pit speed limit (40-120 km/h, steps of 5, used at every track), race start after qualifying (2-minute wait, the default, or immediately), tire wear and fuel usage (off, standard or 2x-5x) and weather.

   **Weather**: practice, qualifying and the race each have their own weather. For each one, choose *Real weather*, or 1 to 4 *weather slots* (clear, clouds, rain, storm, fog, random...) that the session moves through in order. With 2 or more slots, *Weather progression* sets how fast: *Sync to race*, real time, or 2x-60x. *Use the race weather for every session* copies the race's weather to the other two.

   **AI drivers**: the grid size counts players and AI together. With *Fill empty grid slots with AI* on, the server gives AI only the slots above *Max human players*, so that number must be lower than the grid size (for example grid 20 with 16 human players). The manager refuses to start the server otherwise. With it off, the grid is limited to *Max human players*, because the server would give any slots above that number to AI. *AI difficulty* uses the game's own scale, 80-120 (default 100); the server documentation says 0-100, but the game uses the number as it is.

   A fresh install starts with Formula Ultimate Hybrid Gen3 (`F-Ultimate_Gen2`) at Interlagos, Imola and Silverstone.
   - **Scoring**: pick a preset or enter your own points, plus any bonuses.
   - **Server**: server name, password and ports.
4. Click **Save**, then **Start server**.

Keep the manager window open while the championship runs. Closing it stops a server you started from it. Standings are saved after every race, so a restart resumes at the right round.

## Multiclass championships

Set *Cars* to *Several vehicle classes (multiclass)* and pick 2 to 10 classes (10 is the server's limit), for example LMDh, GT3 and GT4. Players choose a car from any of them, and the AI fills the grid across the classes.

- **Every class is scored on its own.** Points go by position within the class: the first GT3 car home gets P1 points even if it finishes 8th overall. Pole (best qualifier of the class), fastest lap and laps led also count per class. The class leader on a lap is the first car of the class to complete it.
- **Standings, results and champions per class.** Race results, the standings broadcast and `!standings` show one block per class; `!round` names each class leader. After the final round, every class gets its own champion, title tag and rookie of the championship. They all go into the hall of fame with their class, and all of them are reigning champions until the next championship ends.
- **Order**: the first class in the list is the server's main class; the order does not change the scoring.
- **Track types**: the default types are those every class races on (GT3 with Stock USA: road circuits). If the classes have no type in common, for example karts and rallycross, tick the types yourself.
- Changing the classes starts a new championship, like changing the tracks or the scoring. A player who switches class mid-season starts again from 0 points in the new class.
- With many classes the chat broadcasts get long: *Race result lines to broadcast* applies per class, so lower it if needed.

## Random tracks

With *Tracks* set to *Random draw for every championship*, you set only the number of rounds. Each championship draws that many different tracks that suit the cars. When the final round is over (or the host skips it), the server draws new tracks for the next championship and tells the players. A new draw can reuse tracks from the last championship, but a track never appears twice in the same one.

- **Track pool**: tracks of the allowed types that have room for the grid size. Untick a track to leave it out of every draw.
- **Track types**: each car class has default track types, and you can tick others:

  | Cars | Default track types |
  |---|---|
  | Karts (125cc, Shifter, Rental, GX390) | Kart track |
  | Superkart | Kart track, road circuit |
  | RX, Kartcross, Formula Dirt | Rallycross, dirt track |
  | STT | Stadium (STT) |
  | Stock USA Gen1-3, Formula USA | Road circuit, oval |
  | Everything else, and *Any car* | Road circuit |

  In a multiclass championship the default is the types that suit every class.

- **Where track types come from**: the server only reports each track's name, grid size and default date. The type is guessed from the name: `*_RX` and Tykki Tarmac are rallycross, `*_DIRT` dirt, `*_STT` stadium, names with "oval" are ovals, kart circuits and Speedland are kart tracks, and everything else is a road circuit. Change any track under **Track types** at the bottom of the Tracks tab. The same types mark unsuitable tracks in the fixed list, and Save warns about them.
- **Current draw** shows the tracks of the running championship. *Draw new tracks now* starts a new championship with a new draw (server stopped).
- Changing the number of rounds, the pool (types, exclusions, track types, grid size) or the scoring starts a new championship with a new draw the next time the server starts.
- The draw is saved with the standings, so a restart keeps the same tracks and round.

## Locked settings

Nobody in the game can change the championship settings, not even the host. Settings can only be changed in this app.

- The server controls the game setup (`controlGameSetup : true` in server.cfg), so the game disables the host's lobby settings.
- On top of that, *Lock all settings in the lobby* on the **Server** tab (on by default) undoes any change to a setting the championship controls as soon as it happens. That covers the lobby and the next session, and players get a chat notice that the settings are locked.
- The server's web admin interface stays disabled.

The host is still the session admin (the server always gives that role to a player). Players can still pick their own car inside the allowed class (or classes, in a multiclass championship).

## No-chat rule (optional)

The dedicated server has no setting to turn chat off, so the addon enforces a rule instead. Turn on *Enforce a no-chat rule* on the **Server** tab.

- Every time a player joins, everyone gets a reminder of the rule.
- A player's first chat message gets a private warning. The next one gets them kicked, and everyone is told why.
- It applies to everyone, the host included. Warnings are remembered by Steam ID until the server restarts, so leaving and rejoining doesn't earn a new warning.
- With chat commands on, `!standings`, `!round`, `!champions` and `!help` are still allowed (the command alone, nothing after it).
- The server can't stop a message from being shown, so the first message is still seen by everyone.

## Host round skip (optional)

Turn on *Let the host skip the current round with !skip* on the **Server** tab.

- Only the host can use `!skip`, and only in the lobby. Anyone else gets a private "host only" reply.
- The round is not scored, the lobby switches to the next round's track, and everyone is told who skipped which round.
- The skipped round appears under **Completed rounds** marked *Skipped by the host*.
- Skipping the final round ends the championship with the current standings: the leader is crowned and a new championship starts.
- `!skip` never counts as chat for the no-chat rule.

## Host practice skip (optional)

Turn on *Let the host skip practice with !skippractice* on the **Server** tab.

- Only the host can use `!skippractice`, and only while practice is running. Anyone else gets a private "host only" reply.
- Practice ends and the server moves on to the next session: qualifying, or the race if qualifying is off. Everyone is told who skipped practice.
- It only skips practice, never qualifying or the race. It does nothing when practice is set to 0 minutes, because there is no practice session.
- `!skippractice` never counts as chat for the no-chat rule.

## Host change announcement

*Announce host changes to everyone in the session* on the **Server** tab (on by default).

Nobody can choose the host, not even the server: the game gives the role to another player when the host leaves. When that happens, everyone in the session sees "Host changed: Bob is now the host (was Alice)." and, if `!skip` or `!skippractice` are turned on, a line listing the host commands.

## What players see in chat

- When joining: the championship name, the next round and the current leader.
- After each race (in the lobby): first the chat is cleared, then the top 10 finishers with points earned and bonuses, then the whole championship ranking.
- After the final round: the chat is cleared, then the results, the whole final ranking, a congratulations message for the champion, and notice that a new championship starts.
- Commands: `!standings` (the whole ranking), `!round`, `!champions` (hall of fame) and `!help`.

The server can't delete chat messages, so "clearing" sends 20 short lines (a `.` each, quickly one after another) that push the old messages out of view. The number of lines and their text can be changed on the **Scoring** tab. If the game shows lines that contain only a space, use a single space for an empty-looking chat. Clearing can also be turned off there.

## Champion rewards

Turn these on or off on the **Scoring** tab under *Champion rewards*. All three are on by default.

- **Hall of fame**: every champion is recorded with their points, the date and that championship's rookie. Players see the 8 most recent champions with `!champions`, plus the drivers with the most titles once someone has won twice. The manager shows the full list on the **Standings** tab, and the reigning champion gets a *Champion* chip in the standings table. The hall of fame survives new championships and *Reset championship*. To start it over, stop the server and click *Clear hall of fame* on the **Standings** tab: every champion is removed (so nobody carries the [C] tag), while the current championship and the player careers used for rookies are kept. The data file is backed up first.
- **Title tag**: the reigning champion appears as "Name [C]" in race results, standings and the leader line, or "Name [3xC]" with 3 titles. A second or later title adds "That's title number N" to the final announcement. The tag only appears in the addon's chat messages; the game's own name tags can't be changed.
- **Champion join announcement**: when the reigning champion joins, everyone sees "The reigning ... champion Name has joined!". Former champions get a shorter message. `!round` also names the reigning champion.
- **Rookie of the championship**: after the final round, the best-placed player (not AI) racing their first championship is named and saved in the hall of fame. The addon counts championships per Steam ID. Rookies are only named in championships that started after this feature was installed; otherwise every regular would count as a rookie once. A player who only raced before that can still be named rookie one time.

Champions recorded before this version have no Steam ID, so they're matched by name.

## Scoring rules

- Position points go only to drivers classified as **Finished**, unless *Award position points to drivers who did not finish* is enabled. Disqualified drivers never score.
- Ties are broken by countback: most wins, then most 2nd places, and so on.
- If *Score AI drivers* is off, AI cars are ignored and humans are ranked among themselves. The best human finisher gets P1 points, and the best human qualifier gets the pole bonus.
- A race in which nobody finishes, for example because everyone left, does not count. That round is raced again.
- In a multiclass championship all of this applies within each class (see [Multiclass championships](#multiclass-championships)).
- Changing the tracks, the scoring or the classes of a multiclass championship starts a new championship the next time the server starts. Other changes (session lengths, rules, server name) keep the current standings.

### About the scoring presets

The dedicated server does not expose the game's own championship scoring list. The presets here reproduce the real-world series rules that AMS2's championships are based on, such as the F1 eras, IndyCar, NASCAR, MotoGP, BTCC, WEC and Super GT. If you want a system that isn't listed, choose **Custom** and type in the points.

## Championship report

On the **Standings** tab, *Export report* downloads a single .html file. Open it in any browser to share or print the championship. It needs no internet connection. It contains:

- the champion (or the leader), a podium and the full standings with wins, podiums, races and the gap to the leader;
- a season results grid: every driver's position in every round, coloured gold, silver and bronze, plus points, no points and DNF, with fastest laps marked in purple;
- every race result: positions, finishing status, best laps and points;
- the format and rules (cars, tracks, sessions, grid, damage, wear, penalties, weather, driver aids) and the scoring (points by position, bonuses, classification rules).

Multiclass championships get one podium, standings table and grid per class.

- **Export current championship**: the championship in progress, with the rounds still to race. Its settings are the ones the server is running with: saved changes appear after the next restart.
- **Export last finished championship**: when a championship ends, the addon resets the standings for the next one, so it now keeps a copy of the finished championship (standings, every race and the settings it used) until the next one ends. *Reset championship* and *Clear hall of fame* keep that copy too. Championships that ended before this version can't be exported this way.

The server password is never included.

## Files

| File | Written by | Notes |
|---|---|---|
| `server.cfg` | Manager | Regenerated on save and start. An existing hand-written file is backed up first. |
| `lua_config/ams2_championship_config.json` | Manager | Addon configuration. Can be edited by hand, but the manager overwrites it on save. |
| `lua_config/ams2_championship_data.json` | Addon | Standings, round index, history, last champion and the current random draw. |
| `championship_manager/addon/ams2_championship/` | Repository | The Lua addon. The manager installs it into `lua/ams2_championship/`. |
| `championship_manager/addon_backups/` | Manager | Earlier addon files, saved before the manager replaces them. Ignored by git. |
| `championship_manager/lib/report.js` | — | Builds the exported championship report (a self-contained HTML page). |
| `championship_manager/lib/track_tags.js` | — | Track type rules and the default track types of each car class. Used by the manager and the web page. |
| `championship_manager/manager_settings.json` | Manager | Your settings in the app. Created on the first save; ignored by git. |
| `championship_manager/manager_settings-example.json` | Repository | Default settings. Used as the starting point when `manager_settings.json` does not exist yet. |
| `championship_manager/logs/` | Manager | One log file per server run. |

`catalog.json` lists the tracks, classes and vehicles. It was exported from the server's HTTP API (`/api/list`) on 2026-12-21, after the server update of 2026-12-19 (adds Istanbul_GP, the F-Classic_Gen5 class and 8 cars; Fontana_SCC grid goes to 32). If a game update adds content, re-export it the same way.

That update also moved cars between the Formula Classic classes. The class names and ids stayed the same, but what they contain changed:

| Class | Before | Now |
|---|---|---|
| `F-Classic_Gen3` | McLaren Honda MP4/5B + Gen3 Models 1-4 | McLaren Honda MP4/5 + Gen3 Models 1-4 |
| `F-Classic_Gen4` | McLaren Honda MP4/6 + Gen4 Models 1-3 | McLaren Honda MP4/5B + Gen4 Models 1-4 |
| `F-Classic_Gen5` | (new) | McLaren Honda MP4/6 + Gen5 Models 1-3 |

If you ran a Formula Classic championship, check that the class still has the cars you want.

## Notes

- The manager binds to 127.0.0.1 only and rejects requests from other sites.
- Don't enable `sms_rotate` together with this addon. They would fight over the track selection.
- **The addon's source is `championship_manager/addon/ams2_championship/`.** At startup, and every time it writes the server files (on save and on start), the manager copies any file there that is missing or different into `lua/ams2_championship/`. A file it replaces is first saved to `championship_manager/addon_backups/<time>/`, so to change the addon, edit the copy in `addon/`. A running server keeps the addon it loaded until its next start.
- Steam can update or verify the dedicated server, so back up `championship_manager/` in case an update ever removes extra files. If `lua/ams2_championship/` goes missing, the manager installs it again at its next start.
