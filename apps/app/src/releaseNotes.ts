// What changed, newest first, for the settings' release notes. The newest id is remembered as seen
// (whitelark.notes.seen): until then the settings button carries a dot.
export type Release = { id: string; date: string; title: string; items: string[] };

export const RELEASES: Release[] = [
  {
    id: '0.64', date: '2026-12-19', title: 'The map opens where you are',
    items: [
      'The map opens where you left it. On a first visit it guesses your country from the clock\'s time zone (no location needed), and goes to where you are if you have already allowed location.',
      'Your location is a dot in the theme\'s accent, with a cone towards where the phone faces. On an iPhone the first tap on location also asks for the compass.',
      'Location works in the iPhone app: it was refused without a word. If it is turned off, the location button says so.',
      'Your location dot sits in the middle of its ring again: it was drawn a little small and off to one side.',
    ],
  },
  {
    id: '0.63', date: '2026-12-19', title: 'Each country\'s map up to its border',
    items: [
      'In Topo and Topo grey, each country gets its own map: swisstopo\'s in Switzerland, Austria\'s in Austria, with no gap between them. Near the border, swisstopo\'s map (which shows its neighbours in full) carries on a few km into Austria.',
      'Liechtenstein gets swisstopo\'s map, and Switzerland\'s weather, avalanche forecast and stations.',
      'Austria has its own map at every zoom: basemap.at\'s web map when zoomed out (and wherever BEV\'s map is missing), BEV\'s from zoom 8.',
    ],
  },
  {
    id: '0.62', date: '2026-12-18', title: 'Weather stations in Austria',
    items: [
      'About 500 stations in Austria: GeoSphere Austria\'s 285 across the country, and Tirol\'s avalanche service\'s 220, many on ridges and summits with a snow station below.',
      'Austria\'s national map from BEV in Topo and Topo grey: the 1:250 000, and from zoom 13 the 1:50 000 (the ÖK 50), with its contours, paths and huts.',
      'The snow model in Austria: GeoSphere\'s SNOWGRID, snow depth day by day up to yesterday, on the map and in the point card.',
      'Satellite has an Auto choice, like Topo: Austria\'s own aerial photos (basemap.at, 30 cm) in Austria, Esri elsewhere. The Wind loading view uses it.',
    ],
  },
  {
    id: '0.61', date: '2026-12-18', title: 'Avalanche forecasts in Austria',
    items: [
      'The avalanche forecasts of the seven Austrian states with a warning service, and with Tirol\'s, South Tyrol and Trentino: danger levels on the map, the forecast in the side panel and for the slope you pick.',
      'The forecast list now shows the day a forecast is for. Swiss forecasts, which start at 17:00 the day before, were listed under that day, and hidden when Norway had one for the day.',
    ],
  },
  {
    id: '0.60', date: '2026-12-18', title: 'Austria, first: the weather',
    items: [
      'Austria is a region of its own. On Auto, the weather there comes from MeteoSwiss\'s ICON-CH at 1 km, as in Switzerland (DWD\'s ICON east of Vienna, past ICON-CH\'s edge).',
      'Avalanche forecasts, weather stations, the snow model and Austria\'s national map follow.',
    ],
  },
  {
    id: '0.59', date: '2026-12-17', title: 'See what you picked',
    items: [
      'The observation or station you open gets a white ring and a soft halo on the map.',
      'Open one from a "nearby" list and the map moves there, at the same zoom.',
      'Observation photos open big inside the app: the whole screen on a phone (swipe for the next), a box on a computer.',
      'A new theme, Ink: paper-white on blue-black, the dark twin of Paper.',
    ],
  },
  {
    id: '0.58', date: '2026-12-17', title: 'Live weather at whitelark.app',
    items: [
      'whitelark.app now has live weather: all five models, the daily history, the snow model, and the avalanche forecasts and observations. The point card\'s live forecast, stations and the wind model follow.',
      'These release notes show the version you are using, and link to the source code on GitHub.',
    ],
  },
  {
    id: '0.57', date: '2026-12-16', title: 'On the web at whitelark.app',
    items: [
      'Whitelark is online at https://whitelark.app, served by Cloudflare. For now the map, packs and the area\'s forecast as of the last update; live weather tiles, the point card, stations and the wind model follow.',
      'When the data comes without any weather forecast, the app says so and offers to try again, instead of staying on the loading screen.',
    ],
  },
  {
    id: '0.56', date: '2026-12-16', title: 'Tidier wind arrows',
    items: [
      'Wind arrows and barbs keep one size on screen at every zoom, on the ground and in 3D aloft alike.',
      'Zoomed out, the ground arrows thin out so they never crowd or overlap.',
      'Wind aloft in 3D is sparser: one column for every 3 × 3 ground arrows, standing on a ground arrow\'s tail, and only around the middle of the map, fading out before the horizon.',
      'Light precipitation is a faint, see-through tint now, not a white sheet over the map. In Firefox, see-through colours on the terrain no longer turn white. Weather layers no longer change when you pan a tilted map: a busy view kept losing its own weather tiles and drew coarse ones in their place.',
    ],
  },
  {
    id: '0.55', date: '2026-12-16', title: 'Two rails, the same',
    items: [
      'Map layers is a tab on the left rail now, under the menu, and opens in the side panel. Settings moved to the top of the right rail, over the map\'s own buttons.',
      'On a phone the side panel reaches the screen\'s right edge and the right rail steps aside meanwhile. The right rail can be swiped away like the left one; a tab at the edge brings it back.',
      'On a phone the settings\' tabs slide like the weather layers: press and slide along them. With nothing picked, the bottom sheet springs back small when dragged.',
      'On a computer the side panel is a little wider.',
      'Finer time: while dragging the time track, move your finger up over the map and the arrow slows down (half, a quarter, an eighth), so the exact hour is easy to hit.',
    ],
  },
  {
    id: '0.54', date: '2026-12-15', title: 'A friendlier start',
    items: [
      'While the app loads, the lark fades in with the name under it. When the map is ready, the screen fades away.',
      'Calmer movement: the legend keeps its size as the ruler grows and shrinks, the side bar\'s buttons stay put when it opens, and the compass fades in and out.',
      'On a phone, the side bar\'s buttons take taps out to the screen\'s edge, and the bar is easier to swipe away. The side panel ends just above the bottom sheet, like the layers menu.',
    ],
  },
  {
    id: '0.53', date: '2026-12-14', title: 'Snowy is now Whitelark',
    items: [
      'A new name for a weather and mountain app for the whole year: ski touring, paragliding, hiking. The lark lives high up; white is the light and the sky.',
      'A new icon: a shore lark, the lark of the high mountains, in flight. White on black.',
      'Your saved views, routes and settings move over by themselves. Downloaded conditions load again from the network once.',
    ],
  },
  {
    id: '0.52', date: '2026-12-14', title: 'A slimmer sheet on the phone',
    items: [
      'On a phone, the small bottom sheet puts play, the time and the legend on one row under the time track, so it takes less of the map.',
      'The small sheet no longer shows the picked place’s page name and dots: the pin on the map shows what is picked, and pulling the sheet up shows its pages.',
      'With a point picked, the small footer shows its avalanche danger level next to the time (avalanche insight on).',
      'Tap the time to go back to now. The “now” button is gone; the time’s tooltip says how far from now it is.',
      'Play is lighter in the small footer: no frame, the same place to tap.',
      'In 3D, playing the time now updates the weather over the whole screen. Before, part of it could keep an older hour.',
      'The weather stations\' values no longer blink while playing or dragging the time: the new hour\'s values show at once, without fading in. A station that reports every few hours keeps its last value up to 3 hours, as it does at now.',
    ],
  },
  {
    id: '0.51', date: '2026-12-13', title: 'Quicker to the fine map',
    items: [
      'In Norway the app no longer downloads the world map that lies hidden under Kartverket’s: about half as many map downloads when you zoom in.',
      'More map pieces load at once.',
      'Map and terrain pieces come through Whitelark’s own cache when it runs: a place someone has looked at before loads in about half the time, and the map servers see each piece about once. Without it the app fetches from the map servers as before.',
      'Each terrain tile is downloaded once, not up to three times (for the 3D terrain, the relief shading and the slope colours).',
      'Turning the wind direction off or on no longer shows the coarse arrows for a moment.',
      'On a phone, opening the side panel shrinks the bottom sheet, as the map layers menu does; it comes back when you close it.',
    ],
  },
  {
    id: '0.50', date: '2026-12-13', title: 'Styles in order',
    items: [
      'Behind the scenes: each part of the app now keeps its own styles next to it. It looks and works as before.',
    ],
  },
  {
    id: '0.48', date: '2026-12-13', title: 'Tidier inside',
    items: [
      'The app now builds its menus, cards, lists and graphs from fewer shared parts. It looks and works as before, with a few small things made the same everywhere:',
      'On a point opened from a route, "Back to the route" sits at the left of the card’s head, like Back on an observation.',
      'Stations along a route show their latest values, as observations show their age.',
      'Long station names end in "…" instead of wrapping.',
      'On the iPhone the app no longer goes blank when the data can’t be reached: it says why. The first-start notice fits small screens.',
    ],
  },
  {
    id: '0.47', date: '2026-12-13', title: 'Smoother',
    items: [
      'Menus and panels slide and fade in and out; folding sections open and close smoothly.',
      'The wind arrows, barbs and particles fade in and out when you turn them on or off.',
      'Settings and other dialogs still open at once. With "reduce motion" on in your system, nothing moves.',
      'The footer has two sizes, small and big. Big: the time track and the graphs across the whole width, the time and its controls under the track, the graphs’ key and the map legend at the foot. The track widens out as it grows.',
      'G is gone: F (or the arrow) brings up the graphs with the big footer.',
    ],
  },
  {
    id: '0.46', date: '2026-12-13', title: 'A map as sharp as the screen',
    items: [
      'On a sharp screen the base map and slope colours now show one level more detail: paths and contours without zooming in as far.',
      'Settings → Advanced → Map detail: "Standard" goes back to the lighter, coarser map (and larger map text).',
      'A tilted map has one level of detail across the middle of the screen, no longer half fine and half coarse.',
    ],
  },
  {
    id: '0.45', date: '2026-12-12', title: 'Finer weather from further out',
    items: [
      'The 1 km weather grid now shows from further out: up to about 55 km across on a phone and 80 km on a computer.',
      'The line on the graphs keeps up when you drag the time.',
      'Stations no longer blink grey while you drag back through past hours.',
    ],
  },
  {
    id: '0.44', date: '2026-12-12', title: 'Calmer taps',
    items: [
      'On a phone a tap on the map first closes what is open (the menus, or the sheet with a card); the next tap picks a point.',
      'A tap on a route’s line opens the route.',
      'The avalanche forecasts and observations come in sooner when the app starts.',
    ],
  },
  {
    id: '0.43', date: '2026-12-12', title: 'Pages in the phone sheet',
    items: [
      'On a phone a picked point, station or route shows as pages: swipe sideways or tap a dot; the page’s name sits beside the dots (Here, Graphs, Avalanche, Nearby).',
      'Routes get an avalanche page: the forecast along the way, and the stretches where a steep slope matches the day’s problems. Tap one to see it on the map.',
      'The page stays the same when you pick the next place.',
      'The legend is one line at the foot of the sheet; tap it for the details.',
      'A tap on the sheet’s handle folds and unfolds it again.',
    ],
  },
  {
    id: '0.42', date: '2026-12-12', title: 'Smoother graphs',
    items: [
      'Stepping through time with a point picked no longer redraws its graphs: only the time line moves.',
    ],
  },
  {
    id: '0.41', date: '2026-12-12', title: 'Weather tiles as plain JSON',
    items: [
      'Weather tiles now come as compressed JSON, readable with any tool. They are a little larger (2–15 %), and the weather you have kept offline is downloaded again once.',
    ],
  },
  {
    id: '0.40', date: '2026-12-12', title: 'Terrain layers on the graphics card',
    items: [
      'Slope, aspect, avalanche danger, the terrain filter, freezing level and cloud on the terrain, rain or snow and sun and shade are all drawn by the graphics card: same pictures, much less waiting.',
      'Sun and shade with cast shadows now move in 10-minute steps on every device, and the setting for doing them on the graphics card is gone: it always does.',
    ],
  },
  {
    id: '0.39', date: '2026-12-12', title: 'Wind on the graphics card',
    items: [
      'Wind arrows, barbs and particles are drawn by the graphics card: stepping or dragging the time hardly makes a phone stall any more.',
      'Particles keep flowing while you move the map, instead of stopping until it rests.',
    ],
  },
  {
    id: '0.38', date: '2026-12-12', title: 'Weather colours on the graphics card',
    items: [
      'The weather colours are drawn by the graphics card now, the same colours as before.',
    ],
  },
  {
    id: '0.37', date: '2026-12-12', title: 'Terrain layers off the main thread',
    items: [
      'Slope angle, aspect, avalanche danger on matching slopes, the terrain filter, sun and shade, and the heights against the terrain are worked out in the background now: switching layers takes about half as long on a phone.',
    ],
  },
  {
    id: '0.36', date: '2026-12-12', title: 'Performance check, smoother time drag',
    items: [
      'Settings → Advanced has a performance check: it runs a few fixed actions and shows how much each one makes the app stall. It is the yardstick for the speed work coming next.',
      'Dragging the time is smoother: the map draws as fast as it can keep up, and the rest of the app (cards, graphs) catches up about ten times a second.',
    ],
  },
  {
    id: '0.35', date: '2026-12-12', title: 'Tidier point card',
    items: [
      'The weather symbol heads the values now, so the terrain row stays on one line. Which model the values are from is behind the "i" beside it.',
      'Freezing level and cloud base show their height against the point the same way: small and grey, + above, − below.',
      'Every value keeps to one line: gusts, totals (Σ) and height differences sit small after a dot.',
      'The rail\'s buttons are as big as the map buttons, and frame lines are 1.5 px on a computer too, for a little more contrast.',
    ],
  },
  {
    id: '0.34', date: '2026-12-12', title: 'One kind of button',
    items: [
      'The map buttons on the right follow the theme now (dark, night, paper), like every other button.',
      'Button groups line up with single buttons: the weather layers on the rail are no wider than the rest.',
      'The map\'s sources sit behind an "i" button; the compass needle turns and tilts with the map.',
      'The weather symbol is bolder, with its words in bold beside it.',
    ],
  },
  {
    id: '0.33', date: '2026-12-12', title: 'Map buttons and the phone footer',
    items: [
      'Map buttons from the top: map layers, 3D, location, and the compass last, so it no longer pushes the others around. The zoom buttons are gone: pinch, scroll, or + and −.',
      'On a phone: thicker frame lines, easier to see outdoors.',
      'On a phone, the small footer gives the time track the full width, with a fatter time marker; pulling the sheet up no longer moves time.',
      'On a phone, a tapped point, station, observation or route opens in the bottom sheet: time, terrain, values, graphs and legends in one place. The graph legend runs across.',
      'Weather history on the time track is now a setting (Settings, Appearance; saved in views). Off, the forecast gets the room. Avalanche insight turns it on.',
      'Help in the settings: what is on the map explained (the ? key, or tap the legend), and how to read the graphs. More will move in.',
      'On a phone, buttons answer the finger: they invert while pressed, and the iOS app gives a light tap.',
      'A weather symbol for the hour leads the terrain row (sun, cloud, snow, fog); hover or press it for the words.',
      'Cards fold like the side panel: the avalanche forecast, nearby observations and stations, and each part of an observation. On a phone the legend folds away too. Folded stays folded.',
      'On a phone: no × on cards in the sheet, and the settings tabs sit below the status bar.',
    ],
  },
  {
    id: '0.32', date: '2026-12-11', title: 'Terrain filter',
    items: [
      'Terrain filter (E, under Map layers): highlight the slopes that match your own rules of steepness, aspect and height, in magenta. Up to four rules; tap the rose for aspects.',
      '"From the forecast" fills in the forecast\'s problems as rules, to widen or narrow from there. It works offline from packs and is saved in views.',
      'Name each rule, give it its own colour, and hide it with the eye without removing it. Rules from the forecast take the problem\'s name.',
      'Slope and height: type exact values, or drag the slider between them.',
      'Where rules overlap, choose the top rule\'s colour or a mix of them.',
      'The point card names the rule a slope matches; the legend shows the rules\' colours as a bar.',
      'The side panel\'s menu button keeps its square shape when open.',
      'The map layers menu ends above the footer and scrolls inside.',
      'On a phone the map layers menu slides in from the right like the side panel from the left, with the map buttons as its rail. It minimises the timeline while open, and only one of the two menus is open at a time.',
    ],
  },
  {
    id: '0.31', date: '2026-12-11', title: 'Winter map',
    items: [
      'swisstopo winter: Switzerland\'s winter map, with ski routes (blue dashes) and snowshoe routes (green) from swisstopo and the Swiss Alpine Club. Pick it under Map layers when the map shows Switzerland. Online only for now.',
      'Base maps in two steps: the kind (Topo, Grey, Winter, Satellite), then its source (Auto, the country\'s own map, or one for everywhere). Both follow where the map is: Swiss maps in Switzerland, Kartverket\'s in Norway.',
      'Offline area Davos: swisstopo\'s map and terrain at about 6 m (Detailed).',
    ],
  },
  {
    id: '0.30', date: '2026-12-11', title: 'Switzerland, completed',
    items: [
      'Topo and Topo grey are now each country\'s own map: Kartverket in Norway, swisstopo in Switzerland, OpenTopoMap elsewhere. One map, no choice to make. Kartverket and swisstopo can still be picked on their own.',
      'SLF\'s IMIS stations: about 200 snow and ridge wind stations high in the Swiss Alps, with snow depth, wind and temperature, next to MeteoSwiss\'s.',
      'Wind aloft in 3D with ICON-CH: it comes from ICON, as ICON-CH has no upper levels, and the panel says so.',
      'Settings → Data sources: every source and map, with its licence and credit.',
    ],
  },
  {
    id: '0.29', date: '2026-12-11', title: '1 km weather',
    items: [
      'Weather in 1 km detail where the model has it: MET Nordic in Norway and Sweden, ICON-CH in Switzerland. Zoom in to see it; the point card and routes use it too.',
      'Freezing level and cloud for MET Nordic are smoother: they come from ECMWF\'s upper air, now blended between its grid points instead of in 25 km steps.',
      'Where the ground is frozen, the freezing level is now the one under it from the same air, as in the valley next to it (it used to say 0 m).',
      'ECMWF and GFS show values in Switzerland and southern Sweden again.',
    ],
  },
  {
    id: '0.28', date: '2026-12-10', title: 'Switzerland',
    items: [
      'The map now covers Switzerland: MeteoSwiss\'s ICON-CH model (1 km for the first day and a half, then 2 km to five days), picked by Auto there and around the Alps.',
      'SLF\'s avalanche bulletin for every Swiss region, with the danger on matching slopes, as in Norway.',
      'MeteoSwiss\'s 155 weather stations.',
      'Wind aloft in the Alps comes from ICON: ICON-CH has no upper levels.',
    ],
  },
  {
    id: '0.27', date: '2026-12-10', title: 'Sweden',
    items: [
      'The map now covers Sweden: MET Nordic weather (as in Norway), and SMHI\'s weather stations with their hourly values and daily snow depth.',
      'Outside Norway the base map is OpenTopoMap, shown under Kartverket\'s map with calmer colours.',
      'Avalanche danger on slopes now follows each forecast region\'s border, instead of spilling over it near the edges.',
      'No avalanche forecasts in Sweden yet: Naturvårdsverket has no open feed we could find.',
    ],
  },
  {
    id: '0.26', date: '2026-12-10', title: 'Auto forecast model',
    items: [
      'The forecast model can be set to Auto: the best model for where the map is. In Norway that is MET Nordic, elsewhere ECMWF. You can still pick a model yourself.',
      'Under the hood: a list of the data sources and which ones each region prefers, the first step towards Sweden and Switzerland.',
    ],
  },
  {
    id: '0.25', date: '2026-12-10', title: 'A lighter height slider',
    items: [
      'The height slider for wind aloft has no box any more: a thin line on the map, with the two chosen heights written in its circles and a dot at each other height.',
      'It fades in and out as you turn 3D wind aloft on and off.',
    ],
  },
  {
    id: '0.24', date: '2026-12-10', title: 'One sidebar',
    items: [
      'The side bar floats over the map when closed, like the map controls on the right: just its buttons.',
      'Opened, the side bar and the panel are one: the open tab reaches into the panel, and settings sits at the bottom.',
      'Weather layers, which show one at a time, are now one joined group with a highlight that slides to your pick, in the panel and on the side bar. Slide your finger along it to switch.',
    ],
  },
  {
    id: '0.23', date: '2026-12-10', title: 'Made for the phone',
    items: [
      'On a phone, nothing hides under the status bar or the notch any more, buttons are bigger and there is less space between things, so more of the screen is map.',
      'The time track follows your finger without lag; the map catches up as fast as it can.',
      'The footer is a sheet: drag its handle up or down and it follows, then settles at the nearest height. Its size and graphs buttons are gone, so the time track is wider.',
      'The side panel slides in from the left and leaves a strip of map: tap the strip or swipe left to close it.',
      'Swipe the side bar away to the left for a clean map; the tab at the edge brings it back.',
      'No zoom buttons on a phone (pinch instead); the compass shows when the map is turned.',
    ],
  },
  {
    id: '0.22', date: '2026-12-10', title: 'A disclaimer before you start',
    items: [
      'On first start, Whitelark asks you to read and accept that it shows data and estimates, not advice, and that you are responsible for your own decisions in the mountains. Read it again any time in Settings → Disclaimer.',
    ],
  },
  {
    id: '0.21', date: '2026-12-10', title: 'A steadier footer',
    items: [
      'Every colour bar in the legend is now the same length, with its numbers, unit and icon in the same places.',
      'The footer’s buttons keep their size and stay at the far right, the fold arrow last, also with the graphs open.',
      'The wind aloft height slider moves up and shrinks as the footer grows, instead of covering it.',
      'The time and the sun strip’s numbers no longer push the timeline or the bar sideways as they change.',
    ],
  },
  {
    id: '0.20', date: '2026-12-09', title: 'Stations show their place',
    items: [
      'The station card shows the ground under the station like the point card does (height, slope, the way it faces), and its sun through the day.',
      'A dot beside the last measurement tells how the station is doing: green when it sent within 2 hours, yellow when late, red when nothing came in 6 hours.',
    ],
  },
  {
    id: '0.19', date: '2026-12-09', title: 'The sun through the day, and matching cards',
    items: [
      'The point card shows the day’s sun on that slope as a strip: night, shade and sun in the map’s colours, dimmed under cloud, with sunrise, sunset, the day’s length and the cloud cover.',
      'Sun colours tell night from shade: night is near black, and twilight (the sun just below the horizon) shows as shade, lighter towards sunrise. Saved sun colours are reset to the new default.',
      'The station card now looks like the point card: the same icons and colour swatches, the gust beside the wind, and the time measured said once.',
    ],
  },
  {
    id: '0.18', date: '2026-12-09', title: 'Wind lifts off the ground',
    items: [
      'Turning on 3D wind aloft lifts each ground arrow up its own column, growing and turning into the wind at each height. Turning it off sinks them back.',
      'Ground and 3D wind arrows and barbs now share one shape: thin lines, equally crisp at every length. Aloft they get a halo in the wind’s colour.',
    ],
  },
  {
    id: '0.17', date: '2026-12-09', title: 'UV index',
    items: [
      'A UV option under Sun: the UV index from the weather model, in WHO’s bands from low to extreme.',
      'On snow and high up the real dose is higher than shown; the “i” next to the layer explains why.',
    ],
  },
  {
    id: '0.16', date: '2026-12-09', title: 'Wind aloft for all of Norway',
    items: [
      '3D wind aloft now works anywhere in Norway when zoomed in to a region or closer. Zoomed out further, the button says to zoom in.',
      '3D arrows as wind profiles: a dashed line stands from the terrain, and at each height a thin arrow starts from it, longer = stronger, with a halo in the wind’s colour. Three heights at a time; the ground wind fades under them.',
      'Smoother particles in 3D: the same speed on any screen, spread evenly from near to far, fading in and out, and readable from low angles.',
    ],
  },
  {
    id: '0.15', date: '2026-12-09', title: 'A sleet band on the terrain',
    items: [
      'Precipitation “on terrain” no longer switches from rain to snow at a hard line: over a band of about 300 m around the snow line the colours blend from rain to snow. That is where to expect sleet or wet snow, and where the estimate is least sure.',
      'The line along the snow line is gone: the band shows it. The legend’s details have a rain, sleet, snow key.',
      'Longer explanations and disclaimers sit behind a small “i”: hover or tap it to read them. In the layer panel, the legend, observations, stations and the wind model.',
    ],
  },
  {
    id: '0.14', date: '2026-12-09', title: 'Weather stations',
    items: [
      'Weather stations on the map (map layers menu): what was measured, from MET Norway and the stations of NVE, Statens vegvesen and others.',
      'Each station shows what the weather layer shows, in its colours: wind with an arrow, temperature, precipitation in the last hour or snow depth. Move the slider back to see what they measured, hour by hour, up to 14 days back.',
      'Tap a station: who runs it, how well it is placed, its latest values, and under the timeline what it measured, carried on by the forecast for that spot.',
      'Stations nearby on the point and route cards.',
      'Also NVE’s snow stations (snow depth, water in the snowpack) and Statens vegvesen’s road weather stations on mountain passes. A station reported by two networks shows once.',
    ],
  },
  {
    id: '0.13', date: '2026-12-09', title: 'Weather layers in groups, precipitation per hour',
    items: [
      'Six weather buttons (wind, temperature, precipitation, snow, cloud, sun), each with its options underneath. A button remembers the option you picked last.',
      'Precipitation per hour on the map: snow in blues, rain in greens. Before the forecast starts it shows radar.',
      'New snow and rain totals for the coming hours as well as the past, on one strip: left of the dot is before the time on the slider, right of it after.',
      'Wind aloft in 3D is now an option under the wind button.',
      'Precipitation “on terrain”: rain or snow worked out on the real terrain, with the snow line drawn where it falls (the freezing level minus 300 m). An estimate, explained next to the layer.',
      'Freezing level: where the whole air column is below 0 °C it now shows as 0 m. It used to rise and fall with the height of each grid point, which put rain on mountain slopes and snow in cold valleys.',
      'Rain totals now include showers, which were left out before for ECMWF, ICON and GFS.',
    ],
  },
  {
    id: '0.12', date: '2026-12-09', title: 'Weather for all of Norway',
    items: [
      'The weather layers cover all of Norway: zoom out for the whole country (36 km cells), in for a region (18 km) or a valley (9 km). Only what is on screen is downloaded, and only for the layer shown.',
      'Smoother weather between grid points: each point is a curve through the 16 points around it instead of straight lines.',
      'The last 14 days (new snow, rain, wind, temperature) and the snow model (snow depth, wet snow) for all of Norway too.',
      'Tap anywhere in Norway: the point card, its graphs and a route’s timing have every model and the last 14 days there.',
      'Panning and zooming no longer blank the weather: a coarse map of the whole country stays underneath while the detail loads.',
      'Avalanche forecasts and observations for all of Norway. The forecast list follows the map: the region at the centre first. The header names the region you look at.',
    ],
  },
  {
    id: '0.11', date: '2026-12-08', title: 'Avalanche insight, wind aloft in 3D',
    items: [
      'Avalanche insight (Settings → Appearance), saved with each view: on from November to May. Off hides everything avalanche, for summer activities such as the new Trail running view.',
      'The point and route cards list the observations nearby: how far, how long ago. Open one for the whole observation: danger signs, avalanches, the observer’s assessment, weather, photos.',
      'Snow profiles as a graph (hardness, grain form with its symbol, temperature, tests), read in plain language with NVE’s field handbook: the weakest layer, its warning signs, and what each test showed.',
      'Wind aloft in 3D: the forecast wind at 1000–6000 m as arrows, barbs or particles, with a slider for the heights shown.',
    ],
  },
  {
    id: '0.10', date: '2026-12-08', title: 'Sun hours, local wind model',
    items: [
      'With sun exposure on, the timeline shows the sun at the picked point (or the map centre) in colour through every day. The point card has the hours of sun on that slope; the route card the time in sun as you walk it.',
      'Local wind model (the windmill on the rail): put a box on the map and see how the wind flows over and around the terrain: where it speeds up, slows and channels. Fed by the forecast wind at every height, solved on the server; or set the wind by hand; neutral or stable air.',
    ],
  },
  {
    id: '0.9', date: '2026-12-08', title: 'Shadows on the GPU, sun in motion',
    items: [
      'Cast shadows are worked out on the graphics card (WebGPU) at full resolution: about 10× faster, and the map never stalls. The CPU takes over where WebGPU is missing (Settings → Advanced).',
      'Press play with sun exposure on: the sun moves in 10-minute steps and the mountains’ shadows sweep across the valleys.',
      'Sun exposure tells shade apart: slopes facing away (blue), a ridge’s shadow (violet), direct sun (pale to amber) and night. Cloud fades the difference to flat light, as under a real overcast sky.',
      'A light sun model for small devices, and one button on the rail for the side panel.',
    ],
  },
  {
    id: '0.8', date: '2026-12-08', title: 'Settings, faster sun',
    items: [
      'Settings: appearance (theme, how wind is drawn), the full legend with every symbol explained and its colours editable, the rail, hotkeys, and these notes. Open with the gear on the rail or ,',
      'Sun exposure draws about ten times faster, and scrubbing back to an hour already seen is instant.',
    ],
  },
  {
    id: '0.7', date: '2026-12-08', title: 'Footer and hotkeys',
    items: [
      'The time track runs along the footer’s top edge; one button sizes the whole footer; minimised it is one thin line.',
      'The legend stays lean; click it (or press ?) for the details.',
      'Hotkeys for the desktop.',
      'Each theme has an accent colour for the time arrow.',
    ],
  },
  {
    id: '0.6', date: '2026-12-08', title: 'New layout and layers',
    items: [
      'Footer with the time slider and legend; side panel that folds to a rail of icons; map-layers menu under 3D.',
      'Weather layers (move with time) and map features (terrain and the season) in two groups.',
      'New: aspect, cloud base on the terrain, weather radar, sun exposure with cast shadows.',
      'Wind as arrows, barbs or particles; editable colour scales; themes (light, dark, night, paper).',
    ],
  },
  { id: '0.5', date: '2026-12-07', title: 'Routes', items: ['Draw a route or load GPX: Munter timing, and a profile with the conditions along the way.'] },
  { id: '0.4', date: '2026-12-07', title: 'Point card', items: ['Tap the map: terrain, the danger for that slope, conditions, and graphs over time.'] },
  { id: '0.3', date: '2026-12-07', title: 'Map controls', items: ['Map controls, a minimisable legend, and the freezing level drawn on the terrain.'] },
  { id: '0.2', date: '2026-12-07', title: 'Base maps and views', items: ['Map providers, layer opacity, and saved views.'] },
  { id: '0.1', date: '2026-12-07', title: 'First version', items: ['Map, conditions along a time slider, avalanche forecast and observations, offline packs, and the iOS app.'] },
];

const SEEN = 'whitelark.notes.seen';
export const hasUnseenNotes = () => localStorage.getItem(SEEN) !== RELEASES[0].id;
export const markNotesSeen = () => localStorage.setItem(SEEN, RELEASES[0].id);

/** The version in use: the newest release, and the commit it was built from (vite.config.ts; empty without git). */
export const VERSION = RELEASES[0].id;
export const COMMIT = __COMMIT__;
/** Where the code is. Anyone hosting a changed copy must offer its own code (AGPL): VITE_SOURCE_URL points there. */
export const SOURCE_URL: string = import.meta.env.VITE_SOURCE_URL || 'https://github.com/nkskaare/whitelark';

declare const __COMMIT__: string;
