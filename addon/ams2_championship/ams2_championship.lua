--[[

Mini-championship addon.

Rotates through a list of rounds (tracks), scores every completed race using the configured scoring system,
broadcasts the race results and the championship standings to the players, congratulates the champion after the
final round and then resets the championship so a new one starts from round 1. The rounds are either a fixed list,
or drawn at random from a pool of tracks for every championship.

The configuration (see ams2_championship_default_config.json):
- name: Championship name used in chat messages.
- scoring: { id, name, points = { P1, P2, ... }, pole, fastest_lap, fastest_lap_top_n, lap_led, most_laps_led }
- points_for_non_finishers: Award position points to DNF/retired drivers too (disqualified drivers never score).
- include_ai: Score AI drivers and show them in the standings.
- top_n: Number of race result lines to broadcast. The championship standings are always broadcast in full.
- broadcast_race_results, broadcast_standings, send_status_on_join, chat_commands: Message toggles.
- chat_line_interval_ms: Delay between consecutive chat lines.
- clear_chat_after_race: Push the old messages out of the chat before the post-race broadcast. The server cannot
  delete chat messages, so this sends clear_chat_lines lines of clear_chat_text, clear_chat_interval_ms apart.
- lock_settings: Nobody in the game, not even the host, can change the championship's settings. Changes made in the
  lobby (or to the next session) are reverted; settings can only be changed in the server's config.
- no_chat: Enforce a no-chat rule. Every time a player joins, everyone is reminded of the rule. A player's first
  chat message gets a warning, the next one gets them kicked. Warnings are remembered per Steam ID until the server
  restarts. Chat commands (!standings, !round, !champions, !help) are allowed when chat_commands is on.
- champion_tag: Mark the reigning champion in results and standings broadcasts: "[C]", or "[3xC]" for 3 titles.
- announce_champions: Tell everyone when the reigning champion (or a former champion) joins the server.
- rookie_award: At the end of a championship, name the best-placed player in their first championship as rookie of
  the championship. Only awarded once career tracking covers a whole championship (see career_since).
- host_skip: Let the host type !skip in the lobby to skip the current round without scoring it. Only the host can
  use it, and only in the lobby. Skipping the final round ends the championship with the current standings.
- host_skip_practice: Let the host type !skippractice during practice to end it and go to the next session
  (qualifying, or the race if qualifying is off). Only the host can use it, and only during practice.
- announce_host_change: Tell everyone in the session when the host role moves to another player (the game does this
  when the host leaves), and which host commands the new host has.
- report: Optional. The Championship Manager's settings for this championship; not used by the addon, only stored
  with last_championship so the exported report shows the rules the championship was raced under.
- default: Base setup for every round (LibRotate setup format, same as sms_rotate).
- rounds: Array of round setups, applied on top of the default. Each must contain TrackId.
- classes: Optional, multiclass championships only: { { name = class name, label = name shown in chat }, ... }.
  With 2 or more classes every class is scored on its own: positions, points, pole, fastest lap and laps led count
  within the class, each class has its own standings and its own champion (and rookie) in the hall of fame.
  The cars' classes come from the default setup (VehicleClassId + MultiClassSlot1..9).
- random: Optional { count = N, pool = { track names... } }. When present, rounds is ignored: every championship
  draws count different tracks from the pool (fewer if the pool is smaller). The next championship draws again,
  and may reuse tracks of the previous one. A track is never used twice in the same championship.

Persistent data (lua_config/ams2_championship_data.json):
- fingerprint: Identifies the configured championship. When the rounds or scoring change, the championship restarts.
- round: Index of the round to be raced next.
- standings: Map from driver key to { name, points, finishes = { positions... }, is_player, driver, class }.
  Multiclass: the map key is "<class>|<driver key>", driver is the driver key and class the class name.
- history: Array of completed rounds of the current championship.
- drawn_rounds: Random mode only, the track names drawn for the current championship, in order. A draw that fits
  the configured pool and count is kept (the Championship Manager may write one before the server starts).
- last_champion: Summary of the previous championship's winner.
- champions: Hall of fame, oldest first: { key, name, points, championship, finished_at, rookie = { key, name,
  points, position } or nil, class, class_label }. class is only set in multiclass championships, which add one
  entry per class; the entries of the last finished championship (same finished_at) are the reigning champions. Seeded from last_champion when it was saved by an older version (without a key).
- last_championship: The last finished championship, kept so the Championship Manager can still export its report:
  { name, started_at, finished_at, rounds = { track names... }, standings, history, settings = config.report }.
- career: Map from player key to { name, championships = number of finished championships they raced in }.
- career_since: When career tracking started. A rookie is only named in championships that started after it,
  otherwise everyone who raced before the tracking began would count as a rookie.

Do not enable sms_rotate together with this addon, both would fight over the session setup.

--]]

local addon_storage = ...
local config = addon_storage.config
local addon_data = addon_storage.data

config.name = config.name or "Championship"
if type( config.scoring ) ~= "table" then config.scoring = {} end
if type( config.scoring.points ) ~= "table" then config.scoring.points = { 25, 18, 15, 12, 10, 8, 6, 4, 2, 1 } end
config.scoring.name = config.scoring.name or "Custom"
config.scoring.pole = config.scoring.pole or 0
config.scoring.fastest_lap = config.scoring.fastest_lap or 0
config.scoring.fastest_lap_top_n = config.scoring.fastest_lap_top_n or 0
config.scoring.lap_led = config.scoring.lap_led or 0
config.scoring.most_laps_led = config.scoring.most_laps_led or 0
if config.points_for_non_finishers == nil then config.points_for_non_finishers = false end
if config.include_ai == nil then config.include_ai = true end
config.top_n = config.top_n or 10
if config.broadcast_race_results == nil then config.broadcast_race_results = true end
if config.broadcast_standings == nil then config.broadcast_standings = true end
if config.send_status_on_join == nil then config.send_status_on_join = true end
if config.chat_commands == nil then config.chat_commands = true end
config.chat_line_interval_ms = config.chat_line_interval_ms or 400
if config.clear_chat_after_race == nil then config.clear_chat_after_race = true end
config.clear_chat_lines = config.clear_chat_lines or 20
config.clear_chat_text = config.clear_chat_text or "."
config.clear_chat_interval_ms = config.clear_chat_interval_ms or 150
if config.lock_settings == nil then config.lock_settings = true end
if config.no_chat == nil then config.no_chat = false end
if config.host_skip == nil then config.host_skip = false end
if config.host_skip_practice == nil then config.host_skip_practice = false end
if config.announce_host_change == nil then config.announce_host_change = true end
if config.champion_tag == nil then config.champion_tag = true end
if config.announce_champions == nil then config.announce_champions = true end
if config.rookie_award == nil then config.rookie_award = true end
if type( config.default ) ~= "table" then config.default = {} end
if type( config.rounds ) ~= "table" then config.rounds = {} end
local random_mode = type( config.random ) == "table" and type( config.random.pool ) == "table"
if random_mode then
	config.rounds = {}
	config.random.count = math.min( math.tointeger( config.random.count ) or 0, #config.random.pool )
end

-- Multiclass: scoring per class
if type( config.classes ) ~= "table" then config.classes = {} end
local multiclass = #config.classes > 1
local class_labels = {}
for _, class in ipairs( config.classes ) do class_labels[ class.name ] = class.label or class.name end

local scoring = config.scoring
local num_rounds = #config.rounds
local lib_rotation = LibRotate.new( config.default )


--- Helpers ---

local function log( message )
	print( "Championship: " .. message )
end

-- Points can come from JSON as floats, print them as integers when they are whole numbers
local function fmt_points( value )
	if value == math.floor( value ) then
		return string.format( "%d", math.floor( value ) )
	end
	return string.format( "%.1f", value )
end

local function fmt_laptime( ms )
	if not ms or ms <= 0 then return "-" end
	local minutes = ms // 60000
	local seconds = ( ms % 60000 ) / 1000
	return string.format( "%d:%06.3f", minutes, seconds )
end

local function short_name( name, max_length )
	name = name or "?"
	max_length = max_length or 20
	if #name > max_length then
		return name:sub( 1, max_length - 1 ) .. "."
	end
	return name
end

-- Track names in the server lists are internal ("Spa_Francorchamps_2022"), make them readable
local function track_display_name( track_id )
	local track = id_to_track[ normalize_track( track_id ) ]
	local name = track and track.name or tostring( track_id )
	return ( name:gsub( "_", " " ) )
end

local function class_label( name )
	if not name then return "?" end
	return class_labels[ name ] or ( name:gsub( "_", " " ) )
end

local function round_track_name( round_index )
	local setup = config.rounds[ round_index ]
	if not setup or not setup.TrackId then return "?" end
	return track_display_name( setup.TrackId )
end

local function round_label( round_index )
	return "Round " .. round_index .. "/" .. num_rounds .. " - " .. round_track_name( round_index )
end


--- Random rounds ---

-- Seed once. Lua 5.4 already seeds randomly, so a sandbox without randomseed is fine too.
pcall( function() math.randomseed( GetUtcUnixTime() + GetServerUptimeMs() ) end )

-- A draw fits the config: count tracks, all from the pool, none twice
local function is_valid_draw( draw )
	if type( draw ) ~= "table" or #draw ~= config.random.count then return false end
	local in_pool, seen = {}, {}
	for _, name in ipairs( config.random.pool ) do in_pool[ name ] = true end
	for _, name in ipairs( draw ) do
		if not in_pool[ name ] or seen[ name ] then return false end
		seen[ name ] = true
	end
	return true
end

-- Turn the current draw into the round setups
local function use_draw()
	config.rounds = {}
	for _, name in ipairs( addon_data.drawn_rounds or {} ) do
		table.insert( config.rounds, { TrackId = name } )
	end
	num_rounds = #config.rounds
end

-- Draw count different tracks from the pool (Fisher-Yates shuffle), for a new championship
local function draw_rounds()
	local list = {}
	for i, name in ipairs( config.random.pool ) do list[ i ] = name end
	for i = #list, 2, -1 do
		local j = math.random( i )
		list[ i ], list[ j ] = list[ j ], list[ i ]
	end
	local draw = {}
	for i = 1, config.random.count do draw[ i ] = list[ i ] end
	addon_data.drawn_rounds = draw
	use_draw()
	log( "Drew " .. #draw .. " tracks for the new championship: " .. table.concat( draw, ", " ) )
end


--- Persistent state ---

local function compute_fingerprint()
	local parts = { config.name, table.concat( scoring.points, "," ), scoring.pole, scoring.fastest_lap,
		scoring.fastest_lap_top_n, scoring.lap_led, scoring.most_laps_led, tostring( config.include_ai ),
		tostring( config.points_for_non_finishers ) }
	if random_mode then
		-- The draw changes every championship; the pool and the number of rounds identify the championship
		local pool = {}
		for i, name in ipairs( config.random.pool ) do pool[ i ] = tostring( name ) end
		table.sort( pool )
		table.insert( parts, "random:" .. config.random.count .. ":" .. table.concat( pool, "," ) )
	else
		for _, setup in ipairs( config.rounds ) do
			table.insert( parts, tostring( setup.TrackId ) )
		end
	end
	if multiclass then
		-- Standings are kept per class, so the classes identify the championship too
		local names = {}
		for i, class in ipairs( config.classes ) do names[ i ] = tostring( class.name ) end
		table.sort( names )
		table.insert( parts, "classes:" .. table.concat( names, "," ) )
	end
	return table.concat( parts, "|" )
end

local function reset_championship()
	addon_data.round = 1
	addon_data.standings = {}
	addon_data.history = {}
	addon_data.started_at = GetUtcUnixTime()
end

local function init_data()
	local fingerprint = compute_fingerprint()
	local is_new = false
	if addon_data.fingerprint ~= fingerprint then
		if addon_data.fingerprint then
			log( "Rounds or scoring changed since the last run, starting a new championship" )
		end
		addon_data.fingerprint = fingerprint
		reset_championship()
		is_new = true
	end
	if random_mode then
		if is_valid_draw( addon_data.drawn_rounds ) then
			use_draw()
			log( "Tracks of this championship: " .. table.concat( addon_data.drawn_rounds, ", " ) )
		elseif config.random.count > 0 then
			-- No draw yet, or it no longer fits the pool: start over with a fresh draw
			if addon_data.drawn_rounds and not is_new then
				log( "The drawn tracks no longer fit the track pool, starting a new championship" )
				reset_championship()
			end
			draw_rounds()
		end
	else
		addon_data.drawn_rounds = nil
	end
	if type( addon_data.standings ) ~= "table" then addon_data.standings = {} end
	if type( addon_data.history ) ~= "table" then addon_data.history = {} end
	if type( addon_data.round ) ~= "number" or addon_data.round < 1 or addon_data.round > math.max( num_rounds, 1 ) then
		addon_data.round = 1
	end
	-- Hall of fame: older versions only kept the last champion (without a driver key)
	if type( addon_data.champions ) ~= "table" then
		addon_data.champions = {}
		local last = addon_data.last_champion
		if type( last ) == "table" and last.name then
			table.insert( addon_data.champions, { name = last.name, points = last.points, championship = last.championship, finished_at = last.finished_at } )
		end
	end
	if type( addon_data.career ) ~= "table" then addon_data.career = {} end
	if type( addon_data.career_since ) ~= "number" then addon_data.career_since = GetUtcUnixTime() end
end


--- Hall of fame ---

-- Hall of fame entries saved by older versions have no key, those are matched by name
local function is_same_driver( entry, key, name )
	if not entry then return false end
	if entry.key then return entry.key == key end
	return entry.name == name
end

local function title_count( key, name )
	local count = 0
	for _, entry in ipairs( addon_data.champions or {} ) do
		if is_same_driver( entry, key, name ) then count = count + 1 end
	end
	return count
end

-- The champions of the last finished championship, in hall of fame order: one, or one per class in a
-- multiclass championship (those entries share finished_at)
local function reigning_champions()
	local list = addon_data.champions or {}
	local last = list[ #list ]
	local result = {}
	if not last then return result end
	for i = #list, 1, -1 do
		local entry = list[ i ]
		if entry.finished_at ~= last.finished_at or entry.championship ~= last.championship then break end
		table.insert( result, 1, entry )
	end
	return result
end

-- The reigning champion's hall of fame entry if this driver is one, else nil
local function reigning_entry( key, name )
	for _, entry in ipairs( reigning_champions() ) do
		if is_same_driver( entry, key, name ) then return entry end
	end
	return nil
end

-- Driver name for chat lines, with the reigning champion's title tag
local function driver_label( key, name )
	local label = short_name( name )
	if config.champion_tag and reigning_entry( key, name ) then
		local titles = title_count( key, name )
		label = label .. ( titles > 1 and ( " [" .. titles .. "xC]" ) or " [C]" )
	end
	return label
end

local function hall_of_fame_lines()
	local champions = addon_data.champions or {}
	local lines = { "=== Hall of fame ===" }
	if #champions == 0 then
		table.insert( lines, "No champion yet. Win this championship to be the first!" )
		return lines
	end
	-- The 8 most recent champions, newest first
	for i = #champions, math.max( 1, #champions - 7 ), -1 do
		local entry = champions[ i ]
		local line = string.format( "#%d %s%s - %s pts", i, short_name( entry.name ),
			entry.class and ( " (" .. ( entry.class_label or class_label( entry.class ) ) .. ")" ) or "", fmt_points( entry.points or 0 ) )
		if entry.rookie then line = line .. " (rookie: " .. short_name( entry.rookie.name ) .. ")" end
		table.insert( lines, line )
	end
	-- Most titles, when someone has more than one
	local counted, ranking = {}, {}
	for _, entry in ipairs( champions ) do
		local id = entry.key or ( "n:" .. tostring( entry.name ) )
		if not counted[ id ] then
			counted[ id ] = { name = entry.name, titles = 0 }
			table.insert( ranking, counted[ id ] )
		end
		counted[ id ].titles = counted[ id ].titles + 1
		counted[ id ].name = entry.name
	end
	table.sort( ranking, function( a, b ) if a.titles ~= b.titles then return a.titles > b.titles end return a.name < b.name end )
	if ranking[ 1 ].titles > 1 then
		local parts = {}
		for i = 1, math.min( 5, #ranking ) do
			table.insert( parts, short_name( ranking[ i ].name ) .. " " .. ranking[ i ].titles )
		end
		table.insert( lines, "Most titles: " .. table.concat( parts, ", " ) )
	end
	return lines
end


--- Standings ---

-- Compare two standings entries: points, then countback (most wins, then most 2nds, ...), then name
local function standings_less( a, b )
	if a.points ~= b.points then return a.points > b.points end
	local ca, cb = {}, {}
	for _, p in ipairs( a.finishes ) do ca[ p ] = ( ca[ p ] or 0 ) + 1 end
	for _, p in ipairs( b.finishes ) do cb[ p ] = ( cb[ p ] or 0 ) + 1 end
	for position = 1, 64 do
		local na, nb = ca[ position ] or 0, cb[ position ] or 0
		if na ~= nb then return na > nb end
	end
	return a.name < b.name
end

-- The standings, sorted. class_name: only that class (multiclass); nil: everyone.
-- entry.key is the standings key, entry.driver the driver key (the same thing outside multiclass).
local function sorted_standings( class_name )
	local list = {}
	for key, entry in pairs( addon_data.standings ) do
		if type( entry.finishes ) ~= "table" then entry.finishes = {} end
		entry.key = key
		entry.driver = entry.driver or key
		if class_name == nil or entry.class == class_name then
			table.insert( list, entry )
		end
	end
	table.sort( list, standings_less )
	return list
end

-- Multiclass: the configured classes in order, then any other class found in the standings or a race
local function class_order( extra_names )
	local list, seen, extra = {}, {}, {}
	for _, class in ipairs( config.classes ) do
		if not seen[ class.name ] then seen[ class.name ] = true; table.insert( list, class.name ) end
	end
	for _, entry in pairs( addon_data.standings ) do
		if entry.class and not seen[ entry.class ] then seen[ entry.class ] = true; table.insert( extra, entry.class ) end
	end
	for _, name in ipairs( extra_names or {} ) do
		if not seen[ name ] then seen[ name ] = true; table.insert( extra, name ) end
	end
	table.sort( extra )
	for _, name in ipairs( extra ) do table.insert( list, name ) end
	return list
end

-- Groups to show or score: every class in multiclass, otherwise one group (false = everyone)
local function standings_groups()
	if multiclass then return class_order() end
	return { false }
end


--- Chat queue ---

-- Each item: { refid = refid or nil for everyone, text = message, interval_ms = optional delay after it }.
-- Sent one line per chat_line_interval_ms unless the item says otherwise.
local chat_queue = {}
local chat_next_send = 0
-- Broadcasts held back until the players are back in the lobby (chat is not readable during the results screen)
local pending_broadcast = nil
local session_state = "None"

local function queue_chat( text, refid )
	table.insert( chat_queue, { refid = refid, text = text } )
end

local function queue_lines( lines, refid )
	for _, line in ipairs( lines ) do
		queue_chat( line, refid )
	end
end

local function chat_tick()
	if #chat_queue == 0 then return end
	local now = GetServerUptimeMs()
	if now < chat_next_send then return end
	local item = table.remove( chat_queue, 1 )
	if item.refid then
		if session.members[ item.refid ] then
			SendChatToMember( item.refid, item.text )
		end
	else
		SendChatToAll( item.text )
	end
	chat_next_send = now + ( item.interval_ms or config.chat_line_interval_ms )
end

-- Post-race broadcast: optionally push the old messages out of view first
local function queue_race_broadcast( lines )
	if config.clear_chat_after_race then
		for i = 1, config.clear_chat_lines do
			table.insert( chat_queue, { text = config.clear_chat_text, interval_ms = config.clear_chat_interval_ms } )
		end
	end
	queue_lines( lines )
end

-- The whole championship table (multiclass: one table per class)
local function standings_lines( title )
	local lines = { title }
	local any = false
	for _, group in ipairs( standings_groups() ) do
		local list = sorted_standings( group or nil )
		if #list > 0 then
			any = true
			if group then table.insert( lines, "-- " .. class_label( group ) .. " --" ) end
			for i = 1, #list do
				local entry = list[ i ]
				table.insert( lines, string.format( "%d. %s - %s pts", i, driver_label( entry.driver, entry.name ), fmt_points( entry.points ) ) )
			end
		end
	end
	if not any then
		table.insert( lines, "No points scored yet." )
	end
	return lines
end

local function status_lines()
	local lines = {}
	table.insert( lines, config.name .. " - scoring: " .. scoring.name )
	if num_rounds == 0 then
		table.insert( lines, "No rounds configured." )
		return lines
	end
	table.insert( lines, "Next: " .. round_label( addon_data.round ) )
	for _, group in ipairs( standings_groups() ) do
		local list = sorted_standings( group or nil )
		if #list > 0 then
			table.insert( lines, string.format( "Leader%s: %s with %s pts", group and ( " " .. class_label( group ) ) or "",
				driver_label( list[ 1 ].driver, list[ 1 ].name ), fmt_points( list[ 1 ].points ) ) )
		end
	end
	local champions = reigning_champions()
	if #champions == 1 and not champions[ 1 ].class then
		table.insert( lines, "Reigning champion: " .. short_name( champions[ 1 ].name ) )
	elseif #champions > 0 then
		local parts = {}
		for _, entry in ipairs( champions ) do
			table.insert( parts, short_name( entry.name ) .. ( entry.class and ( " (" .. ( entry.class_label or class_label( entry.class ) ) .. ")" ) or "" ) )
		end
		table.insert( lines, ( #champions > 1 and "Reigning champions: " or "Reigning champion: " ) .. table.concat( parts, ", " ) )
	end
	if config.chat_commands then
		table.insert( lines, "Type !standings for the table, !help for commands." )
	end
	return lines
end


--- Session setup ---

local setup_ok = true

local function verify_setups()
	setup_ok = true
	if num_rounds == 0 then
		log( random_mode and "The random track pool is empty, the championship is disabled" or "No rounds defined in the config, the championship is disabled" )
		setup_ok = false
		return
	end
	if session.next_attributes.ServerControlsSetup == 0 then
		log( "The server does not control the game setup. Set \"controlGameSetup : true\" in server.cfg." )
		setup_ok = false
	end
	if random_mode then
		-- A later draw may pick any pool track, so check them all now
		for _, name in ipairs( config.random.pool ) do
			if not lib_rotation:verify_setup( { TrackId = name } ) then
				log( "Pool track " .. tostring( name ) .. " contains errors" )
				setup_ok = false
			end
		end
	end
	for index, setup in ipairs( config.rounds ) do
		if not setup.TrackId then
			log( "Round " .. index .. " has no TrackId" )
			setup_ok = false
		elseif not lib_rotation:verify_setup( setup ) then
			log( "Round " .. index .. " contains errors" )
			setup_ok = false
		end
	end
	if not setup_ok then
		log( "Round setups contain errors, the championship is disabled" )
	end
end

-- Attributes that can only be changed for the next session, never for the running lobby
local next_only_attributes = { GridSize = true, MaxPlayers = true }


--- Settings lock ---

-- With controlGameSetup the game already disables the host's lobby settings. As a safety net, nobody (not even the
-- host/admin) may change a setting the championship controls: any such change is reverted. A guard records what the
-- server accepted shortly after the addon applied a setup (the server may round some values), and from then on puts
-- back any attribute that differs. Applying a new setup re-arms the guard, so the addon's own changes are kept.
local LOCK_SETTLE_MS = 3000
-- After this many reverts in one setup, revert at most once per LOCK_SLOW_REVERT_MS (protects the server from a
-- change/revert storm, the setting still always ends up back at the locked value)
local LOCK_MAX_REVERTS = 30
local LOCK_SLOW_REVERT_MS = 5000
local LOCK_NOTICE_INTERVAL_MS = 15000

local function new_guard( label, get_attributes, set_attributes, skip )
	return { label = label, get = get_attributes, set = set_attributes, skip = skip or {}, names = nil, values = nil, capture_at = nil, dirty = false, reverts = 0, next_revert_at = 0 }
end

local guards = {
	lobby = new_guard( "lobby", function() return session.attributes end, function( a ) SetSessionAttributes( a ) end, next_only_attributes ),
	next = new_guard( "next session", function() return session.next_attributes end, function( a ) SetNextSessionAttributes( a ) end ),
}
local lock_notice_at = 0

-- Start guarding the attributes of a setup the addon just applied
local function arm_guard( guard, attributes )
	if not config.lock_settings then return end
	guard.names = {}
	for k in pairs( attributes ) do
		if not guard.skip[ k ] then table.insert( guard.names, k ) end
	end
	guard.values = nil
	guard.dirty = false
	guard.reverts = 0
	guard.next_revert_at = 0
	guard.capture_at = GetServerUptimeMs() + LOCK_SETTLE_MS
end

local function disarm_guard( guard )
	guard.names, guard.values, guard.capture_at, guard.dirty = nil, nil, nil, false
end

local function guard_tick( guard, now )
	if guard.capture_at and now >= guard.capture_at then
		guard.capture_at = nil
		local current = guard.get()
		guard.values = {}
		for _, k in ipairs( guard.names ) do guard.values[ k ] = current[ k ] end
		return
	end
	if not ( guard.dirty and guard.values ) or now < guard.next_revert_at then return end
	guard.dirty = false
	local current = guard.get()
	local revert, changed = {}, {}
	for k, v in pairs( guard.values ) do
		if current[ k ] ~= v then
			revert[ k ] = v
			table.insert( changed, k )
		end
	end
	if #changed == 0 then return end
	guard.reverts = guard.reverts + 1
	if guard.reverts == LOCK_MAX_REVERTS then
		log( "Settings lock: many changes to the " .. guard.label .. " setup, reverting at most every " .. ( LOCK_SLOW_REVERT_MS // 1000 ) .. " seconds" )
	end
	if guard.reverts >= LOCK_MAX_REVERTS then guard.next_revert_at = now + LOCK_SLOW_REVERT_MS end
	table.sort( changed )
	local ok, err = pcall( guard.set, revert )
	log( "Settings lock: reverted " .. guard.label .. " change to " .. table.concat( changed, ", " ) .. ( ok and "" or ( " (failed: " .. tostring( err ) .. ")" ) ) )
	if now >= lock_notice_at and session_state ~= "None" then
		lock_notice_at = now + LOCK_NOTICE_INTERVAL_MS
		SendChatToAll( "Settings are locked: only the server can change the " .. config.name .. " setup." )
	end
end

local function lock_tick()
	local now = GetServerUptimeMs()
	guard_tick( guards.lobby, now )
	guard_tick( guards.next, now )
end


-- Set the current round's setup as the next session setup. While the server is idle (no session) the server
-- ignores this, so the setup is also applied to the lobby when a session gets created (apply_round_to_lobby),
-- and the Championship Manager writes the current round into server.cfg sessionAttributes.
local function apply_round_setup()
	if not setup_ok then return end
	local attributes = lib_rotation:merge_setup( config.rounds[ addon_data.round ] )
	if attributes then
		arm_guard( guards.next, attributes )
		SetNextSessionAttributes( table.shallow_copy( attributes ) )
		log( "Next session set to " .. round_label( addon_data.round ) )
	end
end

-- Force the current round's setup on the lobby (and the next session). Called whenever a lobby opens, so a lobby
-- always starts from the championship setup whatever happened before.
local function apply_round_to_lobby()
	if not setup_ok then return end
	local attributes = lib_rotation:merge_setup( config.rounds[ addon_data.round ] )
	if not attributes then return end
	local current = {}
	for k, v in pairs( attributes ) do
		if not next_only_attributes[ k ] then current[ k ] = v end
	end
	arm_guard( guards.lobby, attributes )
	local ok, err = pcall( SetSessionAttributes, current )
	if ok then
		log( "Lobby set to " .. round_label( addon_data.round ) )
	else
		log( "Could not apply the round setup to the lobby: " .. tostring( err ) )
	end
	arm_guard( guards.next, attributes )
	SetNextSessionAttributes( table.shallow_copy( attributes ) )
end


--- Race tracking ---

-- Steam ids by refid, cached at join because the member may be gone when results come in
local steamid_cache = {}
-- Participant info by participant id, cached at creation for the same reason
local participant_cache = {}

-- Per-race state, reset when a new race weekend starts loading
local race = nil

local function new_race_state()
	return {
		round = addon_data.round,
		poles = {},   -- group -> { key, position }: best qualifier of each class ("" outside multiclass)
		results = {},   -- key -> { key, name, is_player, class, position, state, total_time, fastest_lap }
		laps_led = {},   -- key -> count
		lap_group = {},   -- key -> group of a driver who led a lap
		laps_done = {},   -- multiclass: key -> laps completed
		class_lap_leader = {},   -- multiclass: group -> { lap number -> key of the first car of the class to complete it }
		finalized = false,
	}
end

local function participant_info( participantid )
	local participant = session.participants[ participantid ]
	local info = participant_cache[ participantid ] or {}
	if participant then
		local attributes = participant.attributes
		info.name = attributes.Name
		info.is_player = ( attributes.IsPlayer ~= 0 )
		info.refid = attributes.RefId
		if attributes.VehicleId and attributes.VehicleId ~= 0 then info.vehicle_id = attributes.VehicleId end
		participant_cache[ participantid ] = info
	end
	if not info.name then return nil end
	local vehicle = info.vehicle_id and id_to_vehicle[ info.vehicle_id ]
	info.class = vehicle and vehicle.class or nil
	-- Scoring group: the car's class in multiclass, one group otherwise
	info.group = multiclass and ( info.class or "?" ) or ""

	if info.is_player then
		local steamid = steamid_cache[ info.refid ]
		if not steamid and session.members[ info.refid ] then
			steamid = session.members[ info.refid ].steamid
		end
		info.key = steamid and ( "p:" .. tostring( steamid ) ) or ( "n:" .. info.name )
	else
		info.key = "ai:" .. info.name
	end
	return info
end

local function handle_results( participantid, attributes )
	if not race then race = new_race_state() end
	local info = participant_info( participantid )
	if not info then return end
	if not info.is_player and not config.include_ai then return end

	local stage = session.attributes.SessionStage
	if stage == "Qualifying" then
		-- Best eligible qualifier (with include_ai = false that is the best human, even if an AI was faster),
		-- per class in multiclass
		local position = attributes.RacePosition
		local pole = race.poles[ info.group ]
		if position and position > 0 and ( not pole or position < pole.position ) then
			race.poles[ info.group ] = { key = info.key, position = position }
		end
	elseif stage == "Race1" then
		race.results[ info.key ] = {
			key = info.key,
			name = info.name,
			is_player = info.is_player,
			class = info.class,
			group = info.group,
			position = attributes.RacePosition,
			state = attributes.State,
			total_time = attributes.TotalTime,
			fastest_lap = attributes.FastestLapTime,
		}
	end
end

local function handle_lap( participantid, attributes )
	if not race then return end
	if session.attributes.SessionStage ~= "Race1" then return end
	if not multiclass and attributes.RacePosition ~= 1 then return end
	local info = participant_info( participantid )
	if not info then return end
	if multiclass then
		-- The class leader on a lap is the first car of the class to complete it
		local lap = ( race.laps_done[ info.key ] or 0 ) + 1
		race.laps_done[ info.key ] = lap
		local leaders = race.class_lap_leader[ info.group ] or {}
		race.class_lap_leader[ info.group ] = leaders
		if leaders[ lap ] then return end
		leaders[ lap ] = info.key
	end
	race.laps_led[ info.key ] = ( race.laps_led[ info.key ] or 0 ) + 1
	race.lap_group[ info.key ] = info.group
end


--- Scoring ---

-- Score the collected race results. Returns the race lines to broadcast, or nil if the race did not count.
-- Multiclass: every class is scored on its own, positions and bonuses count within the class.
local function score_race()
	local groups, group_names = {}, {}
	local anyone_finished = false
	for _, entry in pairs( race.results ) do
		local group = entry.group or ""
		if not groups[ group ] then
			groups[ group ] = {}
			table.insert( group_names, group )
		end
		table.insert( groups[ group ], entry )
		if entry.state == "Finished" then anyone_finished = true end
	end
	if not anyone_finished then
		log( "Race ended without any classified finisher, the round will be repeated" )
		return nil
	end
	local order = multiclass and class_order( group_names ) or { "" }

	local scored = {}
	local lines = { "=== " .. round_label( race.round ) .. " results ===" }
	for _, group in ipairs( order ) do
		local entries = groups[ group ]
		if entries then
			-- Order by finishing position
			table.sort( entries, function( a, b ) return a.position < b.position end )

			-- Fastest lap and most laps led
			local fastest_entry = nil
			for _, entry in ipairs( entries ) do
				if entry.fastest_lap and entry.fastest_lap > 0 and ( not fastest_entry or entry.fastest_lap < fastest_entry.fastest_lap ) then
					fastest_entry = entry
				end
			end
			local most_led_key, most_led_count = nil, 0
			for key, count in pairs( race.laps_led ) do
				if ( race.lap_group[ key ] or "" ) == group and count > most_led_count then most_led_key, most_led_count = key, count end
			end
			local pole = race.poles[ group ]

			-- Award points. Positions are re-ranked over the scored entries, so with include_ai = false the best
			-- human is P1 (of the class, in multiclass).
			for rank, entry in ipairs( entries ) do
				entry.rank = rank
				local classified = ( entry.state == "Finished" ) or ( config.points_for_non_finishers and entry.state ~= "Disqualified" )
				local points = 0
				if classified then
					points = scoring.points[ rank ] or 0
				end
				local bonuses = {}
				if entry.state ~= "Disqualified" then
					if scoring.pole > 0 and pole and pole.key == entry.key then
						points = points + scoring.pole
						table.insert( bonuses, "pole" )
					end
					if scoring.fastest_lap > 0 and fastest_entry == entry and ( scoring.fastest_lap_top_n <= 0 or rank <= scoring.fastest_lap_top_n ) then
						points = points + scoring.fastest_lap
						table.insert( bonuses, "FL" )
					end
					if scoring.lap_led > 0 and ( race.laps_led[ entry.key ] or 0 ) > 0 then
						points = points + scoring.lap_led
						table.insert( bonuses, "led" )
					end
					if scoring.most_laps_led > 0 and most_led_key == entry.key then
						points = points + scoring.most_laps_led
						table.insert( bonuses, "most led" )
					end
				end
				entry.points = points
				entry.bonuses = bonuses

				-- Update the standings
				local class_name = multiclass and group or nil
				local standing_key = class_name and ( class_name .. "|" .. entry.key ) or entry.key
				local standing = addon_data.standings[ standing_key ]
				if not standing then
					standing = { name = entry.name, points = 0, finishes = {}, is_player = entry.is_player, driver = entry.key, class = class_name }
					addon_data.standings[ standing_key ] = standing
				end
				standing.name = entry.name
				standing.points = standing.points + points
				if classified then
					table.insert( standing.finishes, rank )
				end
				table.insert( scored, { key = entry.key, name = entry.name, class = class_name, position = rank, state = entry.state, points = points, fastest_lap = entry.fastest_lap } )
			end

			-- Race result lines
			if multiclass then table.insert( lines, "-- " .. class_label( group ) .. " --" ) end
			for i = 1, math.min( config.top_n, #entries ) do
				local entry = entries[ i ]
				local status = ( entry.state == "Finished" ) and "" or ( " [" .. tostring( entry.state ) .. "]" )
				local bonus = ( #entry.bonuses > 0 ) and ( " (" .. table.concat( entry.bonuses, ", " ) .. ")" ) or ""
				table.insert( lines, string.format( "P%d %s%s +%s%s", entry.rank, driver_label( entry.key, entry.name ), status, fmt_points( entry.points ), bonus ) )
			end
			if fastest_entry then
				table.insert( lines, "Fastest lap: " .. driver_label( fastest_entry.key, fastest_entry.name ) .. " " .. fmt_laptime( fastest_entry.fastest_lap ) )
			end
		end
	end

	table.insert( addon_data.history, {
		round = race.round,
		track = round_track_name( race.round ),
		finished_at = GetUtcUnixTime(),
		results = scored,
	} )
	return lines
end

-- End of the championship: add the final standings and the champion to lines, then reset for a new championship.
-- Multiclass: every class has its own champion and rookie.
local function finish_championship( lines )
	for _, line in ipairs( standings_lines( "=== " .. config.name .. " FINAL STANDINGS ===" ) ) do
		table.insert( lines, line )
	end
	local now = GetUtcUnixTime()
	-- Rookies only once career tracking covered the whole championship, otherwise players who raced before the
	-- tracking began would count as rookies
	local rookies_counted = config.rookie_award and addon_data.started_at and addon_data.career_since < addon_data.started_at

	for _, group in ipairs( standings_groups() ) do
		local list = sorted_standings( group or nil )
		local champion = list[ 1 ]
		local in_class = group and ( " " .. class_label( group ) ) or ""

		-- Rookie: the best-placed player (of the class) racing their first championship
		local rookie, rookie_position = nil, nil
		if rookies_counted then
			for position, entry in ipairs( list ) do
				if entry.is_player and not addon_data.career[ entry.driver ] then
					rookie, rookie_position = entry, position
					break
				end
			end
		end

		if champion then
			table.insert( lines, "*** CONGRATULATIONS " .. champion.name .. "! ***" )
			table.insert( lines, "*** " .. config.name .. in_class .. " CHAMPION with " .. fmt_points( champion.points ) .. " points! ***" )
			local titles = title_count( champion.driver, champion.name ) + 1
			if titles > 1 then
				table.insert( lines, "*** That's title number " .. titles .. " for " .. champion.name .. "! ***" )
			end
			table.insert( addon_data.champions, {
				key = champion.driver, name = champion.name, points = champion.points, championship = config.name, finished_at = now,
				rookie = rookie and { key = rookie.driver, name = rookie.name, points = rookie.points, position = rookie_position } or nil,
				class = group or nil, class_label = group and class_label( group ) or nil,
			} )
			-- Older versions read this; in multiclass it holds the first class's champion
			if not group or not addon_data.last_champion or addon_data.last_champion.finished_at ~= now then
				addon_data.last_champion = { name = champion.name, points = champion.points, championship = config.name, finished_at = now, class = group or nil }
			end
			log( "Champion" .. in_class .. ": " .. champion.name .. " with " .. fmt_points( champion.points ) .. " points (title " .. titles .. ")" )
		end
		if rookie then
			table.insert( lines, string.format( "Rookie of the championship%s: %s (P%d, %s pts)", group and ( " (" .. class_label( group ) .. ")" ) or "", rookie.name, rookie_position, fmt_points( rookie.points ) ) )
			log( "Rookie of the championship" .. in_class .. ": " .. rookie.name )
		end
	end

	-- Every player who raced this championship now has a career, so they are no rookie next time.
	-- Counted once per championship, even if they raced in more than one class.
	local counted = {}
	for _, entry in ipairs( sorted_standings() ) do
		if entry.is_player and not counted[ entry.driver ] then
			counted[ entry.driver ] = true
			local career = addon_data.career[ entry.driver ] or { championships = 0 }
			career.name = entry.name
			career.championships = ( career.championships or 0 ) + 1
			addon_data.career[ entry.driver ] = career
		end
	end
	-- Keep the finished championship (standings and every race) so the manager can still export its report
	local rounds = {}
	for i = 1, num_rounds do rounds[ i ] = round_track_name( i ) end
	addon_data.last_championship = {
		name = config.name, started_at = addon_data.started_at, finished_at = now, rounds = rounds,
		standings = addon_data.standings, history = addon_data.history, settings = config.report,
	}

	reset_championship()
	if random_mode then
		draw_rounds()
		table.insert( lines, "New tracks drawn for the next championship (" .. num_rounds .. " rounds)." )
	end
	table.insert( lines, "Scores have been reset. A new championship starts with " .. round_label( 1 ) .. "." )
end

-- Called once the race stage is over (session left the race, or was destroyed after the race)
local function finalize_race()
	if not race or race.finalized or next( race.results ) == nil then return end
	race.finalized = true
	if race.round ~= addon_data.round then
		-- Should never happen, but do not score a race against the wrong round
		log( "Race round " .. race.round .. " does not match the current round " .. addon_data.round .. ", ignoring results" )
		return
	end

	local race_lines = score_race()
	if not race_lines then
		SavePersistentData()
		return
	end

	local lines = {}
	if config.broadcast_race_results then
		for _, line in ipairs( race_lines ) do table.insert( lines, line ) end
	end

	local final_round = ( addon_data.round >= num_rounds )
	if final_round then
		finish_championship( lines )
	else
		if config.broadcast_standings then
			for _, line in ipairs( standings_lines( "=== Standings after round " .. addon_data.round .. "/" .. num_rounds .. " ===" ) ) do
				table.insert( lines, line )
			end
		end
		addon_data.round = addon_data.round + 1
		table.insert( lines, "Next: " .. round_label( addon_data.round ) )
	end

	log( "Race scored, next is " .. round_label( addon_data.round ) )
	SavePersistentData()
	apply_round_setup()

	if session_state == "Lobby" then
		queue_race_broadcast( lines )
	else
		pending_broadcast = lines
	end
end


--- Chat commands ---

-- Returns true if the message was a known command (handled)
local function handle_chat_command( refid, message )
	local command = message:lower():match( "^%s*(!%a+)%s*$" )
	if not command then return false end
	if command == "!standings" then
		queue_lines( standings_lines( "=== " .. config.name .. " standings ===" ), refid )
	elseif command == "!round" then
		queue_lines( status_lines(), refid )
	elseif command == "!champions" then
		queue_lines( hall_of_fame_lines(), refid )
	elseif command == "!help" then
		queue_chat( "!standings - championship table, !round - next round and leader", refid )
		queue_chat( "!champions - hall of fame", refid )
		if config.host_skip then
			queue_chat( "!skip - host only, in the lobby: skip the current round", refid )
		end
		if config.host_skip_practice then
			queue_chat( "!skippractice - host only, during practice: end practice", refid )
		end
	else
		return false
	end
	return true
end


--- Host round skip ---

local function is_host( refid )
	local member = session.members[ refid ]
	if not member then return false end
	local host = member.host
	return host == true or ( type( host ) == "number" and host ~= 0 )
end

-- The current host, as last seen: { refid, name }. Used to name the previous host when the role moves.
local known_host = nil

local function remember_host_if_host( refid )
	local member = session.members[ refid ]
	if member and is_host( refid ) then known_host = { refid = refid, name = member.name or "?" } end
end

-- HostMigrated: the game gave the host role to another player. Tells everyone in the session.
local function announce_host_change( refid )
	local member = session.members[ refid ]
	local name = ( member and member.name ) or "?"
	local previous = known_host
	known_host = { refid = refid, name = name }
	-- The first player of a new session also becomes host; there is no change to announce then
	if not previous or previous.refid == refid then return end
	log( "Host changed from " .. previous.name .. " to " .. name )
	if not config.announce_host_change then return end
	queue_chat( "Host changed: " .. name .. " is now the host (was " .. previous.name .. ")." )
	local commands = {}
	if config.host_skip then table.insert( commands, "!skip (lobby)" ) end
	if config.host_skip_practice then table.insert( commands, "!skippractice (practice)" ) end
	if #commands > 0 then
		queue_chat( "Host commands: " .. table.concat( commands, ", " ) )
	end
end

-- !skip: the host skips the current round from the lobby, without scoring it. Returns true if the message was !skip.
local function handle_skip_command( refid, message )
	if not message:lower():match( "^%s*!skip%s*$" ) then return false end
	if not is_host( refid ) then
		queue_chat( "Only the host can use !skip.", refid )
		return true
	end
	if session_state ~= "Lobby" then
		queue_chat( "!skip only works in the lobby.", refid )
		return true
	end
	if not setup_ok then
		queue_chat( "The championship is not running, there is no round to skip.", refid )
		return true
	end

	local skipped = addon_data.round
	local name = session.members[ refid ].name or "The host"
	table.insert( addon_data.history, { round = skipped, track = round_track_name( skipped ), finished_at = GetUtcUnixTime(), skipped = true, results = {} } )
	log( "Host " .. name .. " skipped " .. round_label( skipped ) )

	local lines = { name .. " (host) skipped " .. round_label( skipped ) .. ". No points awarded." }
	if skipped >= num_rounds then
		finish_championship( lines )
	else
		addon_data.round = skipped + 1
		table.insert( lines, "Next: " .. round_label( addon_data.round ) )
	end
	race = nil
	SavePersistentData()
	-- Puts the new round's track and setup on this lobby (and the next session)
	apply_round_to_lobby()
	queue_lines( lines )
	return true
end


-- AdvanceSession needs one argument, but the server documents neither its meaning nor its type (it accepts any
-- value). The skip tries these values one at a time and moves to the next one only if practice is still running
-- PRACTICE_SKIP_WAIT_MS later, so the session is never advanced twice. The value that worked is logged.
local PRACTICE_SKIP_WAIT_MS = 5000
local practice_skip = nil -- { refid, name, attempt, values, tried_at } while a skip is in progress

local function practice_running()
	local stage = session.attributes.SessionStage or ""
	return session_state == "Race" and stage:match( "^Practice" ) ~= nil
end

local function try_advance_session()
	local value = practice_skip.values[ practice_skip.attempt ]
	local ok, err = pcall( AdvanceSession, value )
	log( "AdvanceSession( " .. tostring( value ) .. " ) attempt " .. practice_skip.attempt .. ": "
		.. ( ok and ( "returned " .. tostring( err ) ) or ( "error " .. tostring( err ) ) ) )
	practice_skip.tried_at = GetServerUptimeMs()
end

-- Called every tick: checks whether the last attempt ended practice, otherwise tries the next value.
local function practice_skip_tick()
	if not practice_skip then return end
	if not practice_running() then
		log( "Practice skipped by " .. practice_skip.name .. " (AdvanceSession argument: "
			.. tostring( practice_skip.values[ practice_skip.attempt ] ) .. ")" )
		queue_chat( practice_skip.name .. " (host) skipped practice." )
		practice_skip = nil
		return
	end
	if GetServerUptimeMs() - practice_skip.tried_at < PRACTICE_SKIP_WAIT_MS then return end
	if practice_skip.attempt < #practice_skip.values then
		practice_skip.attempt = practice_skip.attempt + 1
		try_advance_session()
	else
		log( "Could not skip practice: no AdvanceSession argument ended it" )
		queue_chat( "Could not skip practice, the server did not end the session.", practice_skip.refid )
		practice_skip = nil
	end
end

-- !skippractice: the host ends the practice session, the server moves on to the next session.
-- Returns true if the message was !skippractice.
local function handle_skip_practice_command( refid, message )
	if not message:lower():match( "^%s*!skippractice%s*$" ) then return false end
	if not is_host( refid ) then
		queue_chat( "Only the host can use !skippractice.", refid )
		return true
	end
	if not practice_running() then
		queue_chat( "!skippractice only works during practice.", refid )
		return true
	end
	if practice_skip then
		queue_chat( "Practice is already being skipped.", refid )
		return true
	end
	practice_skip = { refid = refid, name = session.members[ refid ].name or "The host", attempt = 1, values = { refid, true } }
	try_advance_session()
	return true
end

--- No-chat rule ---

-- Players already warned, by Steam id (or refid if the Steam id is unknown). Kept until the server restarts, so
-- leaving and rejoining does not earn a new warning.
local chat_warned = {}

local function no_chat_rule_lines()
	local lines = { "*** NO CHAT RULE: chatting is not allowed on this server. ***",
		"1st message = warning, 2nd message = you are kicked." }
	if config.chat_commands then
		table.insert( lines, "Only the commands !standings, !round, !champions and !help are allowed." )
	end
	return lines
end

local function enforce_no_chat( refid )
	local member = session.members[ refid ]
	if not member then return end
	local steamid = steamid_cache[ refid ] or member.steamid
	local key = steamid and ( "p:" .. tostring( steamid ) ) or ( "r:" .. tostring( refid ) )
	local name = member.name or "A player"
	if not chat_warned[ key ] then
		chat_warned[ key ] = true
		SendChatToMember( refid, "WARNING " .. name .. ": chat is not allowed. Your next message gets you kicked." )
		log( "No-chat rule: warned " .. name )
	else
		local ok, err = pcall( KickMember, refid )
		if ok then
			SendChatToAll( name .. " was kicked for breaking the NO CHAT rule." )
			log( "No-chat rule: kicked " .. name )
		else
			log( "No-chat rule: could not kick " .. name .. ": " .. tostring( err ) )
		end
	end
end


--- Champion join announcement ---

local function announce_champion_join( refid )
	local member = session.members[ refid ]
	if not member then return end
	local name = member.name or "?"
	local steamid = steamid_cache[ refid ] or member.steamid
	local key = steamid and ( "p:" .. tostring( steamid ) ) or ( "n:" .. name )
	local titles = title_count( key, name )
	if titles == 0 then return end
	local suffix = titles > 1 and ( " (" .. titles .. " titles)" ) or ""
	local champion = reigning_entry( key, name )
	if champion then
		local class_name = champion.class and ( " " .. ( champion.class_label or class_label( champion.class ) ) ) or ""
		queue_chat( "*** The reigning " .. ( champion.championship or config.name ) .. class_name .. " champion " .. name .. " has joined!" .. suffix .. " ***" )
	else
		queue_chat( "Former champion " .. name .. " has joined" .. ( titles > 1 and ( " (" .. titles .. " titles)." ) or "." ) )
	end
	log( "Champion joined: " .. name )
end


--- Main ---

local function addon_callback( callback, ... )

	if callback == Callback.Tick then
		chat_tick()
		lock_tick()
		practice_skip_tick()
	end

	if callback == Callback.SessionAttributesChanged then
		if session_state == "Lobby" then guards.lobby.dirty = true end
	end

	if callback == Callback.NextSessionAttributesChanged then
		guards.next.dirty = true
	end

	if callback == Callback.ServerStateChanged then
		local old_state, new_state = ...
		if ( old_state == "Starting" ) and ( new_state == "Running" ) then
			init_data()
			verify_setups()
			apply_round_setup()
			SavePersistentData()
		end
	end

	if callback == Callback.MemberStateChanged then
		local refid, _, new_state = ...
		if new_state == "Connected" then
			-- Give the client a moment to finish joining before it can display chat
			if config.no_chat or config.announce_champions or ( config.send_status_on_join and setup_ok ) then
				chat_next_send = math.max( chat_next_send, GetServerUptimeMs() + 2000 )
			end
			remember_host_if_host( refid )
			if config.announce_champions then
				announce_champion_join( refid )
			end
			if config.no_chat then
				-- Broadcast to everyone, so the players already in the server are reminded too
				queue_lines( no_chat_rule_lines() )
			end
			if config.send_status_on_join and setup_ok then
				queue_lines( status_lines(), refid )
			end
		end
	end

	if callback == Callback.HostMigrated then
		announce_host_change( ... )
	end

	if callback == Callback.EventLogged then
		local event = ...
		if event.type == "Session" then
			if event.name == "StateChanged" then
				local previous, new = event.attributes.PreviousState, event.attributes.NewState
				session_state = new
				if previous == "Lobby" then
					-- The lobby setup only needs guarding while players are in the lobby
					disarm_guard( guards.lobby )
				end
				if previous == "Lobby" and new == "Loading" then
					race = new_race_state()
				elseif ( previous == "Race" or previous == "PostRace" ) and new ~= "Race" and new ~= "PostRace" then
					finalize_race()
				end
				if new == "Lobby" then
					-- A new session was created by the first joining player, or the players are back from a race
					-- (after scoring it above, so the lobby gets the next round)
					apply_round_to_lobby()
				end
				if new == "Lobby" and pending_broadcast then
					queue_race_broadcast( pending_broadcast )
					pending_broadcast = nil
					chat_next_send = GetServerUptimeMs() + 2000
				end
			elseif event.name == "SessionDestroyed" then
				finalize_race()
				session_state = "None"
				disarm_guard( guards.lobby )
				pending_broadcast = nil
				chat_queue = {}
				race = nil
				practice_skip = nil
				known_host = nil
			end
		elseif event.type == "Player" then
			if event.name == "PlayerJoined" then
				steamid_cache[ event.refid ] = event.attributes.SteamId
			elseif event.name == "PlayerChat" then
				local message = event.attributes.Message or ""
				local was_command = ( config.chat_commands and handle_chat_command( event.refid, message ) )
					or ( config.host_skip and handle_skip_command( event.refid, message ) )
					or ( config.host_skip_practice and handle_skip_practice_command( event.refid, message ) )
				if config.no_chat and not was_command then
					enforce_no_chat( event.refid )
				end
			end
		elseif event.type == "Participant" then
			if event.name == "ParticipantCreated" then
				participant_cache[ event.participantid ] = {
					name = event.attributes.Name,
					is_player = ( event.attributes.IsPlayer ~= 0 ),
					refid = event.refid,
					vehicle_id = event.attributes.VehicleId,
				}
			elseif event.name == "Results" then
				handle_results( event.participantid, event.attributes )
			elseif event.name == "Lap" then
				handle_lap( event.participantid, event.attributes )
			end
		end
	end
end

RegisterCallback( addon_callback )
EnableCallback( Callback.Tick )
EnableCallback( Callback.ServerStateChanged )
EnableCallback( Callback.MemberStateChanged )
EnableCallback( Callback.HostMigrated )
EnableCallback( Callback.EventLogged )
EnableCallback( Callback.SessionAttributesChanged )
EnableCallback( Callback.NextSessionAttributesChanged )


-- EOF --
